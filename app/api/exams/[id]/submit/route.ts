// app/api/exams/[id]/submit/route.ts
import { NextResponse } from 'next/server';
import { Prisma } from '@prisma/client';
import { prisma } from '@/lib/prisma';
import { getAdminUser, getCurrentUser } from '@/lib/auth';
import { applyRateLimitByUser } from '@/lib/rate-limit';
import {
  autoGradableParts,
  calculateCanonicalScore,
  computePart1Score,
  createScoringSnapshot,
  isPassed,
  resolvePartGradingMode,
  requiresManualGrading,
  round2,
  withScoringSnapshot,
} from '@/lib/exams/scoring';
import { canSubmit } from '@/lib/exams/session-status';
import { isGradesVisible } from '@/lib/exams/grades-visibility';
import {
  commitSubmission,
  deleteDraftAfterCommit,
  isReplayableSubmittedStatus,
  loadSubmittedSubmission,
  type PersistedSubmission,
} from '@/lib/exams/submission-atomic';
import {
  handleSubmissionIssue,
  type AttestationIssueState,
} from '@/lib/attestations/issue-state';
import {
  expectedKeys,
  findMissingRequired,
  type CompletenessPart,
} from '@/lib/exams/completeness';
import {
  checkExamEligibility,
  enrollmentForbiddenResponse,
} from '@/lib/exams/eligibility';
import { hasOpened, lockedPayload, SUBMIT_GRACE_MS } from '@/lib/exams/time';
import { handleApiError } from '@/lib/error-handler';
import { createNotification } from '@/lib/notifications';
import { emailService } from '@/lib/email';
import { isEmailConfigured } from '@/lib/email-health';

const MAX_ANSWERS_BYTES = 1_000_000;
const MAX_ANSWER_ENTRIES = 1_000;
const MAX_ANSWER_KEY_LENGTH = 128;
const MAX_TEXT_LENGTH = 20_000;
const MAX_SHORT_TEXT_LENGTH = 200;
const MAX_SELECTED_OPTIONS = 100;

/**
 * #480 — toutes les erreurs de validation sont explicites : aucune réponse
 * n'est jamais tronquée silencieusement, et le candidat sait quelle limite a
 * été dépassée. Les codes sont stables pour les tests et les clients.
 */
type AnswersValidationError = {
  status: number;
  code: string;
  error: string;
  message: string;
};

type AnswersValidationResult =
  | { ok: true; answers: AnswerMap }
  | { ok: false; error: AnswersValidationError };

function answersError(
  code: string,
  error: string,
  message: string,
  status = 400,
): AnswersValidationResult {
  return { ok: false, error: { status, code, error, message } };
}

/**
 * Corps de réponse unique entre première soumission et rejeu. Les notes sont
 * masquées par la même garde (`isGradesVisible`) dans les deux cas : une
 * réponse récupérée ne doit jamais révéler plus que la réponse d'origine.
 */
function submissionBody(
  session: PersistedSubmission,
  maxScore: number,
  showResults: boolean | null | undefined,
  fallbackFinalScore: number,
  replayed: boolean,
) {
  const gradesVisible = isGradesVisible(session.status, showResults);
  return {
    message: replayed
      ? 'Soumission déjà enregistrée'
      : 'Examen soumis avec succès',
    submissionId: session.id,
    scorePart1: gradesVisible ? session.scorePart1 : null,
    totalScore: gradesVisible ? session.totalScore : null,
    finalScore: gradesVisible
      ? session.finalScore ?? fallbackFinalScore
      : null,
    maxScore,
    status: session.status,
    ...(replayed ? { replayed: true } : {}),
  };
}

/**
 * Réponse idempotente après perte du réseau : le candidat retrouve le résultat
 * persisté sans seconde soumission. `replayed: true` + l'en-tête dédié
 * permettent au client de ne pas rejouer d'effet de bord.
 */
function replayedSubmissionResponse(
  session: PersistedSubmission,
  maxScore: number,
  showResults: boolean | null | undefined,
) {
  return NextResponse.json(submissionBody(session, maxScore, showResults, 0, true), {
    status: 200,
    headers: { 'X-Submission-Replayed': 'true' },
  });
}

