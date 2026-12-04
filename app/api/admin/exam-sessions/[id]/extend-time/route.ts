// app/api/admin/exam-sessions/[id]/extend-time/route.ts
// #T-EXT — prolongation du temps d'une session d'examen par un administrateur.
import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { getAdminUser } from "@/lib/auth";
import { createAuditLog } from "@/lib/audit";
import { createNotification } from "@/lib/notifications";
import {
  canExtendSession,
  computeExtendedDeadline,
  ExtendSessionBodySchema,
} from "@/lib/exams/extend-session";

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
    const raw = await request.json().catch(() => null);
    const parsed = ExtendSessionBodySchema.safeParse(raw);
    if (!parsed.success) {
      return NextResponse.json(
        { error: "Données invalides", details: parsed.error.flatten() },
        { status: 400 },
      );
    }
    const { additionalMinutes, reason } = parsed.data;

    const session = await prisma.examSession.findUnique({
      where: { id },
      include: { candidate: { select: { id: true, name: true } } },
    });
    if (!session) {
      return NextResponse.json({ error: "Session introuvable" }, { status: 404 });
    }
    if (!canExtendSession(session)) {
      return NextResponse.json(
        { error: "Prolongation refusée : session soumise, archivée ou dans un statut terminal" },
        { status: 409 },
      );
    }

    const now = new Date();
    const expiresAt = computeExtendedDeadline({
      expiresAt: session.expiresAt,
      now,
      additionalMinutes,
    });
    // Une session expirée est rouverte : elle redevient reprenable par le
    // candidat, avec le temps restant lu depuis `expiresAt` par /start.
    const status = session.status === "EXPIRED" ? "IN_PROGRESS" : session.status;

    const result = await prisma.examSession.updateMany({
      where: {
        id,
        status: session.status,
        submittedAt: null,
        archivedAt: null,
      },
      data: { expiresAt, status },
    });
    if (result.count !== 1) {
      return NextResponse.json(
        { error: "Session modifiée simultanément : prolongation abandonnée" },
        { status: 409 },
      );
    }

    await createAuditLog({
      userId: adminUser.id,
      action: "EXAM_SESSION_TIME_EXTENDED",
      resource: "EXAM_SESSION",
      resourceId: id,
      oldValue: { status: session.status, expiresAt: session.expiresAt, submittedAt: session.submittedAt },
      newValue: {
        status,
        expiresAt: expiresAt.toISOString(),
        additionalMinutes,
        reason,
        reopened: session.status === "EXPIRED",
        adminId: adminUser.id,
      },
      ipAddress: request.headers.get("x-forwarded-for"),
    });

    await createNotification({
      userId: session.userId,
      type: "GENERAL",
      title: "Temps supplémentaire accordé ⏱️",
      message: `${additionalMinutes} minute${additionalMinutes > 1 ? "s" : ""} supplémentaire${additionalMinutes > 1 ? "s" : ""} accordée${additionalMinutes > 1 ? "s" : ""} pour votre examen. Motif : ${reason}`,
      link: "/exams",
      metadata: { sessionId: id, expiresAt: expiresAt.toISOString(), additionalMinutes },
    });

    return NextResponse.json({
      message: "Temps supplémentaire accordé",
      sessionId: id,
      status,
      expiresAt: expiresAt.toISOString(),
      additionalMinutes,
      reopened: session.status === "EXPIRED",
    });
  } catch (error: unknown) {
    console.error("[EXAM_SESSION_EXTEND_ERROR]", error instanceof Error ? error.message : String(error));
    return NextResponse.json({ error: "Erreur interne" }, { status: 500 });
  }
}
