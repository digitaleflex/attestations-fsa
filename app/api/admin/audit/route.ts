import { NextResponse } from "next/server";
import { getAdminUser } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { createAuditLog } from "@/lib/audit";

/**
 * GET /api/admin/audit — lecture du journal d'audit (administration).
 *
 * Filtres : `action` (exact), `search` (resourceId, nom ou e-mail de
 * l'acteur), `from` / `to` (ISO). Pagination : `page` (1-based), `pageSize`
 * (défaut 20, max 100). Tri antichronologique. Lecture seule.
 */

/**
 * POST /api/admin/audit
 * Permet de logger des actions critiques depuis le client (ex: Téléchargement de PDF)
 */export async function POST(request: Request) {
  try {
    const adminUser = await getAdminUser(request);

    // Seul un admin peut logger des actions via cet endpoint (sécurité)
    if (!adminUser) {
      return NextResponse.json({ error: "Non autorisé" }, { status: 401 });
    }

    const body = await request.json();
    const { action, resource, resourceId, userId, details } = body;

    if (!action || !resource || !resourceId) {
      return NextResponse.json({ error: "Données manquantes" }, { status: 400 });
    }

    await createAuditLog({
      userId: userId || "", // L'ID du candidat concerné
      action,
      resource,
      resourceId,
      newValue: {
        ...details,
        adminId: adminUser?.id,
        adminName: adminUser?.name
      },
      ipAddress: request.headers.get("x-forwarded-for") || "unknown"
    });

    return NextResponse.json({ success: true });
  } catch (error) {
    console.error("[AUDIT_CLIENT_LOG_ERROR]", error);
    return NextResponse.json({ error: "Erreur serveur" }, { status: 500 });
  }
}

export async function GET(request: Request) {
  try {
    const adminUser = await getAdminUser(request);
    if (!adminUser) {
      return NextResponse.json({ error: "Non autorisé" }, { status: 401 });
    }

    const url = new URL(request.url);
    const page = Math.max(1, Number.parseInt(url.searchParams.get("page") ?? "1", 10) || 1);
    const pageSize = Math.min(
      100,
      Math.max(1, Number.parseInt(url.searchParams.get("pageSize") ?? "20", 10) || 20),
    );
    const action = url.searchParams.get("action")?.trim() || null;
    const search = url.searchParams.get("search")?.trim() || null;
    const from = url.searchParams.get("from")?.trim() || null;
    const to = url.searchParams.get("to")?.trim() || null;
    const fromDate = from ? new Date(from) : null;
    const toDate = to ? new Date(to) : null;

    const where: Record<string, unknown> = {};
    if (action) where.action = action;
    const stamp: Record<string, unknown> = {};
    if (fromDate && !Number.isNaN(fromDate.getTime())) stamp.gte = fromDate;
    if (toDate && !Number.isNaN(toDate.getTime())) stamp.lte = toDate;
    if (Object.keys(stamp).length > 0) where.timestamp = stamp;
    if (search) {
      where.OR = [
        { resourceId: { contains: search, mode: "insensitive" } },
        { user: { name: { contains: search, mode: "insensitive" } } },
        { user: { email: { contains: search, mode: "insensitive" } } },
      ];
    }

    const [total, logs] = await Promise.all([
      prisma.auditLog.count({ where }),
      prisma.auditLog.findMany({
        where,
        orderBy: { timestamp: "desc" },
        skip: (page - 1) * pageSize,
        take: pageSize,
        select: {
          id: true,
          timestamp: true,
          action: true,
          resource: true,
          resourceId: true,
          oldValue: true,
          newValue: true,
          ipAddress: true,
          user: { select: { id: true, name: true, email: true } },
        },
      }),
    ]);

    return NextResponse.json(
      { logs, total, page, pageSize },
      { headers: { "Cache-Control": "private, no-store" } },
    );
  } catch {
    return NextResponse.json({ error: "Erreur serveur" }, { status: 500 });
  }
}
