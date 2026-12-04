import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { getAdminUser } from "@/lib/auth";
import { createAuditLog } from "@/lib/audit";
import { createNotification } from "@/lib/notifications";
import { IdentityReviewSchema } from "@/lib/identity";
import { issueExamAttestation } from "@/lib/attestations/issue";
import {
  classifyIssueResult,
  recordIssueState,
} from "@/lib/attestations/issue-state";

// PATCH /api/admin/users/[id]/identity — Vérifier / Rejeter une identité
export async function PATCH(
  request: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const admin = await getAdminUser(request);
    if (!admin) return NextResponse.json({ error: "Non autorisé" }, { status: 401 });
    const { id } = await params;
    const body = await request.json();
    const parse = IdentityReviewSchema.safeParse(body);
    if (!parse.success) {
      return NextResponse.json({ error: "Données invalides", details: parse.error.issues }, { status: 400 });
    }
    const target = await prisma.user.findUnique({ where: { id }, select: { id: true, name: true } });
    if (!target) return NextResponse.json({ error: "Utilisateur non trouvé" }, { status: 404 });

    if (parse.data.action === "VERIFY") {
      await prisma.user.update({
        where: { id },
        data: { identityStatus: "VERIFIED", identityVerifiedAt: new Date(), identityRejectReason: null },
      });
      await createAuditLog({
        userId: admin.id,
        action: "IDENTITY_VERIFY",
        resource: "User",
        resourceId: id,
        ipAddress: request.headers.get("x-forwarded-for")?.split(",")[0]?.trim() ?? null,
      });
      await createNotification({
        userId: id,
        type: "GENERAL",
        title: "Identité vérifiée",
        message: "Votre identité est vérifiée. Vos attestations et relevés se déverrouillent après publication des notes.",
        link: "/results",
      });
      // Rattrapage 2.6 : sessions GRADED OFFICIAL sans attestation. Le schéma
      // porte `Attestation.sessionId` (unique) mais AUCUNE relation Prisma côté
      // `ExamSession` : on exclut donc explicitement les sessionId déjà
      // rattachés, y compris les lignes soft-deletées/récupérées/révoquées que
      // `issue.ts` refuse de réanimer.
      const report = { issued: 0, skipped: 0, failed: 0, batches: 0 };
      const BATCH_SIZE = 20;
      const MAX_BATCHES = 5; // garde-fou : 100 sessions au plus par vérification
      try {
        const linked = await prisma.attestation.findMany({
          where: { sessionId: { not: null } },
          select: { sessionId: true },
        });
        const excludedIds = linked
          .map((attestation) => attestation.sessionId)
          .filter((sessionId): sessionId is string => sessionId !== null);

        let cursor: string | undefined;
        do {
          const batch = await prisma.examSession.findMany({
            where: {
              userId: id,
              status: "GRADED",
              exam: { type: "OFFICIAL" },
              id: { notIn: excludedIds },
            },
            // Ordre stable + clé de curseur : un lot ne doit jamais être rejoué.
            orderBy: [{ submittedAt: "asc" }, { id: "asc" }],
            take: BATCH_SIZE,
            ...(cursor ? { cursor: { id: cursor }, skip: 1 } : {}),
          });
          report.batches++;
          for (const session of batch) {
            try {
              const done = await issueExamAttestation(session.id);
              // #476 — le rattrapage post-vérification REMPLACE l'état
              // « identité à vérifier » par l'état réel, sans message brut.
              await recordIssueState({
                sessionId: session.id,
                candidateUserId: id,
                origin: "ADMIN",
                classification: classifyIssueResult(done),
                actorId: admin.id,
              });
              if (done.created || done.updated) {
                report.issued++;
              } else if (
                done.skipped ||
                done.revoked ||
                done.error?.startsWith("IDENTITY_NOT_VERIFIED")
              ) {
                // Refus intentionnel : identité, récupérée/révoquée ou non
                // réussie — jamais réactivé par le rattrapage.
                report.skipped++;
              } else if (done.error) {
                report.failed++;
                console.error(
                  "[ADMIN_IDENTITY_CATCHUP_ISSUE]",
                  session.id,
                  done.error,
                );
              } else {
                report.skipped++; // no-op (`unchanged`)
              }
            } catch (issueError) {
              report.failed++;
              console.error("[ADMIN_IDENTITY_CATCHUP_ISSUE]", session.id, issueError);
            }
          }
          // Le curseur avance tant que le lot est plein, dans la limite du
          // plafond de sécurité ; au-delà, un nouveau passage reprendra là.
          cursor =
            batch.length === BATCH_SIZE && report.batches < MAX_BATCHES
              ? batch[batch.length - 1].id
              : undefined;
        } while (cursor);
      } catch (error) {
        // Un échec global ne doit pas annuler la vérification déjà persistée
        // ni taire le rapport partiel.
        console.error("[ADMIN_IDENTITY_CATCHUP_ERROR]", error);
      }
      return NextResponse.json({
        message: "Identité vérifiée",
        attestationsIssued: report.issued,
        attestationsSkipped: report.skipped,
        attestationsFailed: report.failed,
        batches: report.batches,
      });
    }

    if (!parse.data.reason) {
      return NextResponse.json({ error: "Motif de rejet requis" }, { status: 400 });
    }
    await prisma.user.update({
      where: { id },
      data: {
        identityStatus: "REJECTED",
        identityVerifiedAt: null,
        identityRejectReason: parse.data.reason,
      },
    });
    await createAuditLog({
      userId: admin.id,
      action: "IDENTITY_REJECT",
      resource: "User",
      resourceId: id,
      newValue: { reason: parse.data.reason },
      ipAddress: request.headers.get("x-forwarded-for")?.split(",")[0]?.trim() ?? null,
    });
    await createNotification({
      userId: id,
      type: "GENERAL",
      title: "Pièce d'identité refusée",
      message: `Votre pièce a été refusée : ${parse.data.reason}. Merci de déposer une pièce lisible.`,
      link: "/profile",
    });
    return NextResponse.json({ message: "Identité rejetée" });
  } catch (e) {
    console.error("[ADMIN_IDENTITY_REVIEW_ERROR]", e);
    return NextResponse.json({ error: "Erreur serveur" }, { status: 500 });
  }
}