type AnswerValue = string | string[];
type AnswerMap = Record<string, AnswerValue>;

type ScoredPart = {
  id: string;
  order?: number | null;
  type: string;
  points: number;
  questions: Array<{
    id: string;
    type: string;
    isRequired?: boolean | null;
    options: Array<{ id: string; isCorrect: boolean }>;
  }>;
};

/**
 * Validation servir-only : clés autorisées (appartenance à l'examen), types,
 * appartenance des options et limites de taille. Aucune troncature : dès qu'une
 * limite est dépassée la copie est refusée avec un message explicite.
 *
 * Les clés autorisées viennent de `expectedKeys` (contrat partagé avec le
 * résumé client) : une question d'une autre partie ou d'un autre examen, une
 * clé interne (`_customBareme`, `_partScores`) ou une clé legacy `part2`/`part3`
 * alors que la partie a de vraies questions sont toutes refusées.
 */
function validateAnswers(
  value: unknown,
  parts: ScoredPart[],
): AnswersValidationResult {
  if (value === null || typeof value !== 'object' || Array.isArray(value)) {
    return answersError(
      'INVALID_ANSWERS',
      'Réponses manquantes ou invalides',
      'Les réponses doivent être fournies sous la forme d’un objet.',
    );
  }

  let serialized: string;
  try {
    serialized = JSON.stringify(value);
  } catch {
    return answersError(
      'INVALID_ANSWERS',
      'Réponses manquantes ou invalides',
      'Les réponses ne peuvent pas être sérialisées.',
    );
  }
  if (Buffer.byteLength(serialized, 'utf8') > MAX_ANSWERS_BYTES) {
    return answersError(
      'ANSWERS_TOO_LARGE',
      'Réponses trop volumineuses',
      `Le volume total des réponses dépasse la limite autorisée (1 Mo). Aucune réponse n’a été tronquée : réduisez la taille de vos réponses.`,
    );
  }

  const entries = Object.entries(value);
  if (entries.length > MAX_ANSWER_ENTRIES) {
    return answersError(
      'TOO_MANY_ANSWERS',
      'Trop de réponses',
      `Le nombre de réponses dépasse la limite autorisée (${MAX_ANSWER_ENTRIES}).`,
    );
  }

  const expected = new Map(
    expectedKeys(parts).map((key) => [key.key, key] as const),
  );
  const questions = new Map(
    parts.flatMap((part) =>
      (part.questions ?? []).map(
        (question) => [question.id, { part, question }] as const,
      ),
    ),
  );
  const answers: AnswerMap = {};

  for (const [key, answer] of entries) {
    if (
      key.length === 0 ||
      key.length > MAX_ANSWER_KEY_LENGTH ||
      key.startsWith('_')
    ) {
      return answersError(
        'UNKNOWN_ANSWER_KEY',
        'Clé de réponse invalide',
        'Cette clé de réponse n’est pas autorisée pour cet examen.',
      );
    }
    const expectedKey = expected.get(key);
    if (!expectedKey) {
      return answersError(
        'UNKNOWN_ANSWER_KEY',
        'Clé de réponse inconnue ou hors examen',
        'Une réponse ne correspond à aucune question de cet examen.',
      );
    }

    // Clés legacy `part2`/`part3` : uniquement si la partie n'a pas de
    // questions réelles (la composition ou le texte ouvert est alors la
    // réponse elle-même). `expectedKeys` garantit cette règle.
    if (expectedKey.questionId === null) {
      if (typeof answer !== 'string') {
        return answersError(
          'INVALID_ANSWER',
          'Réponse invalide',
          'Cette réponse doit être un texte.',
        );
      }
      if (answer.length > MAX_TEXT_LENGTH) return tooLong(MAX_TEXT_LENGTH);
      answers[key] = answer;
      continue;
    }

    const found = questions.get(key);
    if (!found) {
      return answersError(
        'UNKNOWN_ANSWER_KEY',
        'Clé de réponse inconnue ou hors examen',
        'Une réponse ne correspond à aucune question de cet examen.',
      );
    }
    const { part, question } = found;

    // Questions ouvertes (partie OPEN ou question de type OPEN) : texte long,
    // conservé intégralement dans la limite documentée. La chaîne vide est
    // tolérée ici ; `findMissingRequired` la refuse ensuite si la question est
    // obligatoire.
    if (part.type === 'OPEN' || question.type === 'OPEN') {
      if (typeof answer !== 'string') {
        return answersError(
          'INVALID_ANSWER',
          'Réponse invalide',
          'Cette question attend une réponse textuelle.',
        );
      }
      if (answer.length > MAX_TEXT_LENGTH) return tooLong(MAX_TEXT_LENGTH);
      answers[key] = answer;
      continue;
    }

    if (question.type === 'MULTIPLE_CHOICE') {
      if (
        !Array.isArray(answer) ||
        answer.length > MAX_SELECTED_OPTIONS ||
        answer.some((id) => typeof id !== 'string') ||
        new Set(answer).size !== answer.length
      ) {
        return answersError(
          'INVALID_ANSWER',
          'Réponse invalide',
          'Choix multiples attendus : une liste d’identifiants uniques.',
        );
      }
    } else if (typeof answer !== 'string') {
      return answersError(
        'INVALID_ANSWER',
        'Réponse invalide',
        'Cette question attend un identifiant de réponse.',
      );
    }
    if (typeof answer === 'string' && answer.length > MAX_SHORT_TEXT_LENGTH) {
      return tooLong(MAX_SHORT_TEXT_LENGTH);
    }

    // Chaîne vide / liste vide : question non renseignée. Autorisée ici pour
    // les facultatives ; la complétude refuse ensuite les obligatoires.
    if (
      (typeof answer === 'string' && answer.trim() === '') ||
      (Array.isArray(answer) && answer.length === 0)
    ) {
      answers[key] = answer;
      continue;
    }

    const optionIds = new Set(question.options.map((option) => option.id));
    const selected = Array.isArray(answer) ? answer : [answer];
    if (selected.some((id) => !optionIds.has(id))) {
      return answersError(
        'UNKNOWN_OPTION',
        'Réponse invalide',
        'Une réponse sélectionnée n’appartient pas à cette question.',
      );
    }
    answers[key] = answer as AnswerValue;
  }

  return { ok: true, answers };
}

