// app/api/exams/[id]/submit/route.ts
import { NextResponse } from 'next/server';
import { Prisma } from '@prisma/client';
import { prisma } from '@/lib/prisma';
import { getAdminUser, getCurrentUser } from '@/lib/auth';
import { applyRateLimitByUser } from '@/lib/rate-limit';
import {
  calculateCanonicalScore,
  computePart1Score,
  createScoringSnapshot,
  isPassed,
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
import { createNotification, notifyAllAdmins } from '@/lib/notifications';
import { issueExamAttestation } from '@/lib/attestations/issue';
import {
  findMissingRequired,
  type CompletenessPart,
} from '@/lib/exams/completeness';
import {
  checkExamEligibility,
  enrollmentForbiddenResponse,
} from '@/lib/exams/eligibility';
import { hasOpened, lockedPayload, SUBMIT_GRACE_MS } from '@/lib/exams/time';
import { handleApiError } from '@/lib/error-handler';

const MAX_ANSWERS_BYTES = 1_000_000;
const MAX_ANSWER_ENTRIES = 1_000;
const MAX_TEXT_LENGTH = 20_000;
const MAX_SELECTED_OPTIONS = 100;

/**
 * Refus d'émission lié à l'identité : le rattrapage post-vérification
 * informera le candidat, aucune notification immédiate ici.
 */
function isIdentityBlock(error: string | undefined): boolean {
  return (
    error === 'IDENTITY_NOT_VERIFIED' ||
    error?.startsWith('IDENTITY_NOT_VERIFIED') === true
  );
}

/**
 * Code de raison transmis aux admins — jamais le message technique brut :
 * celui-ci peut contenir des chemins, des identifiants ou des données civiles.
 */
function attestationFailureReason(error: string | undefined): string {
  if (!error) return 'UNKNOWN';
  const value = error.toLowerCase();
  if (value.includes('identity_not_verified')) return 'IDENTITY_NOT_VERIFIED';
  if (value.includes('pdf')) return 'PDF_GENERATION';
  if (value.includes('scellement') || value.includes('seal')) return 'SEAL';
  if (value.includes('formation')) return 'FORMATION';
  if (
    value.includes('identité incomplète') ||
    value.includes('identite incomplete')
  ) {
    return 'IDENTITY_INCOMPLETE';
  }
  return 'TECHNICAL';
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
  type: string;
  points: number;
  questions: Array<{
    id: string;
    type: string;
    isRequired?: boolean | null;
    options: Array<{ id: string; isCorrect: boolean }>;
  }>;
};

function validateAnswers(
  value: unknown,
  parts: ScoredPart[],
): AnswerMap | null {
  if (value === null || typeof value !== 'object' || Array.isArray(value)) {
    return null;
  }

  let serialized: string;
  try {
    serialized = JSON.stringify(value);
  } catch {
    return null;
  }
  if (
    Buffer.byteLength(serialized, 'utf8') > MAX_ANSWERS_BYTES ||
    Object.keys(value).length > MAX_ANSWER_ENTRIES
  ) {
    return null;
  }

  const questions = new Map(
    parts.flatMap((part) =>
      part.questions.map((question) => [question.id, { part, question }] as const),
    ),
  );
  const hasOpenPart = parts.some((part) => part.type === 'OPEN');
  const hasCaseStudy = parts.some((part) => part.type === 'CASE_STUDY');
  const answers: AnswerMap = {};

  for (const [key, answer] of Object.entries(value)) {
    if (key === 'part2' && hasOpenPart) {
      if (typeof answer !== 'string' || answer.length > MAX_TEXT_LENGTH) return null;
      answers[key] = answer;
      continue;
    }
    if (key === 'part3' && hasCaseStudy) {
      if (typeof answer !== 'string' || answer.length > MAX_TEXT_LENGTH) return null;
      answers[key] = answer;
      continue;
    }

    const found = questions.get(key);
    if (!found) return null;
    const { part, question } = found;
    if (part.type === 'OPEN') {
      if (typeof answer !== 'string' || answer.length > MAX_TEXT_LENGTH) return null;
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
        return null;
      }
    } else if (typeof answer !== 'string') {
      return null;
    }
    if (typeof answer === 'string' && answer.length > 200) return null;

    const optionIds = new Set(question.options.map((option) => option.id));
    const selected = Array.isArray(answer) ? answer : [answer];
    if (selected.some((id) => !optionIds.has(id))) return null;
    answers[key] = answer as AnswerValue;
  }

  return answers;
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
    const rawAnswers = body?.answers;
    if (
      rawAnswers === null ||
      typeof rawAnswers !== 'object' ||
      Array.isArray(rawAnswers)
    ) {
      return NextResponse.json(
        { error: 'Réponses manquantes ou invalides' },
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
      return NextResponse.json({ error: 'Session déjà soumise' }, { status: 409 });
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
    // Barème figé : calculé avant la validation des réponses afin qu'un rejeu
    // après perte de réponse puisse reconstruire la réponse d'origine même si
    // le client renvoie un payload différent (ou invalide).
    const snapshot = createScoringSnapshot(typedParts, exam);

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
      return NextResponse.json({ error: 'Session déjà soumise' }, { status: 409 });
    }

    const answers = validateAnswers(rawAnswers, typedParts);
    if (!answers) {
      return NextResponse.json(
        { error: 'Réponses manquantes, invalides ou hors examen' },
        { status: 400 },
      );
    }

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

    // Partie 1 : correction automatique SAUF dispense explicite par examen
    // (`part1AutoGrade: false` — l'admin attribue alors la note lui-même).
    const qcmPresent = typedParts.some((part) => part.type === 'QCM');
    const autoGradePart1 = exam.part1AutoGrade !== false;
    const scorePart1 = qcmPresent && autoGradePart1 ? autoGradeQcm(typedParts, answers) : 0;
    const hasManualGrading =
      typedParts.some((part) => part.type !== 'QCM') ||
      (qcmPresent && !autoGradePart1);
    // Une session QCM-only est corrigée immédiatement. `GRADED` est l'état
    // canonique exigé par le hub d'attestation ; `COMPLETED` autorise encore
    // une nouvelle soumission et ne doit donc pas être assimilé à une
    // correction validée. Les sessions avec correction manuelle restent en
    // PENDING_REVIEW jusqu'au passage par l'endpoint admin.
    const finalStatus = hasManualGrading ? 'PENDING_REVIEW' : 'GRADED';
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
      return NextResponse.json({ error: 'Session déjà soumise' }, { status: 409 });
    }
    if (outcome.auditDeliveryFailed) {
      console.error('[SUBMISSION_AUDIT_DELIVERY_PENDING]', {
        sessionId: existingSession.id,
      });
    }

    // Effet de bord post-commit : retry borné, jamais fatal. Le brouillon
    // résiduel reste inerte car la route /draft refuse les sessions soumises.
    await deleteDraftAfterCommit(examId, user.id);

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

    // 2.5 — l'échec d'émission n'est plus avalé dans un console.error. Une
    // attestation non émise reste visible comme « en attente » pour le
    // candidat et remontée aux admins, SAUF quand le refus est intentionnel
    // (identité non vérifiée, attestation récupérée/révoquée).
    //
    // #474 — tout ce qui suit le commit est NON FATAL : une panne de
    // notification ne doit pas répondre 500 pour une soumission enregistrée
    // (c'est précisément le scénario de « réponse perdue après commit »).
    let attestationPending = false;
    try {
      if (
        finalStatus === 'GRADED' &&
        isPassed(score.finalScore, exam.passingScore) &&
        exam.type === 'OFFICIAL' &&
        exam.formationId &&
        updatedSession?.id
      ) {
        let issueResult: Awaited<ReturnType<typeof issueExamAttestation>> | undefined;
        try {
          issueResult = await issueExamAttestation(updatedSession.id);
        } catch {
          // Une panne d'émission ne doit jamais transformer une soumission
          // acceptée en erreur : le rattrapage administratif reprendra la main.
          issueResult = { created: false, error: 'TECHNICAL' };
        }
        const issueError = issueResult?.error;
        if (issueError && !isIdentityBlock(issueError) && !issueResult?.skipped) {
          attestationPending = true;
          await createNotification({
            userId: user.id,
            type: 'GENERAL',
            title: 'Attestation en attente',
            message:
              'Votre réussite est enregistrée. Votre attestation sera disponible dans votre espace candidat dès que les conditions de délivrance seront réunies.',
            link: '/attestations',
          });
          await notifyAllAdmins({
            type: 'GENERAL',
            title: "Émission d'attestation en échec",
            message: `L'émission de l'attestation a échoué pour une session réussie (${updatedSession.id}).`,
            link: '/admin/attestations',
            metadata: {
              sessionId: updatedSession.id,
              reason: attestationFailureReason(issueError),
            },
          });
        }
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
      // Aucun message technique brut côté candidat : seulement ce drapeau.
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
