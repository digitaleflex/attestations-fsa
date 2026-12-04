import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { getCurrentUser } from "@/lib/auth";
import { z } from "zod";
import {
  CANDIDATE_PAGE_SIZE,
  getCustomBaremes,
  getStoredPartScores,
  getUserResultsStats,
} from "@/lib/exams/dashboard-queries";
import { privateNoStoreHeaders } from "@/lib/http-cache";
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
      return NextResponse.json({ error: "Non autorisé" }, { status: 401, headers: privateNoStoreHeaders() });
    }

    const userId = userAuth.id;

    // Page bornée côté serveur (#489) : 25 copies par défaut, 100 au
    // maximum, curseur stable sur l'identifiant.
    const searchParams = new URL(request.url).searchParams;
    const parsed = z
      .object({
        limit: z.coerce.number().min(1).max(100).optional(),
        cursor: z.string().min(1).max(64).optional(),
      })
      .safeParse({
        limit: searchParams.get("limit") || undefined,
        cursor: searchParams.get("cursor") || undefined,
      });
    if (!parsed.success) {
      return NextResponse.json(
        { error: "Paramètres invalides" },
        { status: 400, headers: privateNoStoreHeaders() },
      );
    }
    const take = parsed.data.limit ?? CANDIDATE_PAGE_SIZE;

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
      // Ordre déterministe exigé par la pagination par curseur.
      orderBy: [{ submittedAt: "desc" }, { id: "desc" }],
      ...(parsed.data.cursor
        ? { cursor: { id: parsed.data.cursor }, skip: 1 }
        : {}),
      take,
    });

    // Barèmes et scores par partie (seuls chemins JSONB utiles, #489) et
    // compteurs globaux exacts : lectures parallèles sur les IDs affichés.
    const sessionIds = submissions.map((sub) => sub.id);
    const [customBaremes, storedPartScoresRaw, resultsStats] =
      await Promise.all([
        getCustomBaremes(prisma, sessionIds),
        getStoredPartScores(prisma, sessionIds),
        getUserResultsStats(prisma, userId),
      ]);

    const scored = submissions.map((sub) => {
      // Barème et scores lus en chemins JSONB ciblés, jamais en entier.
      const customBareme =
        (customBaremes.get(sub.id) as CustomBareme | undefined) ?? null;
      const storedPartScores = readPartScores(
        storedPartScoresRaw.has(sub.id)
          ? { _partScores: storedPartScoresRaw.get(sub.id) }
          : null,
      );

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

    return NextResponse.json(
      {
        results,
        // Compteurs globaux calculés en base : exacts même paginée (#489).
        stats: resultsStats,
        nextCursor:
          submissions.length === take
            ? submissions[submissions.length - 1].id
            : null,
      },
      { headers: privateNoStoreHeaders() },
    );
  } catch (error: unknown) {
    console.error("Erreur résultats user:", error);
    return NextResponse.json(
      { error: "Erreur lors de la récupération des résultats" },
      { status: 500, headers: privateNoStoreHeaders() },
    );
  }
}