function tooLong(limit: number): AnswersValidationResult {
  return answersError(
    'ANSWER_TOO_LONG',
    'Réponse trop longue',
    `Une réponse dépasse la longueur maximale autorisée (${limit} caractères). Aucune troncature n’est effectuée.`,
  );
}

function autoGradeQcm(parts: ScoredPart[], answers: AnswerMap): number {
  return round2(
    parts
      .filter((part) => part.type === 'QCM')
      .reduce((partTotal, part) => {
        let correct = 0;
        for (const question of part.questions) {
          const answer = answers[question.id];
          const correctIds = new Set(
            question.options
              .filter((option) => option.isCorrect)
              .map((option) => option.id),
          );
          if (Array.isArray(answer)) {
            if (
              correctIds.size > 0 &&
              correctIds.size === answer.length &&
              answer.every((id) => correctIds.has(id))
            ) {
              correct++;
            }
          } else if (answer && correctIds.size === 1 && correctIds.has(answer)) {
            correct++;
          }
        }
        return partTotal + computePart1Score(correct, part.questions.length, part.points);
      }, 0),
  );
}

export async function POST(
  request: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const user = await getCurrentUser(request);
    if (!user) {
      return NextResponse.json({ error: 'Non autorisé' }, { status: 401 });
    }

    const rateLimit = await applyRateLimitByUser(request, user.id, 'submission');
    if (!rateLimit.allowed) return rateLimit.response;

    const { id: examId } = await params;
    const body = await request.json();
    // #480 — SEUL `answers` est lu. Tout indicateur de mode de correction
    // envoyé par le navigateur (`part1AutoGrade`, `gradingMode`, `autoGrade`,
    // `manualGrading`, ...) est ignoré : le mode est résolu plus bas depuis la
    // configuration réelle de l'examen et de ses parties.
    const rawAnswers = body?.answers;
    if (
      rawAnswers === null ||
      typeof rawAnswers !== 'object' ||
      Array.isArray(rawAnswers)
    ) {
      return NextResponse.json(
        {
          error: 'Réponses manquantes ou invalides',
          code: 'INVALID_ANSWERS',
        },
        { status: 400 },
      );
    }

    // #256 — l'éligibilité est vérifiée AVANT tout état de session : un
    // candidat non inscrit (ou révoqué) reçoit 403, pas 409 « session non
    // démarrée », et la route ne révèle ni l'existence d'une session ni son
    // statut. Aucune session n'est lue avant le contrôle d'accès. L'examen
    // n'est lu qu'une fois : le contrôle d'accès et la correction partagent le
    // même objet, donc aucun second aller-retour ni état divergent.
    const exam = await prisma.exam.findUnique({
      where: { id: examId },
      select: {
        id: true,
        part1Points: true,
        part2Points: true,
        part3Points: true,
        part1Enabled: true,
        part2Enabled: true,
        part3Enabled: true,
        totalPoints: true,
        type: true,
        part1AutoGrade: true,
        passingScore: true,
        showResults: true,
        formationId: true,
        duration: true,
        status: true,
        scheduledAt: true,
        opensOn: true,
        title: true,
        name: true,
      },
    });
    if (!exam) {
      return NextResponse.json({ error: 'Examen non trouvé' }, { status: 404 });
    }

    // #256 m9 — un examen REVERROUILLÉ (archivé, repassé SCHEDULED avec une
    // échéance future, ou date d'ouverture retirée) refuse toute soumission :
    // 423 avant même le contrôle d'éligibilité, donc avant de révéler
    // l'existence d'une session. Seules métadonnées d'annonce en réponse.
    const now = new Date();
    if (!hasOpened(exam, now)) {
      return NextResponse.json(lockedPayload(exam, now), { status: 423 });
    }

    const adminUser = await getAdminUser(request);
    const eligibility = await checkExamEligibility({
      userId: user.id,
      examId: exam.id,
      examType: exam.type,
      isAdmin: adminUser !== null,
    });
    if (!eligibility.eligible) return enrollmentForbiddenResponse(eligibility);

    const existingSession = await prisma.examSession.findFirst({
      where: { examId, userId: user.id },
      select: {
        id: true,
        startedAt: true,
        status: true,
        submittedAt: true,
        expiresAt: true,
      },
    });
    if (!existingSession) {
      return NextResponse.json(
        { error: 'Session d’examen non démarrée' },
        { status: 409 },
      );
    }
    // Matrice de statuts partagée. `COMPLETED` et les statuts terminaux
    // (`ARCHIVED`, `EXPIRED`) restent refusés en 409. Seuls `PENDING_REVIEW`
    // et `GRADED` avec `submittedAt` sont des soumissions que NOUS avons
    // commitées : elles sont récupérables (rejeu), pas des erreurs.
    const submitAllowed =
      canSubmit(existingSession.status) && existingSession.submittedAt === null;
    if (!submitAllowed && !isReplayableSubmittedStatus(existingSession.status)) {
      return NextResponse.json(
        { error: 'Session déjà soumise', code: 'ALREADY_SUBMITTED' },
        { status: 409 },
      );
    }

    const [qcmPart, allExamParts] = await Promise.all([
      prisma.examPart.findFirst({
        where: { examId, type: 'QCM' },
        orderBy: { order: 'asc' },
        include: {
          questions: {
            orderBy: { order: 'asc' },
            include: { options: { select: { id: true, isCorrect: true } } },
          },
        },
      }),
      prisma.examPart.findMany({
        where: { examId },
        orderBy: { order: 'asc' },
        include: {
          questions: {
            orderBy: { order: 'asc' },
            include: { options: { select: { id: true, isCorrect: true } } },
          },
        },
      }),
    ]);

    const typedParts = (allExamParts as unknown as ScoredPart[]).map((part) => {
      const questions = part.questions ?? [];
      if (questions.length > 0 || !qcmPart) return { ...part, questions };
      return {
        ...part,
        points: part.points ?? qcmPart.points ?? exam.part1Points ?? 0,
        questions: qcmPart.questions ?? [],
      };
    });
    // Barème figé SANS corrigé : calculé avant la validation pour qu'un rejeu
    // après perte de réponse puisse reconstruire la réponse d'origine même si
    // le client renvoie un payload différent (ou invalide).
    const snapshot = createScoringSnapshot(
      typedParts.map((part) => ({
        order: part.order ?? null,
        type: part.type,
        points: part.points,
        questions: (part.questions ?? []).map((question) => ({ id: question.id })),
      })),
      exam,
    );

    // #474 — Une session déjà soumise par CET appel n'est PAS une erreur :
    // on renvoie la soumission persistée (sans nouvelle écriture, ni nouvel
    // audit, ni nouvelle attestation). C'est le mécanisme de récupération
    // après perte de la réponse réseau.
    if (!submitAllowed) {
      const saved = await loadSubmittedSubmission(examId, user.id);
      if (saved) {
        return replayedSubmissionResponse(
          saved,
          snapshot.totalMax,
          exam.showResults,
        );
      }
      return NextResponse.json(
        { error: 'Session déjà soumise', code: 'ALREADY_SUBMITTED' },
        { status: 409 },
      );
    }

    // Validation des clés : on part des questions RÉELLES. Le repli
    // `examPartFindFirst` (examens legacy dont les ExamPart n'ont pas de
    // questions) n'est autorisé QUE sur une partie QCM : une partie OPEN ne
    // peut pas hériter des questions du QCM pour accepter des clés étrangères.
    const qcmQuestions = (qcmPart?.questions ?? []) as ScoredPart['questions'];
    const validationParts: ScoredPart[] = (allExamParts as unknown as ScoredPart[]).map(
      (part) => {
        const questions = part.questions ?? [];
        if (
          questions.length > 0 ||
          part.type !== 'QCM' ||
          qcmQuestions.length === 0
        ) {
          return { ...part, questions };
        }
        return { ...part, questions: qcmQuestions };
      },
    );

    const validation = validateAnswers(rawAnswers, validationParts);
    if (!validation.ok) {
      const { error } = validation;
      return NextResponse.json(
        { error: error.error, code: error.code, message: error.message },
        { status: error.status },
      );
    }
    const answers = validation.answers;

    // Questions obligatoires : le serveur applique les mêmes règles que le
    // résumé client — un appel direct à l'API ne peut pas les contourner.
    // Contrôle sur les parties RÉELLES (`allExamParts`), pas sur `typedParts`
    // dont les parties legacy sans question héritent des questions du QCM
    // pour les besoins du barème.
    const missingRequired = findMissingRequired(
      allExamParts as unknown as CompletenessPart[],
      answers,
    );
    if (missingRequired.length > 0) {
      return NextResponse.json(
        {
          error: 'Questions obligatoires sans réponse',
          code: 'INCOMPLETE_REQUIRED',
          message: `${missingRequired.length} question(s) obligatoire(s) sans réponse. Complétez-les avant de soumettre.`,
          missing: missingRequired.map((m) => ({
            questionId: m.questionId,
            partId: m.partId,
            number: m.number,
          })),
        },
        { status: 422 },
      );
    }

    // 2.1 — une seule source d'échéance : `ExamSession.expiresAt`, posée une
    // fois pour toutes à `/start`. La durée COURANTE de l'examen ne doit pas
    // pouvoir repousser (ni raccourcir) une limite déjà communiquée au
    // candidat. Repli uniquement pour les sessions historiques sans expiresAt.
    const storedDeadlineMs = existingSession.expiresAt?.getTime() ?? null;
    const fallbackDeadlineMs =
      existingSession.startedAt.getTime() + exam.duration * 1000;
    const deadlineMs = storedDeadlineMs ?? fallbackDeadlineMs;
    if (Number.isFinite(deadlineMs) && Date.now() > deadlineMs + SUBMIT_GRACE_MS) {
      return NextResponse.json(
        { error: 'Temps écoulé : la durée de l\'examen est dépassée' },
        { status: 400 },
      );
    }

    // #480 — MODE DE CORRECTION 100 % SERVEUR.
    // L'ancien `part1AutoGrade !== false` n'est PLUS utilisé : il faisait d'un
    // champ absent un défaut automatique. Le mode est désormais déduit du type
    // réel de chaque partie : OPEN / CASE_STUDY = manuel (déclaré, pas implicite),
    // QCM = auto sauf `part1AutoGrade === false` explicite. Aucun flag navigateur
    // n'intervient ; une partie ouverte ne reçoit jamais de note automatique.
    const graderExam = { part1AutoGrade: exam.part1AutoGrade };
    const realParts = allExamParts as unknown as ScoredPart[];
    const targetPart = [...realParts].sort(
      (a, b) => (a.order ?? 0) - (b.order ?? 0),
    )[0] ?? null;
    const targetPartMode = targetPart
      ? resolvePartGradingMode(targetPart, graderExam)
      : null;
    // Partie 1 ciblée : si elle est OPEN, la copie part en correction manuelle
    // QUELLE QUE SOIT la valeur (ou l'absence) de `part1AutoGrade`.
    const targetRequiresManualReview =
      targetPartMode !== null && targetPartMode === 'MANUAL';

    const autoParts = autoGradableParts(typedParts, graderExam);
    const scorePart1 =
      autoParts.length > 0 ? autoGradeQcm(autoParts, answers) : 0;
    const hasManualGrading =
      targetRequiresManualReview || requiresManualGrading(realParts, graderExam);
    // Une session QCM-only est corrigée immédiatement. `GRADED` est l'état
    // canonique exigé par le hub d'attestation ; `COMPLETED` autorise encore
    // une nouvelle soumission et ne doit donc pas être assimilé à une
    // correction validée. Les sessions avec correction manuelle restent en
    // PENDING_REVIEW jusqu'au passage par l'endpoint admin.
    const finalStatus = hasManualGrading ? 'PENDING_REVIEW' : 'GRADED';
    // Le barème figé (sans corrigé) a déjà été calculé plus haut, avant la
    // validation, afin de permettre le rejeu idempotent (#474).
    const score = calculateCanonicalScore(
      snapshot,
      { part1: scorePart1, part2: null, part3: null },
      !hasManualGrading,
    );
    const persistedAnswers = withScoringSnapshot(answers, snapshot);

    // #474 — bascule conditionnelle + journal DB dans UNE transaction. Le
    // garde-fou reste dans le `where` de l'updateMany (concurrence sûre), et
    // l'audit est STRICT : sa panne faitrollback au lieu de masquer l'échec.
    const submittedAt = new Date();
    const outcome = await commitSubmission({
      sessionId: existingSession.id,
      examId,
      userId: user.id,
      status: finalStatus,
      submittedAt,
      gradedAt: hasManualGrading ? null : submittedAt,
      answers: persistedAnswers as unknown as Prisma.InputJsonValue,
      scores: {
        scorePart1: score.scorePart1,
        score: score.scorePart1,
        totalScore: score.totalScore,
        finalScore: score.finalScore,
      },
      audit: {
        newValue: {
          status: finalStatus,
          scorePart1: score.scorePart1,
          finalScore: score.finalScore,
          scoringVersion: snapshot.version,
          // Traçabilité du mode : la décision est serveur, jamais navigateur.
          gradingMode: targetPartMode,
          manualReview: hasManualGrading,
        },
        ipAddress: request.headers.get('x-forwarded-for') || 'unknown',
      },
    });

    if (!outcome.committed) {
      // Une requête concurrente a gagné : retrouver la soumission persistée
      // plutôt que laisser le candidat dans l'ambiguité.
      const saved = await loadSubmittedSubmission(examId, user.id);
      if (saved) {
        return replayedSubmissionResponse(
          saved,
          snapshot.totalMax,
          exam.showResults,
        );
      }
      return NextResponse.json(
        { error: 'Session déjà soumise', code: 'ALREADY_SUBMITTED' },
        { status: 409 },
      );
    }
    if (outcome.auditDeliveryFailed) {
      console.error('[SUBMISSION_AUDIT_DELIVERY_PENDING]', {
        sessionId: existingSession.id,
      });
    }

    // Effet de bord post-commit : retry borné, jamais fatal. Le brouillon
    // résiduel reste inerte car la route /draft refuse les sessions soumises.
    // L'audit EXAM_SUBMITTED est écrit DANS la transaction (cf. ci-dessus).
    await deleteDraftAfterCommit(examId, user.id);

    // Accusé de réception : une copie soumise ne doit pas rester silencieuse
    // jusqu'à la correction. NON FATAL : un échec ne remet pas en cause la
    // soumission déjà committée.
    try {
      const examTitle = exam.title || exam.name || "votre examen";
      const owner = await prisma.user.findUnique({
        where: { id: user.id },
        select: { email: true, name: true, identityStatus: true },
      });
      const needsIdentity =
        exam.type === "OFFICIAL" && owner?.identityStatus !== "VERIFIED";
      const ackMessage =
        `Votre copie « ${examTitle} » a bien été reçue et est en cours de correction.` +
        (needsIdentity
          ? " Pensez à soumettre votre pièce d'identité depuis votre profil : elle sera exigée pour recevoir votre attestation."
          : "");
      await createNotification({
        userId: user.id,
        type: "GENERAL",
        title: "Copie bien reçue ✅",
        message: ackMessage,
        link: "/results",
      });
      if (isEmailConfigured() && owner?.email) {
        await emailService.sendGeneralNotification(
          owner.email,
          owner.name || "",
          "Copie bien reçue",
          ackMessage,
        );
      }
    } catch (error: unknown) {
      console.error("[SUBMISSION_ACK_ERROR]", error);
    }

    const readBackSession = await prisma.examSession.findFirst({
      where: { id: existingSession.id },
      select: {
        id: true,
        status: true,
        scorePart1: true,
        totalScore: true,
        finalScore: true,
        submittedAt: true,
      },
    });
    // Après commit, la session NE PEUT PLUS être dans un état ouvert. Une
    // relecture sur un réplica en retard ne doit jamais faire répondre
    // « IN_PROGRESS » : on retombe alors sur l'état produit par la transaction.
    const updatedSession =
      readBackSession && isReplayableSubmittedStatus(readBackSession.status)
        ? readBackSession
        : outcome.session;

    // #476 — toute session éligible reçoit un état d'émission explicite dans
    // le journal d'audit. Le hub encapsule ses erreurs dans un résultat :
    // `handleSubmissionIssue` l'inspecte, distingue refus métier / panne
    // technique, journalise une raison stable et notifie sans exposer le détail.
    // #474 — tout ce qui suit le commit est NON FATAL : une panne de notification
    // ne doit pas répondre 500 pour une soumission déjà enregistrée.
    let attestationState: AttestationIssueState | undefined;
    let attestationPending = false;
    try {
      if (
        finalStatus === 'GRADED' &&
        isPassed(score.finalScore, exam.passingScore) &&
        exam.type === 'OFFICIAL' &&
        // Aucune attestation ne doit être émise — et encore moins notifiée —
        // tant que la délibération n'a pas été publiée au candidat.
        exam.showResults !== false &&
        exam.formationId &&
        updatedSession?.id
      ) {
        const issue = await handleSubmissionIssue({
          sessionId: updatedSession.id,
          userId: user.id,
          examId: exam.id,
          ipAddress: request.headers.get('x-forwarded-for') || 'unknown',
        });
        attestationState = issue.state;
        attestationPending = issue.pending;
      }
    } catch (error: unknown) {
      console.error('[SUBMISSION_POST_COMMIT_ERROR]', error);
    }

    // `showResults=false` : même une soumission immédiatement corrigée
    // (QCM seul) ne révèle ni note ni pourcentage au candidat.
    return NextResponse.json({
      ...submissionBody(
        updatedSession ?? outcome.session,
        snapshot.totalMax,
        exam.showResults,
        score.finalScore,
        false,
      ),
      // Aucun message technique brut côté candidat : seulement un état stable
      // et le drapeau de reprise. Le détail reste dans le journal serveur.
      ...(attestationState ? { attestationState } : {}),
      ...(attestationPending ? { attestationPending: true } : {}),
    }, { status: 201 });
  } catch (error: unknown) {
    // #321 — le champ `details` renvoyait le message Prisma brut au candidat
    //        (noms de tables, colonnes, contraintes). Toutes les erreurs MÉTIER
    //        de cette route sont renvoyées plus haut en 4xx explicites (401, 400,
    //        404, 409, 423) : rien de utile n'est perdu. Ici il ne reste que de
    //        la technique, qui part en journal serveur.
    return handleApiError(error, {
      route: '/api/exams/[id]/submit',
      operation: 'submit_exam',
    });
  }
}
