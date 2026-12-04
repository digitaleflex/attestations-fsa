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

    const parsed = CorrectBodySchema.safeParse(body);
    if (!parsed.success) {
      throw new ApiErrorImpl(
        'VALIDATION',
        'Données de correction invalides',
        parsed.error.flatten()
      );
    }

    const { part1Score, part2Score, part3Score, partScores, observations } = parsed.data;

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
    const parts = exam.parts;
    const storedPartScores = readPartScores(submission.answers);
    // Dès que l'admin envoie des notes par partie réelle, elles priment sur
    // les champs legacy (pas de double comptage) et sont agrégées par type.
    const usesPartScores = partScores !== undefined && parts.length > 0;
    const effectivePartScores = usesPartScores
      ? { ...(storedPartScores ?? {}), ...partScores }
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

    // Valeur fournie > valeur stockée > 0 — pour TOUTES les parties, y compris
    // celles désactivées dans la configuration : elles doivent pouvoir être
    // corrigées manuellement.
    // Sentinelle « non corrigé » : null (ou undefined) sur une partie qui a un
    // barème ou qui est activée, en PREMIÈRE correction → refus de passer GRADED
    // (pas de fausse réussite). Une partie sans barème ni activation reste
    // facultative.
    const isFirstGrading = submission.status !== 'GRADED';
    // Une copie historique sans `_partScores` doit être re-notée intégralement :
    // sinon une re-correction partielle écraserait les colonnes agrégées.
    if (usesPartScores && effectivePartScores && (isFirstGrading || !storedPartScores)) {
      // Chaque partie portant des points doit être notée en première
      // correction : c'est la seule façon de garantir que A, B, C et D
      // correspondent bien au barème de l'épreuve.
      const missing = parts.find(
        (part) => (part.points ?? 0) > 0 && effectivePartScores[String(part.order ?? 0)] === undefined,
      );
      if (missing) {
        throw new ApiErrorImpl(
          'VALIDATION',
          `Partie ${missing.order} non corrigée : saisissez une note pour « ${missing.title} »`,
        );
      }
    }
    const part1Required =
      part1Enabled || mP1 > 0 ||
      (exam as { part1AutoGrade?: boolean | null }).part1AutoGrade === false;
    if (!usesPartScores && isFirstGrading) {
      if (part1Required && part1Score == null) {
        throw new ApiErrorImpl(
          'VALIDATION',
          'Partie 1 non corrigée : saisissez un score avant de valider'
        );
      }
      if ((part2Enabled || mP2 > 0) && part2Score == null) {
        throw new ApiErrorImpl(
          'VALIDATION',
          'Partie 2 non corrigée : saisissez un score avant de valider'
        );
      }
      if ((part3Enabled || mP3 > 0) && part3Score == null) {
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
      aggregated?.part1 ?? part1Score ?? submission.scorePart1 ?? 0,
    );
    const scorePart2 = round2(
      aggregated?.part2 ?? part2Score ?? submission.scorePart2 ?? 0,
    );
    const scorePart3 = round2(
      aggregated?.part3 ?? part3Score ?? submission.scorePart3 ?? 0,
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
        observations: observations ? sanitizeInput(observations) : null,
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
        observations: observations ? sanitizeInput(observations) : null,
        partScores: effectivePartScores ?? null,
      },
    });

    // Attestation (hub unique) : émise si réussi, mise à jour ou révoquée sinon.
    // Appelée pour tout examen OFFICIAL — issueExamAttestation gère la
    // re-correction (upsert score/mention) et la révocation (REJECTED si !passed).
    let attestationGenerated = false;
    let attestationError: string | undefined;

    if (exam.type === 'OFFICIAL') {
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

    // `showResults=false` : la note et la réussite ne doivent fuir ni par
    // e-mail ni par notification (les routes candidat les masquent déjà).
    const resultsVisible = exam.showResults !== false;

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
      submission: {
        id: updatedSubmission.id,
        status: updatedSubmission.status,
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
