/**
 * #477 — GET /api/admin/sessions/[id]
 *
 * Détail de supervision. Le `userId` est TOUJOURS résolu depuis la ligne
 * `ExamSession`; aucun paramètre client ne peut désigner un autre candidat.
 * Le contenu du brouillon n'est renvoyé que pour une session encore ouverte,
 * sous réserve de `canAdminViewLiveDrafts`, et sans aucune donnée de correction.
 */
import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { getAdminUser } from "@/lib/auth";
import { createAuditLog } from "@/lib/audit";
import {
  buildPartProgress,
  canAdminViewLiveDrafts,
  classifyLiveSession,
  readAdminDraftView,
  readDraftSync,
  UNSYNCED_WARNING,
  type DraftSyncInfo,
  type DraftSyncReason,
} from "@/lib/admin/live-sessions";

export const dynamic = "force-dynamic";

export async function GET(
  request: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  try {
    const admin = await getAdminUser(request);
    if (!admin) {
      return NextResponse.json(
        { error: "Non autorisé - Admin requis" },
        { status: 401 },
      );
    }
    const canReadDraft = canAdminViewLiveDrafts(admin);
    const { id } = await params;

    const row = await prisma.examSession.findUnique({
      where: { id },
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
                title: true,
                questions: {
                  select: {
                    id: true,
                    text: true,
                    order: true,
                    // Libellés d'options SANS `isCorrect` : aucun barème ne fuit.
                    options: { select: { id: true, text: true } },
                  },
                  orderBy: { order: "asc" },
                },
              },
              orderBy: { order: "asc" },
            },
          },
        },
      },
    });

    if (!row) {
      return NextResponse.json(
        { error: "Session non trouvée" },
        { status: 404 },
      );
    }

    const now = new Date();
    // Un admin non autorisé ne déclenche AUCUNE lecture Redis : ni réponses,
    // ni métadonnées de brouillon ne lui sont révélées.
    const noSync: DraftSyncInfo = {
      synced: false,
      lastSync: null,
      currentPart: null,
      answeredKeys: [],
      answeredCount: 0,
      stale: false,
      reason: null,
      warning: null,
    };
    const sync = canReadDraft
      ? await readDraftSync(row.examId, row.userId, row, now)
      : noSync;
    const category = classifyLiveSession(row, sync, now);

    const base = {
      id: row.id,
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
      canReadDraft,
      warning: sync.warning,
    };
    const progress = buildPartProgress(row.exam.parts ?? [], sync.answeredKeys);

    const adminId = admin.id;
    const rowId = row.id;
    const rowExamId = row.examId;
    const rowUserId = row.userId;

    async function audit(
      reason: DraftSyncReason | "POLICY" | null,
      denied = false,
    ) {
      await createAuditLog({
        userId: adminId,
        action: "ADMIN_LIVE_DRAFT_VIEWED",
        resource: "EXAM_SESSION",
        resourceId: rowId,
        newValue: {
          // Métadonnées seules : jamais `answers`, note ou observation.
          sessionId: rowId,
          examId: rowExamId,
          candidateId: rowUserId,
          category,
          available: !denied && reason === null,
          denied,
          reason,
          lastSync: sync.lastSync,
          answeredCount: sync.answeredCount,
        },
        ipAddress: request.headers.get("x-forwarded-for"),
      });
    }

    if (!canReadDraft) {
      await audit("POLICY", true);
      return NextResponse.json(
        {
          ...base,
          // Métadonnées autorisées, mais aucune réponse pour cet admin.
          draft: {
            available: false,
            reason: "POLICY",
            warning: null,
            lastSync: sync.lastSync,
            answeredCount: sync.answeredCount,
            progress,
          },
        },
        { status: 403, headers: { "Cache-Control": "no-store" } },
      );
    }

    // Une copie soumise n'est JAMAIS présentée comme un brouillon, même si
    // une clé Redis résiduelle existait (soumission concurrente).
    if (sync.reason === "SESSION_LOCKED") {
      await audit("SESSION_LOCKED");
      return NextResponse.json(
        {
          ...base,
          draft: {
            available: false,
            reason: "SESSION_LOCKED",
            warning: null,
            lastSync: null,
            answeredCount: 0,
            progress: [],
          },
        },
        { headers: { "Cache-Control": "no-store" } },
      );
    }

    const result = await readAdminDraftView(
      row.examId,
      row.userId,
      row,
      now,
    );

    // Soumission simultanée : on revérifie l'état de la session APRÈS la
    // lecture Redis. Si elle a été soumise entre-temps, on jette la lecture.
    const current = await prisma.examSession.findUnique({
      where: { id: row.id },
      select: { status: true, submittedAt: true },
    });
    const stillOpen =
      current &&
      ["IN_PROGRESS", "PENDING"].includes(current.status) &&
      current.submittedAt === null;
    const available = result.available && stillOpen === true;

    const lastSync = available ? result.draft?.lastSync ?? null : null;
    const draft = available
      ? {
          available: true,
          reason: null,
          lastSync,
          currentPart: result.draft?.currentPart ?? null,
          timeRemaining: result.draft?.timeRemaining ?? null,
          warning: sync.warning,
          // Libellés de questions uniquement, jamais de correction.
          answers: result.draft?.answers ?? {},
          progress,
          questions: (row.exam.parts ?? []).flatMap((part) =>
            part.questions.map((question) => ({
              id: question.id,
              text: question.text,
              partOrder: part.order,
              partTitle: part.title,
              // `isCorrect` n'est volontairement pas sélectionné.
              options: question.options.map((option) => ({
                id: option.id,
                text: option.text,
              })),
            })),
          ),
        }
      : {
          available: false,
          reason: result.reason ?? (stillOpen ? null : "SESSION_LOCKED"),
          warning: result.available ? null : UNSYNCED_WARNING,
          lastSync: null,
          answeredCount: 0,
          progress: [],
        };

    await audit(available ? null : draft.reason ?? "NO_DRAFT");

    return NextResponse.json(
      { ...base, draft },
      { headers: { "Cache-Control": "no-store" } },
    );
  } catch (error: unknown) {
    console.error("[ADMIN LIVE SESSION DETAIL ERROR]", error);
    return NextResponse.json(
      { error: "Erreur lors de la récupération de la session" },
      { status: 500 },
    );
  }
}
