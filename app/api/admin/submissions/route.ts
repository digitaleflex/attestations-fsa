import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { getAdminUser } from "@/lib/auth";
import { isCorrected, isPassed, readPartScores, resolveExamMax } from "@/lib/exams/scoring";

// GET /api/admin/submissions - Récupérer toutes les soumissions
export async function GET(request: Request) {
  try {
    const adminUser = await getAdminUser(request);
    if (!adminUser) {
      return NextResponse.json(
        { error: "Non autorisé - Admin requis" },
        { status: 401 },
      );
    }

    const rawSubmissions = await prisma.examSession.findMany({
      include: {
        candidate: {
          select: {
            id: true,
            name: true,
            email: true,
          },
        },
        exam: {
          select: {
            id: true,
            name: true,
            description: true,
            type: true,
            totalPoints: true,
            part1Points: true,
            part2Points: true,
            part3Points: true,
            part1Enabled: true,
            part2Enabled: true,
            part3Enabled: true,
            passingScore: true,
            showResults: true,
            parts: {
              select: { id: true, order: true, title: true, type: true, points: true },
              orderBy: { order: "asc" as const },
            },
          },
        },
      },
      orderBy: { startedAt: "desc" },
    });

    // Champs calculés par soumission (format tableau conservé).
    const submissions = rawSubmissions.map((sub) => {
      const maxScore = resolveExamMax(sub.exam);
      // #125 — une copie auto-corrigée (COMPLETED) est aussi « corrigée » :
      // isCorrected = COMPLETED || GRADED (même règle que les routes user).
      const passed =
        isCorrected(sub.status) &&
        isPassed(sub.finalScore, sub.exam.passingScore);

      return {
        ...sub,
        // Notes détaillées par partie réelle (A–D) pour la correction admin.
        partScores: (sub.exam.parts ?? []).map((part) => ({
          order: part.order,
          title: part.title,
          type: part.type,
          points: part.points,
          score: readPartScores(sub.answers)?.[String(part.order)] ?? null,
        })),
        maxScore,
        passed,
        completed: isCorrected(sub.status),
        pendingReview: sub.status === "PENDING_REVIEW",
      };
    });

    // Statistiques
    const stats = {
      total: submissions.length,
      pendingReview: submissions.filter((s) => s.status === "PENDING_REVIEW")
        .length,
      inProgress: submissions.filter((s) => s.status === "IN_PROGRESS").length,
      completed: submissions.filter((s) => isCorrected(s.status)).length,
      passed: submissions.filter((s) => s.passed).length,
    };

    return NextResponse.json({
      submissions,
      stats,
    });
  } catch (error: unknown) {
    console.error("Erreur soumissions admin:", error);
    return NextResponse.json(
      {
        error: "Erreur lors de la récupération des soumissions",
      },
      { status: 500 },
    );
  }
}
