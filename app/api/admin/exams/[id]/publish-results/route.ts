import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { getAdminUser } from "@/lib/auth";
import { handleApiError, ApiErrorImpl } from "@/lib/error-handler";
import { emailService } from "@/lib/email";
import { isEmailConfigured } from "@/lib/email-health";
import { createNotification } from "@/lib/notifications";
import { createAuditLog } from "@/lib/audit";
import { isPassed, round2 } from "@/lib/exams/scoring";
import { issueExamAttestation } from "@/lib/attestations/issue";
import {
  classifyIssueResult,
  recordIssueState,
} from "@/lib/attestations/issue-state";

/**
 * POST /api/admin/exams/[id]/publish-results
 *
 * Publie la délibération d'un examen : TOUTES les copies corrigées
 * (`GRADED`/`COMPLETED`) sans `resultsPublishedAt` sont publiées d'un coup,
 * avec la même traçabilité que la publication unitaire
 * (`POST /api/admin/submissions/[id]/publish-notes`) : audit `PUBLISH_RESULTS`,
 * notification `EXAM_RESULT_PUBLISHED`, email de notes et rattrapage
 * d'attestation (vérifiés + admis uniquement).
 *
 * Idempotent : un second appel ne republie rien (`resultsPublishedAt: null`
 * dans le `where` + `published: 0`).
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

    const { id: examId } = await params;
    const exam = await prisma.exam.findUnique({
      where: { id: examId },
      select: { id: true, title: true, name: true, type: true, passingScore: true },
    });
    if (!exam) {
      throw new ApiErrorImpl("NOT_FOUND", "Examen non trouvé");
    }

    const sessions = await prisma.examSession.findMany({
      where: {
        examId,
        status: { in: ["GRADED", "COMPLETED"] },
        resultsPublishedAt: null,
      },
      select: {
        id: true,
        userId: true,
        status: true,
        finalScore: true,
        candidate: { select: { id: true, name: true, email: true } },
      },
    });

    if (sessions.length === 0) {
      return NextResponse.json({ published: 0, ids: [], message: "Aucune copie corrigée en attente de publication." });
    }

    const examTitle = exam.title || exam.name || "votre examen";
    const isMock = exam.type === "MOCK";
    const publishedAt = new Date();
    const published: string[] = [];

    for (const session of sessions) {
      // Condition dans le WHERE : deux publications concurrentes ne publient
      // qu'une fois et ne notifient qu'une fois.
      const updated = await prisma.examSession.updateMany({
        where: {
          id: session.id,
          resultsPublishedAt: null,
          status: { in: ["GRADED", "COMPLETED"] },
        },
        data: { resultsPublishedAt: publishedAt },
      });
      if (updated.count === 0) continue;

      const finalScore = round2(session.finalScore);
      const passed = isPassed(finalScore, exam.passingScore);
      const link = isMock ? "/results" : passed ? "/attestations" : "/results";

      try {
        await createAuditLog({
          userId: adminUser.id,
          action: "PUBLISH_RESULTS",
          resource: "ExamSession",
          resourceId: session.id,
          oldValue: { resultsPublishedAt: null, status: session.status },
          newValue: { resultsPublishedAt: publishedAt.toISOString(), status: session.status, batch: examId },
        });
      } catch (error) {
        console.error("[PUBLISH_BATCH_AUDIT_ERROR]", session.id, error);
      }

      // Rattrapage d'attestation (même règle que la publication unitaire).
      let attestationGenerated = false;
      if (exam.type === "OFFICIAL" && passed && !isMock) {
        try {
          const owner = await prisma.user.findUnique({
            where: { id: session.userId },
            select: { identityStatus: true },
          });
          if (owner?.identityStatus === "VERIFIED") {
            const result = await issueExamAttestation(session.id);
            attestationGenerated = result?.created ?? false;
            await recordIssueState({
              sessionId: session.id,
              candidateUserId: session.userId,
              origin: "ADMIN",
              classification: classifyIssueResult(result),
              actorId: adminUser.id,
            });
          } else {
            await recordIssueState({
              sessionId: session.id,
              candidateUserId: session.userId,
              origin: "ADMIN",
              classification: classifyIssueResult({
                created: false,
                reason: "IDENTITY_NOT_VERIFIED",
              }),
              actorId: adminUser.id,
            });
          }
        } catch (error) {
          console.error("[PUBLISH_BATCH_ISSUE_ERROR]", session.id, error);
        }
      }

      try {
        await createNotification({
          userId: session.userId,
          type: "EXAM_RESULT_PUBLISHED",
          title: isMock ? "Notes de l'entraînement publiées 🎯" : "Notes publiées",
          message: `Votre corrigé "${examTitle}" est disponible. Score : ${finalScore.toFixed(2)}%.`,
          link,
        });
        if (isEmailConfigured() && session.candidate?.email) {
          await emailService.sendExamResults(
            session.candidate.email,
            session.candidate.name || "",
            examTitle,
            finalScore,
            passed,
            exam.type,
            attestationGenerated,
          );
        }
      } catch (error) {
        console.error("[PUBLISH_BATCH_NOTIFICATION_ERROR]", session.id, error);
      }

      published.push(session.id);
    }

    return NextResponse.json({
      published: published.length,
      ids: published,
      message: `${published.length} copie(s) publiée(s).`,
    });
  } catch (error: unknown) {
    return handleApiError(error, {
      route: "/api/admin/exams/[id]/publish-results",
    });
  }
}
