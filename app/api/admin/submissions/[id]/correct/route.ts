import { NextResponse } from 'next/server';
import { z } from 'zod';
import { Prisma } from '@prisma/client';
import { prisma } from '@/lib/prisma';
import { getAdminUser } from '@/lib/auth';
import { handleApiError, ApiErrorImpl } from '@/lib/error-handler';
import { emailService } from '@/lib/email';
import { createNotification } from '@/lib/notifications';
import { createAuditLog } from '@/lib/audit';
import { sanitizeInput } from '@/lib/sanitization';
import {
  calculateCanonicalScore,
  createScoringSnapshot,
  isPassed,
  aggregatePartScores,
  findUnscoredRequiredParts,
  readPartScores,
  readSubmissionScoringSnapshot,
  round2,
  validatePartScores,
  withPartScores,
  withScoringSnapshot,
} from '@/lib/exams/scoring';
import { issueExamAttestation } from '@/lib/attestations/issue';
import {
  classifyIssueResult,
  recordIssueState,
} from '@/lib/attestations/issue-state';
import { canGrade } from '@/lib/exams/session-status';

const CorrectBodySchema = z.object({
  part1Score: z.coerce.number().min(0).optional(),
  part2Score: z.coerce.number().min(0).nullable().optional(),
  part3Score: z.coerce.number().min(0).nullable().optional(),
  internshipScore: z.coerce.number().min(0).max(20).optional(),
  // Notes par partie réelle (clé = `order` de l'ExamPart). Prioritaires sur
  // part1Score/2/3 quand présentes : pas de double comptage.
  partScores: z.record(z.string(), z.coerce.number().min(0)).optional(),
  // Le formulaire admin envoie `null` quand observations est vide.
  observations: z.string().nullable().optional(),
  // `false` = brouillon : on conserve les notes sans publier ni agréger.
  // Par défaut `true` pour ne pas casser les appels historiques.
  finalize: z.boolean().optional(),
}).superRefine((value, ctx) => {
  // `z.coerce.number()` accepte Infinity (Infinity >= 0) : rejet explicite.
  const single = [
    value.part1Score,
    value.part2Score,
    value.part3Score,
    value.internshipScore,
  ];
  for (const score of single) {
    if (score != null && !Number.isFinite(score)) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: 'Une note doit être un nombre fini',
      });
    }
  }
  for (const [key, score] of Object.entries(value.partScores ?? {})) {
    if (!Number.isFinite(score)) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['partScores', key],
        message: 'Une note doit être un nombre fini',
      });
    }
  }
});

