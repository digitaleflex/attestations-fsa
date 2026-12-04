/**
 * #477 — GET /api/admin/sessions
 *
 * Vue de supervision des sessions actives. Réponse VOLONTAIREMENT limitée aux
 * catégories, à la progression (compteurs) et à l'horodatage de synchro :
 * aucune réponse, note, barème, bonne réponse ni observation n'est exposée ici.
 * Le contenu du brouillon n'est accessible que via /api/admin/sessions/[id],
 * sous réserve de la politique `canAdminViewLiveDrafts`.
 */
import { NextResponse } from "next/server";
import type { Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { getAdminUser } from "@/lib/auth";
import { createAuditLog } from "@/lib/audit";
import {
  buildPartProgress,
  canAdminViewLiveDrafts,
  classifyLiveSession,
  LIVE_SESSION_STATUSES,
  liveStatusToPrismaWhere,
  readDraftSync,
  type LiveSessionStatus,
} from "@/lib/admin/live-sessions";

export const dynamic = "force-dynamic";

const DEFAULT_PAGE_SIZE = 20;
const MAX_PAGE_SIZE = 50;
/** Ballon d'analyse pour les catégories DRAFT/IN_PROGRESS dépendantes de Redis. */
const REDIS_CATEGORY_SCAN_LIMIT = 500;

function positiveInt(raw: string | null, fallback: number, max: number): number {
  const parsed = Number.parseInt(raw ?? "", 10);
  if (!Number.isFinite(parsed) || parsed < 1) return fallback;
  return Math.min(parsed, max);
}

export async function GET(request: Request) {
  try {
    const admin = await getAdminUser(request);
    if (!admin) {
      return NextResponse.json(
        { error: "Non autorisé - Admin requis" },
        { status: 401 },
      );
    }

    const url = new URL(request.url);
    const page = positiveInt(url.searchParams.get("page"), 1, 100_000);
    const pageSize = positiveInt(
      url.searchParams.get("pageSize"),
      DEFAULT_PAGE_SIZE,
      MAX_PAGE_SIZE,
    );
    const rawStatus = url.searchParams.get("status");
    if (
      rawStatus &&
      !LIVE_SESSION_STATUSES.includes(rawStatus as LiveSessionStatus)
    ) {
      return NextResponse.json({ error: "Statut invalide" }, { status: 400 });
    }
    const statusFilter = rawStatus as LiveSessionStatus | null;

    const examId = url.searchParams.get("examId")?.trim() || null;
    const formationId = url.searchParams.get("formationId")?.trim() || null;
    const candidateId = url.searchParams.get("candidateId")?.trim() || null;
    // Recherche libre : jamais un userId arbitraire envoyé par le client.
    const candidate = url.searchParams.get("candidate")?.trim() || null;

    const where: Prisma.ExamSessionWhereInput = {
      ...(statusFilter
        ? (liveStatusToPrismaWhere(statusFilter) as Prisma.ExamSessionWhereInput)
        : {}),
      ...(examId ? { examId } : {}),
      ...(formationId ? { exam: { formationId } } : {}),
      ...(candidateId ? { userId: candidateId } : {}),
      ...(candidate
        ? {
            candidate: {
              OR: [
                { name: { contains: candidate, mode: "insensitive" as const } },
                { email: { contains: candidate, mode: "insensitive" as const } },
              ],
            },
          }
        : {}),
    };

    const now = new Date();
    // Les catégories DRAFT / IN_PROGRESS dépendent du brouillon Redis : on
    // analyse un ballon borné de sessions actives avant de paginer en mémoire.
    const needsDraftFilter =
      statusFilter === "DRAFT" || statusFilter === "IN_PROGRESS";
    const take = needsDraftFilter
      ? Math.min(REDIS_CATEGORY_SCAN_LIMIT, pageSize * page)
      : pageSize;
    const skip = needsDraftFilter ? 0 : (page - 1) * pageSize;

    const [total, rows] = await Promise.all([
      prisma.examSession.count({ where }),
      prisma.examSession.findMany({
        where,
        orderBy: { startedAt: "desc" },
        take,
        skip,
        select: {
          id: true,
          examId: true,
          userId: true,
          status: true,
          startedAt: true,
          submittedAt: true,
          expiresAt: true,
          candidate: { select: { id: true, name: true, email: true } },
          exam: {
            select: {
              id: true,
              name: true,
              formationId: true,
              formation: { select: { id: true, name: true } },
              parts: {
                select: {
                  id: true,
                  order: true,
                  questions: { select: { id: true } },
                },
                orderBy: { order: "asc" },
              },
            },
          },
        },
      }),
    ]);

    const canReadDraft = canAdminViewLiveDrafts(admin);
    const sessions = await Promise.all(
      rows.map(async (row) => {
        const sync = await readDraftSync(row.examId, row.userId, row, now);
        const category = classifyLiveSession(row, sync, now);
        return {
          id: row.id,
          // `status` est la catégorie CANONIQUE, pas le statut brut de la ligne.
          status: category,
          startedAt: row.startedAt,
          submittedAt: row.submittedAt,
          expiresAt: row.expiresAt,
          candidate: row.candidate,
          exam: {
            id: row.exam.id,
            name: row.exam.name,
            formationId: row.exam.formationId,
            formationName: row.exam.formation?.name ?? null,
          },
          // Métadonnées de synchro uniquement : aucune réponse n'est sérialisée.
          draft: {
            synced: sync.synced,
            lastSync: sync.lastSync,
            currentPart: sync.currentPart,
            answeredCount: sync.answeredCount,
            stale: sync.stale,
            reason: sync.reason,
            warning: sync.warning,
            progress: buildPartProgress(row.exam.parts ?? [], sync.answeredKeys),
          },
          canReadDraft: canReadDraft && category === "DRAFT",
        };
      }),
    );

    const filtered = needsDraftFilter
      ? sessions.filter((session) => session.status === statusFilter)
      : sessions;
    const pageRows = needsDraftFilter
      ? filtered.slice((page - 1) * pageSize, page * pageSize)
      : filtered;
    const stats = {
      DRAFT: filtered.filter((s) => s.status === "DRAFT").length,
      IN_PROGRESS: filtered.filter((s) => s.status === "IN_PROGRESS").length,
      PENDING_REVIEW: filtered.filter((s) => s.status === "PENDING_REVIEW")
        .length,
      GRADED: filtered.filter((s) => s.status === "GRADED").length,
      EXPIRED: filtered.filter((s) => s.status === "EXPIRED").length,
      ABANDONED: filtered.filter((s) => s.status === "ABANDONED").length,
    };

    await createAuditLog({
      userId: admin.id,
      action: "ADMIN_LIVE_SESSIONS_VIEWED",
      resource: "EXAM_SESSION",
      resourceId: "LIST",
      newValue: {
        page,
        pageSize,
        // Filtres uniquement : jamais de réponse ni de donnée de correction.
        filters: { examId, formationId, candidateId, status: statusFilter },
        resultCount: pageRows.length,
      },
      ipAddress: request.headers.get("x-forwarded-for"),
    });

    return NextResponse.json(
      {
        sessions: pageRows,
        stats,
        pagination: {
          page,
          pageSize,
          // Approximation documentée pour DRAFT/IN_PROGRESS (catégories Redis).
          total: needsDraftFilter ? filtered.length : total,
          totalPages: Math.max(
            1,
            Math.ceil((needsDraftFilter ? filtered.length : total) / pageSize),
          ),
        },
      },
      { headers: { "Cache-Control": "no-store" } },
    );
  } catch (error: unknown) {
    console.error("[ADMIN LIVE SESSIONS ERROR]", error);
    return NextResponse.json(
      { error: "Erreur lors de la récupération des sessions" },
      { status: 500 },
    );
  }
}
