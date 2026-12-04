import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { getCurrentUser } from "@/lib/auth";
import {
  round2,
  isCorrected,
  resolveExamMax,
  computeFinalScore,
  isPassed,
  readPartScores,
} from "@/lib/exams/scoring";
import { isGradesVisible } from "@/lib/exams/grades-visibility";

interface CustomBareme {
  totalMax?: number;
  maxPart1?: number;
  maxPart2?: number;
  maxPart3?: number;
}

interface ExamResult {
  id: string;
  examId: string;
  examName: string;
  examDescription?: string | null;
  status: string;
  passingScore: number;
  scorePart1: number | null;
  scorePart2: number | null;
  scorePart3: number | null;
  /** Notes détaillées par partie réelle ; vide si showResults=false. */
  partScores: Array<{
    order: number;
    title: string;
    type: string;
    points: number;
    score: number | null;
  }>;
  totalScore: number | null;
  maxScore: number;
  scorePercent: number | null;
  maxPart1: number;
  maxPart2: number;
  maxPart3: number;
  passed: boolean | null;
  internshipScore: number | null;
  completedAt: Date | string | null;
  submittedAt: Date | string | null;
  showResults: boolean;
  /** Publication globale (examen) OU publication de cette copie. */
  gradesVisible: boolean;
}

export async function GET(request: Request) {
  try {
    const userAuth = await getCurrentUser(request);
    if (!userAuth) {
      return NextResponse.json({ error: "Non autorisé" }, { status: 401 });
    }

    const userId = userAuth.id;

    const submissions = await prisma.examSession.findMany({
      where: {
        userId,
      },
      select: {
        id: true,
        examId: true,
        totalScore: true,
        scorePart1: true,
        scorePart2: true,
        scorePart3: true,
        internshipScore: true,
        finalScore: true,
        status: true,
        resultsPublishedAt: true,
        gradedAt: true,
        submittedAt: true,
        answers: true,
        exam: {
          select: {
            id: true,
            name: true,
            description: true,
            type: true,
            passingScore: true,
            totalPoints: true,
            part1Points: true,
            part2Points: true,
            part3Points: true,
            part1Enabled: true,
            part2Enabled: true,
            part3Enabled: true,
            internshipEnabled: true,
            showResults: true,
            parts: {
              select: { id: true, order: true, title: true, type: true, points: true },
              orderBy: { order: "asc" as const },
            },
          },
        },
      },
      orderBy: { submittedAt: "desc" },
    });

    const scored = submissions.map((sub) => {
      // Barème personnalisé éventuel stocké au niveau de la session
      const answers = sub.answers as { _customBareme?: CustomBareme } | null;
      const customBareme = answers?._customBareme ?? null;
      const storedPartScores = readPartScores(sub.answers);

      const maxPart1 = customBareme?.maxPart1 ?? sub.exam?.part1Points ?? 20;
      const maxPart2 = customBareme?.maxPart2 ?? sub.exam?.part2Points ?? 40;
      const maxPart3 = customBareme?.maxPart3 ?? sub.exam?.part3Points ?? 40;
      const maxScore = customBareme?.totalMax ?? resolveExamMax(sub.exam ?? {});

      const isDone = isCorrected(sub.status);
      const hasFinalScore =
        typeof sub.finalScore === "number" &&
        Number.isFinite(sub.finalScore) &&
        sub.finalScore > 0;

      // finalScore = pourcentage 0..100 ; fallback calculé sur les points bruts.
      const finalScore = isDone
        ? hasFinalScore
          ? round2(sub.finalScore)
          : computeFinalScore(sub.totalScore, maxScore)
        : null;

      const showResults = sub.exam?.showResults !== false;
      const gradesVisible = isGradesVisible(
        sub.status,
        sub.exam?.showResults,
        sub.resultsPublishedAt,
      );

      return {
        sub,
        customBareme,
        maxPart1,
        maxPart2,
        maxPart3,
        maxScore,
        isDone,
        finalScore,
        showResults,
        gradesVisible,
        storedPartScores,
      };
    });

    const results: ExamResult[] = scored.map((entry) => {
      const { sub, isDone, finalScore, gradesVisible, showResults, storedPartScores } = entry;
      const passingScore = sub.exam?.passingScore ?? 65;

      return {
        id: sub.id,
        examId: sub.examId,
        examName: sub.exam?.name || "Examen",
        examDescription: sub.exam?.description,
        status: sub.status,
        type: sub.exam?.type || "OFFICIAL",
        passingScore,
        scorePart1: gradesVisible ? sub.scorePart1 : null,
        scorePart2: gradesVisible ? sub.scorePart2 : null,
        scorePart3: gradesVisible ? sub.scorePart3 : null,
        partScores: gradesVisible
          ? (sub.exam?.parts ?? []).map((part) => ({
              order: part.order,
              title: part.title,
              type: part.type,
              points: part.points,
              score: storedPartScores?.[String(part.order)] ?? null,
            }))
          : [],
        internshipScore: gradesVisible && sub.exam?.internshipEnabled ? sub.internshipScore : null,
        finalScore: gradesVisible ? finalScore : null,
        totalScore: gradesVisible ? sub.totalScore : null,
        maxScore: entry.maxScore,
        scorePercent: gradesVisible ? finalScore : null,
        maxPart1: entry.maxPart1,
        maxPart2: entry.maxPart2,
        maxPart3: entry.maxPart3,
        passed: gradesVisible
          ? isDone && finalScore !== null && isPassed(finalScore, passingScore)
          : null,
        completedAt: sub.gradedAt || sub.submittedAt,
        submittedAt: sub.submittedAt,
        showResults,
        gradesVisible,
      };
    });

    const corrected = scored.filter((entry) => entry.isDone);
    // Les statistiques ne doivent pas révéler ce que les lignes masquent :
    // un examen `showResults=false` entre dans `correctedExams` (statut public)
    // mais pas dans les comptages/notes de réussite.
    const withGrades = corrected.filter((entry) => entry.gradesVisible);
    const stats = {
      totalExams: results.length,
      correctedExams: corrected.length,
      passedExams: withGrades.filter((entry) =>
        isPassed(entry.finalScore ?? 0, entry.sub.exam?.passingScore),
      ).length,
      failedExams: withGrades.filter(
        (entry) =>
          !isPassed(entry.finalScore ?? 0, entry.sub.exam?.passingScore),
      ).length,
      pendingReview: results.filter((r) => r.status === "PENDING_REVIEW").length,
      // `null` (et non 0) quand aucune note n'est publiée : 0 % serait un
      // score FABRIQUÉ, affiché comme moyenne réelle côté candidat.
      averageScore:
        withGrades.length > 0
          ? Math.round(
              withGrades.reduce(
                (sum, entry) => sum + (entry.finalScore ?? 0),
                0,
              ) / withGrades.length,
            )
          : null,
      bestScore:
        withGrades.length > 0
          ? Math.max(...withGrades.map((entry) => entry.finalScore ?? 0))
          : 0,
    };

    return NextResponse.json({ results, stats });
  } catch (error: unknown) {
    console.error("Erreur résultats user:", error);
    return NextResponse.json(
      { error: "Erreur lors de la récupération des résultats" },
      { status: 500 },
    );
  }
}