// POST /api/admin/submissions/[id]/correct - Hub unique de correction
export async function POST(
  request: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const adminUser = await getAdminUser(request);
    if (!adminUser) {
      return NextResponse.json({ error: 'Non autorisé - Admin requis' }, { status: 401 });
    }

    const { id } = await params;
    const body = await request.json();

    // `z.coerce.number()` transforme `null` en 0 : refuser explicitement une
    // note absente envoyée dans `partScores` (la sentinelle « non noté » est
    // une clé manquante, pas un 0 implicite).
    if (body && typeof body === 'object' && !Array.isArray(body)) {
      const rawPartScores = (body as Record<string, unknown>).partScores;
      if (rawPartScores && typeof rawPartScores === 'object' && !Array.isArray(rawPartScores)) {
        const nullScore = Object.entries(rawPartScores as Record<string, unknown>)
          .find(([, value]) => value === null);
        if (nullScore) {
          throw new ApiErrorImpl(
            'VALIDATION',
            `La note de la partie ${nullScore[0]} doit être un nombre`,
          );
        }
      }
    }

    const parsed = CorrectBodySchema.safeParse(body);
    if (!parsed.success) {
      throw new ApiErrorImpl(
        'VALIDATION',
        'Données de correction invalides',
        parsed.error.flatten()
      );
    }

    const { part1Score, part2Score, part3Score, partScores, observations, finalize } = parsed.data;
    // Un appel sans `finalize` valide la correction (comportement historique).
    // `finalize: false` enregistre un brouillon récupérable sans publier de note.
    const isFinal = finalize !== false;

    // Récupérer la soumission avec l'examen
    const submission = await prisma.examSession.findUnique({
      where: { id },
      include: {
        exam: { include: { parts: { orderBy: { order: 'asc' } } } },
        candidate: true,
      },
    });

    if (!submission) {
      throw new ApiErrorImpl('NOT_FOUND', 'Soumission non trouvée');
    }

    if (!submission.submittedAt) {
      throw new ApiErrorImpl(
        'CONFLICT',
        'Correction refusée : la session n’est pas soumise',
      );
    }
    // Matrice de statuts partagée : PENDING_REVIEW, COMPLETED et GRADED sont
    // corrigeables ; IN_PROGRESS/PENDING et les statuts terminaux ne le sont pas.
    if (!canGrade(submission.status)) {
      throw new ApiErrorImpl(
        'CONFLICT',
        `Correction refusée : transition ${submission.status} → GRADED interdite`,
      );
    }

    const { exam } = submission;
    // Les copies legacy n'ont pas de tableau `parts` : on retombe sur les
    // champs Partie 1/2/3 (aucune lecture de `.length` sur `undefined`).
    const parts = exam.parts ?? [];
    const storedPartScores = readPartScores(submission.answers);
    // Dès que des notes par partie réelle existent (envoyées ou déjà brouillon),
    // elles priment sur les champs legacy (pas de double comptage) et sont
    // agrégées par type une seule fois.
    const usesPartScores = parts.length > 0 && (partScores !== undefined || storedPartScores !== null);
    const effectivePartScores = usesPartScores
      ? { ...(storedPartScores ?? {}), ...(partScores ?? {}) }
      : null;
    if (usesPartScores && effectivePartScores) {
      const invalid = validatePartScores(parts, effectivePartScores);
      if (invalid) throw new ApiErrorImpl('VALIDATION', invalid);
    }
    const scoringSnapshot =
      readSubmissionScoringSnapshot(submission.answers) ??
      createScoringSnapshot(exam.parts, exam);
    const part1Enabled = exam.part1Enabled !== false;
    const part2Enabled = exam.part2Enabled !== false;
    const part3Enabled = exam.part3Enabled !== false;

    // Le barème d'une partie reste connu même si la configuration de l'examen
    // la marque « désactivée » : l'admin peut saisir une note manuelle sur
    // TOUTES les parties de l'épreuve (ex. examens sans QCM ni étude de cas).
    const mP1 = scoringSnapshot.maxPart1;
    const mP2 = scoringSnapshot.maxPart2;
    const mP3 = scoringSnapshot.maxPart3;
    const totalPoints = scoringSnapshot.totalMax;

    // Validation : une note est bornée par le barème QUAND il existe. Une
    // partie sans barème (max = 0) accepte la note manuelle saisie par l'admin.
    // Les notes par partie réelle sont validées plus haut (validatePartScores).
    if (!usesPartScores) {
      if (part1Score !== undefined && (part1Score < 0 || (mP1 > 0 && part1Score > mP1))) {
        throw new ApiErrorImpl('VALIDATION', `Le score Partie 1 doit être entre 0 et ${mP1}`);
      }
      if (part2Score != null && (part2Score < 0 || (mP2 > 0 && part2Score > mP2))) {
        throw new ApiErrorImpl('VALIDATION', `Le score Partie 2 doit être entre 0 et ${mP2}`);
      }
      if (part3Score != null && (part3Score < 0 || (mP3 > 0 && part3Score > mP3))) {
        throw new ApiErrorImpl('VALIDATION', `Le score Partie 3 doit être entre 0 et ${mP3}`);
      }
    }

    // Reprise d'un brouillon legacy : les notes déjà saisies restent
    // disponibles même si le navigateur ne les renvoie pas.
    const draftLegacy =
      submission.answers &&
      typeof submission.answers === 'object' &&
      !Array.isArray(submission.answers)
        ? ((submission.answers as Record<string, unknown>)._draftLegacyScores as
            | {
                part1Score?: number | null;
                part2Score?: number | null;
                part3Score?: number | null;
              }
            | undefined)
        : undefined;
    const givenPart1 = part1Score ?? draftLegacy?.part1Score ?? undefined;
    const givenPart2 = part2Score ?? draftLegacy?.part2Score ?? undefined;
    const givenPart3 = part3Score ?? draftLegacy?.part3Score ?? undefined;

    const isFirstGrading = submission.status !== 'GRADED';
    // Une session déjà GRADED ne doit jamais perdre ses notes, même lors d'une
    // re-correction progressive : on exige donc la complétude dans ce cas.
    const requireComplete = isFinal || submission.status === 'GRADED';
    if (parts.length > 0) {
      // Une épreuve à parties réelles ne peut pas être validée avec seulement
      // les colonnes legacy : ce serait noter 0 les parties non renseignées.
      if (!usesPartScores && requireComplete) {
        throw new ApiErrorImpl(
          'VALIDATION',
          'Notes par partie manquantes : corrigez chaque partie de l’épreuve',
        );
      }
      const missing = findUnscoredRequiredParts(parts, effectivePartScores);
      if (requireComplete && missing.length > 0) {
        const first = missing[0];
        throw new ApiErrorImpl(
          'VALIDATION',
          `Partie ${first.order} non corrigée : saisissez une note pour « ${first.title ?? `Partie ${first.order}`} »`,
        );
      }
    }
    const part1Required =
      part1Enabled || mP1 > 0 ||
      (exam as { part1AutoGrade?: boolean | null }).part1AutoGrade === false;
    if (!usesPartScores && isFirstGrading && requireComplete) {
      if (part1Required && givenPart1 == null) {
        throw new ApiErrorImpl(
          'VALIDATION',
          'Partie 1 non corrigée : saisissez un score avant de valider'
        );
      }
      if ((part2Enabled || mP2 > 0) && givenPart2 == null) {
        throw new ApiErrorImpl(
          'VALIDATION',
          'Partie 2 non corrigée : saisissez un score avant de valider'
        );
      }
      if ((part3Enabled || mP3 > 0) && givenPart3 == null) {
        throw new ApiErrorImpl(
          'VALIDATION',
          'Partie 3 non corrigée : saisissez un score avant de valider'
        );
      }
    }

    const aggregated = usesPartScores && effectivePartScores
      ? aggregatePartScores(parts, effectivePartScores)
      : null;
    const scorePart1 = round2(
      aggregated?.part1 ?? givenPart1 ?? submission.scorePart1 ?? 0,
    );
    const scorePart2 = round2(
      aggregated?.part2 ?? givenPart2 ?? submission.scorePart2 ?? 0,
    );
    const scorePart3 = round2(
      aggregated?.part3 ?? givenPart3 ?? submission.scorePart3 ?? 0,
    );

    // Échelle canonique : totalScore = somme brute, finalScore = pourcentage.
    // Le dénominateur RESTE le barème figé de l'examen : une note saisie sur
    // une partie sans barème ne peut pas modifier le barème (sinon 15/20 + 8
    // hors barème deviendrait 23/28). Le pourcentage est plafonné à 100 %.
    // #124 — internshipScore reste un composant séparé de l'attestation.
    const effectiveTotalMax = totalPoints;
    const effectiveSnapshot = { ...scoringSnapshot, totalMax: effectiveTotalMax };
    const canonicalScore = calculateCanonicalScore(
      effectiveSnapshot,
      { part1: scorePart1, part2: scorePart2, part3: scorePart3 },
      true,
    );
    const { totalScore, finalScore } = canonicalScore;
    // Note de stage : uniquement si l'examen l'attribue (opt-in par examen).
    // Sinon 0 forcé : elle est masquée partout et n'entre dans aucun calcul.
    const internshipEnabled = (exam as { internshipEnabled?: boolean }).internshipEnabled === true;
    const internshipScore = round2(
      internshipEnabled ? (parsed.data.internshipScore ?? submission.internshipScore ?? 0) : 0,
    );
    const passed = isPassed(finalScore, exam.passingScore);

    const currentAnswers: Record<string, unknown> =
      submission.answers &&
      typeof submission.answers === 'object' &&
      !Array.isArray(submission.answers)
        ? { ...(submission.answers as Record<string, unknown>) }
        : {};
    const withSnapshot = withScoringSnapshot(currentAnswers, effectiveSnapshot);
    const updatedAnswers = effectivePartScores
      ? withPartScores(withSnapshot, effectivePartScores)
      : withSnapshot;
    const sanitizedObservations = observations ? sanitizeInput(observations) : null;

    // Brouillon : on garde les notes déjà saisies (answers) et les observations
    // sans changer de statut, sans calculer de note finale et sans avertir le
    // candidat. La reprise se fait depuis answers._partScores / _draftLegacyScores.
    const isDraft = !isFinal && submission.status !== 'GRADED';
    if (isDraft) {
      const draftAnswers: Record<string, unknown> = { ...withSnapshot };
      if (effectivePartScores) draftAnswers._partScores = effectivePartScores;
      if (!usesPartScores) {
        const nextDraftLegacy: Record<string, number> = {};
        if (draftLegacy?.part1Score != null) nextDraftLegacy.part1Score = draftLegacy.part1Score;
        if (draftLegacy?.part2Score != null) nextDraftLegacy.part2Score = draftLegacy.part2Score;
        if (draftLegacy?.part3Score != null) nextDraftLegacy.part3Score = draftLegacy.part3Score;
        if (part1Score !== undefined) nextDraftLegacy.part1Score = part1Score;
        if (part2Score != null) nextDraftLegacy.part2Score = part2Score;
        if (part3Score != null) nextDraftLegacy.part3Score = part3Score;
        if (Object.keys(nextDraftLegacy).length > 0) {
          draftAnswers._draftLegacyScores = nextDraftLegacy;
        }
      }
      const draftResult = await prisma.examSession.updateMany({
        where: {
          id,
          status: submission.status,
          submittedAt: { not: null },
          // Concurrence admin : deux correcteurs ne doivent pas écraser la
          // même version ni envoyer deux notifications / générer deux PDF.
          updatedAt: submission.updatedAt,
        },
        data: {
          observations: sanitizedObservations,
          answers: draftAnswers as Prisma.InputJsonValue,
        },
      });
      if (draftResult.count === 0) {
        throw new ApiErrorImpl(
          'CONFLICT',
          'Enregistrement refusé : la session a été modifiée simultanément',
        );
      }
      await createAuditLog({
        userId: adminUser.id,
        action: 'UPDATE_GRADE',
        resource: 'ExamSession',
        resourceId: id,
        oldValue: {
          status: submission.status,
          observations: submission.observations ?? null,
          partScores: storedPartScores ?? null,
        },
        newValue: {
          status: submission.status,
          finalized: false,
          correctorId: adminUser.id,
          observations: sanitizedObservations,
          partScores: effectivePartScores ?? null,
          draftLegacyScores: draftAnswers._draftLegacyScores ?? null,
        },
      });
      return NextResponse.json({
        message: 'Brouillon de correction enregistré',
        success: true,
        finalized: false,
        submission: {
          id,
          status: submission.status,
          scorePart1: submission.scorePart1,
          scorePart2: submission.scorePart2,
          scorePart3: submission.scorePart3,
          totalScore: submission.totalScore,
          maxScore: effectiveTotalMax,
          finalScore: null,
          internshipScore: submission.internshipScore,
          partScores: effectivePartScores ?? null,
          gradedAt: submission.gradedAt ?? null,
        },
        passed: null,
        attestationGenerated: false,
      });
    }

    // Validation finale : le brouillon legacy ne doit plus ressortir dans les
    // answers une fois les colonnes agrégées écrites.
    delete updatedAnswers._draftLegacyScores;

    const updateResult = await prisma.examSession.updateMany({
      where: {
        id,
        status: submission.status,
        submittedAt: { not: null },
      },
      data: {
        status: 'GRADED',
        score: scorePart1,
        scorePart1,
        scorePart2,
        scorePart3,
        totalScore,
        finalScore,
        internshipScore,
        gradedAt: new Date(),
        gradedBy: adminUser.id,
        observations: sanitizedObservations,
        answers: updatedAnswers as Prisma.InputJsonValue,
      },
    });
    if (updateResult.count === 0) {
      throw new ApiErrorImpl(
        'CONFLICT',
        'Correction refusée : la session a été modifiée simultanément',
      );
    }
    const updatedSubmission = {
      ...submission,
      status: 'GRADED' as const,
      ...canonicalScore,
      internshipScore,
      gradedAt: new Date(),
      gradedBy: adminUser.id,
    };

    // Journal d'audit (avant / après)
    const isNewGrading = submission.status !== 'GRADED';
    await createAuditLog({
      userId: adminUser.id,
      action: isNewGrading ? 'GRADE_EXAM' : 'UPDATE_GRADE',
      resource: 'ExamSession',
      resourceId: id,
      oldValue: {
        score: submission.score,
        scorePart1: submission.scorePart1,
        scorePart2: submission.scorePart2,
        scorePart3: submission.scorePart3,
        totalScore: submission.totalScore,
        finalScore: submission.finalScore,
        internshipScore: submission.internshipScore,
        status: submission.status,
        partScores: storedPartScores ?? null,
      },
      newValue: {
        score: scorePart1,
        scorePart1,
        scorePart2,
        scorePart3,
        totalScore,
        finalScore,
        internshipScore,
        status: 'GRADED',
        finalized: true,
        // Traçabilité : qui a corrigé, quelles notes ont été modifiées et
        // quand la validation finale a eu lieu.
        correctorId: adminUser.id,
        gradedBy: adminUser.id,
        validatedAt: updatedSubmission.gradedAt.toISOString(),
        observations: sanitizedObservations,
        partScores: effectivePartScores ?? null,
      },
    });

    // Attestation (hub unique) : émise si réussi, mise à jour ou révoquée sinon.
    // Appelée pour tout examen OFFICIAL — issueExamAttestation gère la
    // re-correction (upsert score/mention) et la révocation (REJECTED si !passed).
    let attestationGenerated = false;
    let attestationError: string | undefined;
    // `showResults=false` : la note et la réussite ne doivent fuir ni par
    // e-mail ni par notification, et aucun document probant n'est émis.
    const resultsVisible = exam.showResults !== false;

    if (exam.type === 'OFFICIAL' && resultsVisible) {
      const result = await issueExamAttestation(id);
      attestationGenerated = result?.created ?? false;
      attestationError = result?.error;
      // #476 — la correction admin est aussi une voie d'émission : le même
      // état stable est journalisé, sinon le candidat resterait bloqué sur
      // l'état « en attente » de la soumission initiale.
      await recordIssueState({
        sessionId: id,
        candidateUserId: submission.userId ?? '',
        origin: 'ADMIN',
        classification: classifyIssueResult(result),
        actorId: adminUser.id ?? '',
        ipAddress: request.headers.get('x-forwarded-for') || 'unknown',
      });
    }

    // Notification du candidat (Email) — score en POURCENTAGE
    if (submission.candidate.email && resultsVisible) {
      emailService.sendExamResults(
        submission.candidate.email,
        submission.candidate.name || '',
        exam.title,
        finalScore,
        passed,
        exam.type,
        attestationGenerated ?? false,
      ).catch((err) => console.error('[EMAIL_NOTIF_ERROR]', err));
    }

    // Notification du candidat (In-App) — score en POURCENTAGE
    if (submission.userId) {
      const isMock = exam.type === 'MOCK';
      await createNotification({
        userId: submission.userId,
        type: 'EXAM_RESULT_PUBLISHED',
        title: !resultsVisible
          ? 'Correction disponible'
          : passed
            ? isMock
              ? 'Entraînement corrigé ! 🎯'
              : 'Examen corrigé ! 🎉'
            : 'Correction disponible',
        message: !resultsVisible
          ? `La correction de "${exam.title}" est terminée. Consultez votre espace candidat.`
          : passed
            ? isMock
              ? `Votre auto-évaluation "${exam.title}" a été corrigée. Score: ${totalScore}/${effectiveTotalMax} (${finalScore.toFixed(2)}%).`
              : `Félicitations ! Votre examen "${exam.title}" a été corrigé avec une moyenne globale de ${finalScore.toFixed(2)}/100.${attestationGenerated ? ' Votre attestation est prête.' : ''}`
            : `La correction de "${exam.title}" est terminée. Moyenne: ${finalScore.toFixed(2)}/100.`,
        // Il n'existe pas de page /transcript : le relevé est consultable
        // dans /results, comme pour un examen officiel.
        link: !resultsVisible ? '/results' : isMock ? '/results' : passed ? '/attestations' : '/results',
      });
    }

    return NextResponse.json({
      message: 'Correction enregistrée avec succès',
      success: true,
      finalized: true,
      submission: {
        id: updatedSubmission.id,
        status: updatedSubmission.status,
        gradedBy: adminUser.id,
        scorePart1,
        scorePart2,
        scorePart3,
        totalScore,
        maxScore: effectiveTotalMax,
        finalScore,
        internshipScore,
        partScores: effectivePartScores ?? null,
        gradedAt: updatedSubmission.gradedAt,
      },
      passed,
      attestationGenerated,
      attestationError,
    });
  } catch (error: unknown) {
    return handleApiError(error, { route: '/api/admin/submissions/[id]/correct' });
  }
}
