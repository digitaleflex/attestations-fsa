import { NextResponse, NextRequest } from 'next/server';
import { prisma } from '@/lib/prisma';
import { getCurrentUser } from '@/lib/auth';
import {
  round2,
  isCorrected,
  resolveExamMax,
  computeFinalScore,
  isPassed,
  readPartScores,
} from '@/lib/exams/scoring';
import { isGradesVisible } from '@/lib/exams/grades-visibility';
import { resolveDocumentAccess } from '@/lib/documents/access';
import { buildCorrection } from '@/lib/exams/correction';

interface CustomBareme {
  totalMax?: number;
}

export async function GET(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const userSession = await getCurrentUser(request);
    if (!userSession) {
      return NextResponse.json({ message: "Non autorisé" }, { status: 401 });
    }

    const userId = userSession.id;

    const { id } = await params;

    const submission = await prisma.examSession.findUnique({
      where: { id },
      include: {
        exam: {
          select: {
            id: true,
            title: true,
            part1Points: true,
            part2Points: true,
            part3Points: true,
            part1Enabled: true,
            part2Enabled: true,
            part3Enabled: true,
            totalPoints: true,
            passingScore: true,
            showResults: true,
            internshipEnabled: true,
            type: true,
            name: true, // legacy field probably
            parts: {
              select: {
                id: true,
                order: true,
                title: true,
                type: true,
                points: true,
                questions: {
                  select: {
                    id: true,
                    text: true,
                    points: true,
                    order: true,
                    modelAnswer: true,
                    gradingNotes: true,
                    options: {
                      select: { id: true, text: true, isCorrect: true, feedback: true },
                    },
                  },
                  orderBy: { order: "asc" as const },
                },
              },
              orderBy: { order: "asc" as const },
            },
          }
        }
      }
    });

    if (!submission) {
      return NextResponse.json({ message: "Résultat non trouvé" }, { status: 404 });
    }

    // Vérifier que ce résultat appartient bien à l'utilisateur connecté
    if (submission.userId !== userId) {
      return NextResponse.json({ message: "Accès refusé" }, { status: 403 });
    }

    const answers = submission.answers as { _customBareme?: CustomBareme } | null;
    const customBareme = answers?._customBareme ?? null;
    const storedPartScores = readPartScores(submission.answers);

    const exam = submission.exam;
    const maxScore = customBareme?.totalMax ?? resolveExamMax(exam ?? {});
    const passingScore = exam?.passingScore ?? 65;

    const isDone = isCorrected(submission.status);
    const hasFinalScore =
      typeof submission.finalScore === "number" &&
      Number.isFinite(submission.finalScore) &&
      submission.finalScore > 0;

    // finalScore = pourcentage 0..100 ; fallback calculé sur les points bruts.
    const finalScoreValue = isDone
      ? hasFinalScore
        ? round2(submission.finalScore)
        : computeFinalScore(submission.totalScore, maxScore)
      : null;

    // `showResults` seul ne suffit pas : une session en délibération
    // (PENDING_REVIEW) ne publie aucune note, même si l'examen les autorise.
    const showResults = exam?.showResults !== false;
    const gradesVisible = isGradesVisible(
      submission.status,
      exam?.showResults,
      submission.resultsPublishedAt,
    );

    // Le corrigé type n'est communicable qu'après publication explicite de
    // CETTE copie, jamais sur le seul réglage global `showResults`.
    const resultsPublishedForSession =
      isCorrected(submission.status) && submission.resultsPublishedAt != null;

    // L'attestation n'est émise qu'après vérification d'identité : le
    // candidat voit ici ce qui bloque sa réception (et non plus l'épreuve).
    const [owner, attestation] = await Promise.all([
      prisma.user.findUnique({ where: { id: userId }, select: { identityStatus: true } }),
      prisma.attestation.findFirst({
        where: { sessionId: submission.id },
        select: { id: true, sessionId: true, status: true },
      }),
    ]);

    // Whitelist explicite : le spread `...submission` exposait userId,
    // gradedBy, archivedById, archiveReason, expiresAt et la configuration
    // complète de l'examen. Seuls les champs utiles au candidat sortent d'ici.
    return NextResponse.json({
      id: submission.id,
      examId: submission.examId,
      status: submission.status,
      startedAt: submission.startedAt,
      submittedAt: submission.submittedAt,
      gradedAt: submission.gradedAt ?? null,
      type: submission.type,
      // Projection minimale de l'examen : libellés et barème nécessaires à
      // l'affichage de la fiche, sans les parties, la description ni les
      // paramètres internes de publication.
      exam: {
        id: exam.id,
        title: exam.title,
        name: exam.name,
        part1Points: exam.part1Points,
        part2Points: exam.part2Points,
        part3Points: exam.part3Points,
        totalPoints: exam.totalPoints,
        passingScore: exam.passingScore,
        type: exam.type,
      },
      identityStatus: owner?.identityStatus ?? null,
      attestation: attestation ?? null,
      // #documents — état de déverrouillage dérivé de l'identité vérifiée et
      // de la publication effective des notes (pas seulement du statut brut).
      documents: resolveDocumentAccess({
        attestation,
        session: submission as never,
        identityStatus: owner?.identityStatus,
      }),
      // Vrai si l'examen publie ses résultats OU si cette copie a été publiée
      // par le bouton admin. Source de vérité pour l'interface.
      gradesVisible,
      // `score` est l'alias legacy de scorePart1 : il ne doit pas fuir quand
      // les notes sont masquées, pas plus que les observations de correction.
      score: gradesVisible ? submission.score : null,
      observations: null,
      totalScore: gradesVisible ? submission.totalScore : null,
      finalScore: gradesVisible ? finalScoreValue : null,
      scorePart1: gradesVisible ? submission.scorePart1 : null,
      scorePart2: gradesVisible ? submission.scorePart2 : null,
      scorePart3: gradesVisible ? submission.scorePart3 : null,
      // Note de stage : masquée si l'examen ne l'attribue pas.
      internshipScore: gradesVisible && exam?.internshipEnabled ? submission.internshipScore : null,
      // Plus d'`answers` brute : avec des notes masquées on ne garde que le
      // barème figé (les `_partScores` ne sortent jamais de cette route).
      answers: gradesVisible
        ? submission.answers
        : customBareme
          ? { _customBareme: customBareme }
          : null,
      // Détail par partie réelle (A, B, C, D) pour l'affichage candidat ;
      // vide quand les notes sont masquées.
      partScores: gradesVisible
        ? (exam?.parts ?? []).map((part) => ({
            order: part.order,
            title: part.title,
            type: part.type,
            points: part.points,
            score: storedPartScores?.[String(part.order)] ?? null,
          }))
        : [],
      // Corrigé détaillé : uniquement après publication explicite DE CETTE
      // COPIE (`resultsPublishedAt`). Le réglage global `showResults=true`
      // seul ne suffit pas : tant que la délibération n'est pas publiée pour
      // cette copie, aucun corrigé type ni consigne ne sort (anti-fuite #482).
      correction: buildCorrection(
        exam?.parts ?? [],
        resultsPublishedForSession ? (submission.answers as Record<string, unknown> | null) : null,
        resultsPublishedForSession,
      ),
      maxScore,
      passingScore,
      scorePercent: gradesVisible ? finalScoreValue : null,
      passed: gradesVisible
        ? isDone &&
          finalScoreValue !== null &&
          isPassed(finalScoreValue, passingScore)
        : null,
      showResults,
    });
  } catch (error) {
    console.error("[GET_USER_RESULT_ERROR]", error);
    return NextResponse.json({ message: "Erreur serveur" }, { status: 500 });
  }
}
