import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { getAdminUser } from "@/lib/auth";
import { handleApiError, ApiErrorImpl } from "@/lib/error-handler";
import { emailService } from "@/lib/email";
import { createNotification } from "@/lib/notifications";
import { createAuditLog } from "@/lib/audit";
import { isCorrected, isPassed, round2 } from "@/lib/exams/scoring";

/**
 * POST /api/admin/submissions/[id]/publish-notes
 *
 * Publie les notes ET le corrigé détaillé d'UNE seule copie. Le réglage global
 * `Exam.showResults` n'est pas modifié : les autres candidats restent masqués.
 * La publication est conditionnée à une correction terminée, tracée dans le
 * journal d'audit, et notifie le candidat avec son score.
 */
export async function POST(
  request: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  try {
    const adminUser = await getAdminUser(request);
    if (!adminUser) {
      return NextResponse.json({ error: "Non autorisé - Admin requis" }, { status: 401 });
    }

    const { id } = await params;
    const submission = await prisma.examSession.findUnique({
      where: { id },
      include: {
        exam: { select: { title: true, name: true, type: true, passingScore: true } },
        candidate: { select: { id: true, name: true, email: true } },
      },
    });

    if (!submission) {
      throw new ApiErrorImpl("NOT_FOUND", "Soumission non trouvée");
    }
    if (!isCorrected(submission.status)) {
      throw new ApiErrorImpl(
        "CONFLICT",
        "Publication refusée : la copie n'est pas encore corrigée",
      );
    }
    if (submission.resultsPublishedAt) {
      throw new ApiErrorImpl(
        "CONFLICT",
        "Les notes de cette copie sont déjà publiées",
        { code: "ALREADY_PUBLISHED" },
      );
    }

    const publishedAt = new Date();
    // Condition dans le WHERE : deux clics concurrents ne peuvent publier
    // qu'une fois et ne déclencher qu'une seule notification.
    const updated = await prisma.examSession.updateMany({
      where: {
        id,
        resultsPublishedAt: null,
        status: { in: ["GRADED", "COMPLETED"] },
      },
      data: { resultsPublishedAt: publishedAt },
    });
    if (updated.count === 0) {
      throw new ApiErrorImpl(
        "CONFLICT",
        "Publication refusée : la copie a été modifiée simultanément",
      );
    }

    await createAuditLog({
      userId: adminUser.id,
      action: "PUBLISH_RESULTS",
      resource: "ExamSession",
      resourceId: id,
      oldValue: { resultsPublishedAt: null, status: submission.status },
      newValue: { resultsPublishedAt: publishedAt.toISOString(), status: submission.status },
    });

    const examTitle = submission.exam.title || submission.exam.name;
    const finalScore = round2(submission.finalScore);
    const passed = isPassed(finalScore, submission.exam.passingScore);
    const isMock = submission.exam.type === "MOCK";
    const link = isMock ? "/results" : passed ? "/attestations" : "/results";

    await createNotification({
      userId: submission.userId,
      type: "EXAM_RESULT_PUBLISHED",
      title: isMock
        ? "Notes de l'entraînement publiées 🎯"
        : "Notes publiées",
      message: `Votre corrigé "${examTitle}" est disponible. Score : ${finalScore.toFixed(2)}%.`,
      link,
    });

    if (submission.candidate?.email) {
      emailService
        .sendExamResults(
          submission.candidate.email,
          submission.candidate.name || "",
          examTitle,
          finalScore,
          passed,
          submission.exam.type,
          false,
        )
        .catch((error: unknown) =>
          console.error("[PUBLISH_NOTIFICATION_ERROR]", error),
        );
    }

    return NextResponse.json({
      success: true,
      message: "Notes et corrigé publiés pour cette copie",
      resultsPublishedAt: publishedAt.toISOString(),
    });
  } catch (error: unknown) {
    return handleApiError(error, {
      route: "/api/admin/submissions/[id]/publish-notes",
    });
  }
}
