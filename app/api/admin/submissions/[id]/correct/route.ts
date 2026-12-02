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
  isCorrectableStatus,
  isPassed,
  readSubmissionScoringSnapshot,
  round2,
  withScoringSnapshot,
} from '@/lib/exams/scoring';
import { issueExamAttestation } from '@/lib/attestations/issue';

const CorrectBodySchema = z.object({
  part1Score: z.coerce.number().min(0).optional(),
  part2Score: z.coerce.number().min(0).nullable().optional(),
  part3Score: z.coerce.number().min(0).nullable().optional(),
  internshipScore: z.coerce.number().min(0).max(20).optional(),
  observations: z.string().optional(),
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

    const { part1Score, part2Score, part3Score, observations } = parsed.data;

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
    if (!isCorrectableStatus(submission.status)) {
      throw new ApiErrorImpl(
        'CONFLICT',
        `Correction refusée : transition ${submission.status} → GRADED interdite`,
      );
    }

    const { exam } = submission;
    const scoringSnapshot =
      readSubmissionScoringSnapshot(submission.answers) ??
      createScoringSnapshot(exam.parts, exam);
    const part1Enabled = exam.part1Enabled !== false;
    const part2Enabled = exam.part2Enabled !== false;
    const part3Enabled = exam.part3Enabled !== false;

    const mP1 = part1Enabled ? scoringSnapshot.maxPart1 : 0;
    const mP2 = part2Enabled ? scoringSnapshot.maxPart2 : 0;
    const mP3 = part3Enabled ? scoringSnapshot.maxPart3 : 0;
    const totalPoints = scoringSnapshot.totalMax;

    // Validation des scores fournis (bornés par le barème, parts activées uniquement)
    if (part1Score !== undefined && part1Enabled && (part1Score < 0 || part1Score > mP1)) {
      throw new ApiErrorImpl('VALIDATION', `Le score Partie 1 doit être entre 0 et ${mP1}`);
    }
    if (part2Score != null && part2Enabled && (part2Score < 0 || part2Score > mP2)) {
      throw new ApiErrorImpl('VALIDATION', `Le score Partie 2 doit être entre 0 et ${mP2}`);
    }
    if (part3Score != null && part3Enabled && (part3Score < 0 || part3Score > mP3)) {
      throw new ApiErrorImpl('VALIDATION', `Le score Partie 3 doit être entre 0 et ${mP3}`);
    }

    // Parts désactivées ignorées ; sinon valeur fournie > valeur stockée > 0.
    // Sentinelle « non corrigé » : null (ou undefined) sur une partie activée
    // en PREMIÈRE correction → refus de passer GRADED (pas de fausse réussite).
    const isFirstGrading = submission.status !== 'GRADED';
    const qcmManual =
      part1Enabled &&
      (exam as { part1AutoGrade?: boolean | null }).part1AutoGrade === false;
    if (isFirstGrading) {
      if (qcmManual && part1Score == null) {
        throw new ApiErrorImpl(
          'VALIDATION',
          'Partie 1 non corrigée : la correction automatique est désactivée pour cet examen, saisissez un score avant de valider'
        );
      }
      if (part2Enabled && part2Score == null) {
        throw new ApiErrorImpl(
          'VALIDATION',
          'Partie 2 non corrigée : saisissez un score avant de valider'
        );
      }
      if (part3Enabled && part3Score == null) {
        throw new ApiErrorImpl(
          'VALIDATION',
          'Partie 3 non corrigée : saisissez un score avant de valider'
        );
      }
    }

    const scorePart1 = round2(
      part1Enabled ? part1Score ?? submission.scorePart1 ?? 0 : 0
    );
    const scorePart2 = round2(
      part2Enabled ? part2Score ?? submission.scorePart2 ?? 0 : 0
    );
    const scorePart3 = round2(
      part3Enabled ? part3Score ?? submission.scorePart3 ?? 0 : 0
    );

    // Échelle canonique : totalScore = somme brute, finalScore = pourcentage.
    // #124 — internshipScore reste un composant séparé de l'attestation.
    const canonicalScore = calculateCanonicalScore(
      scoringSnapshot,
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
    const updatedAnswers = withScoringSnapshot(currentAnswers, scoringSnapshot);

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
      },
    });

    // Attestation (hub unique) : émise si réussi, mise à jour ou révoquée sinon.
    // Appelée pour tout examen OFFICIAL — issueExamAttestation gère la
    // re-correction (upsert score/mention) et la révocation (REJECTED si !passed).
    let attestationGenerated = false;
    let attestationError: string | undefined;

    if (exam.type === 'OFFICIAL') {
      const attestation = await issueExamAttestation(id);
      attestationGenerated = attestation.created;
      attestationError = attestation.error;
    }

    // Notification du candidat (Email) — score en POURCENTAGE
    if (submission.candidate.email) {
      emailService.sendExamResults(
        submission.candidate.email,
        submission.candidate.name || '',
        exam.title,
        finalScore,
        passed,
        exam.type
      ).catch((err) => console.error('[EMAIL_NOTIF_ERROR]', err));
    }

    // Notification du candidat (In-App) — score en POURCENTAGE
    if (submission.userId) {
      const isMock = exam.type === 'MOCK';
      await createNotification({
        userId: submission.userId,
        type: 'EXAM_RESULT_PUBLISHED',
        title: passed
          ? isMock
            ? 'Entraînement corrigé ! 🎯'
            : 'Examen corrigé ! 🎉'
          : 'Correction disponible',
        message: passed
          ? isMock
            ? `Votre auto-évaluation "${exam.title}" a été corrigée. Score: ${totalScore}/${totalPoints} (${finalScore.toFixed(2)}%).`
            : `Félicitations ! Votre examen "${exam.title}" a été corrigé avec une moyenne globale de ${finalScore.toFixed(2)}/100.${attestationGenerated ? ' Votre attestation est prête.' : ''}`
          : `La correction de "${exam.title}" est terminée. Moyenne: ${finalScore.toFixed(2)}/100.`,
        // Il n'existe pas de page /transcript : le relevé est consultable
        // dans /results, comme pour un examen officiel.
        link: isMock ? '/results' : passed ? '/attestations' : '/results',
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
        maxScore: totalPoints,
        finalScore,
        internshipScore,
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
