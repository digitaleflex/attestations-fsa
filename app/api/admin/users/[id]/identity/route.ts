import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { getAdminUser } from "@/lib/auth";
import { createAuditLog } from "@/lib/audit";
import { createNotification } from "@/lib/notifications";
import { IdentityReviewSchema } from "@/lib/identity";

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
        message: "Votre identité a été vérifiée. Vous pouvez passer vos épreuves officielles.",
        link: "/profile",
      });
      return NextResponse.json({ message: "Identité vérifiée" });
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
