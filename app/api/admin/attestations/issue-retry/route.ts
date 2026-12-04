// #476 — Reprise idempotente d'une émission automatique en échec.
//
// POST /api/admin/attestations/issue-retry  { "sessionId": "…" }
//
// Action ADMIN uniquement. La reprise refuse toute session non éligible et ne
// réémet JAMAIS un document déjà existant (aucun nouveau code, aucun PDF
// réécrit). Chaque appel est journalisé avec l'admin auteur, en plus de l'état
// candidat écrit par `retryAttestationIssue`. Aucun message technique brut
// n'est renvoyé : seulement une raison stable et un état consultable.
import { NextResponse } from "next/server";
import { getAdminUser } from "@/lib/auth";
import { createAuditLog } from "@/lib/audit";
import { handleApiError } from "@/lib/error-handler";
import {
  ATTESTATION_ISSUE_RETRY_ACTION,
  retryAttestationIssue,
} from "@/lib/attestations/issue-state";

export async function POST(request: Request) {
  const adminUser = await getAdminUser(request);
  if (!adminUser) {
    return NextResponse.json({ error: "Non autorisé" }, { status: 401 });
  }

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json(
      { error: "Corps JSON invalide", code: "VALIDATION_ERROR" },
      { status: 400 },
    );
  }
  const raw =
    body && typeof body === "object" && "sessionId" in body
      ? (body as { sessionId: unknown }).sessionId
      : null;
  const sessionId = typeof raw === "string" ? raw.trim() : "";
  if (!sessionId) {
    return NextResponse.json(
      { error: "sessionId requis", code: "VALIDATION_ERROR" },
      { status: 400 },
    );
  }

  try {
    const outcome = await retryAttestationIssue({
      sessionId,
      actorId: adminUser.id ?? "",
      origin: "ADMIN",
    });

    await createAuditLog({
      userId: adminUser.id ?? "",
      action: ATTESTATION_ISSUE_RETRY_ACTION,
      resource: "ATTESTATION",
      resourceId: sessionId,
      newValue: {
        state: outcome.state,
        reason: outcome.reason,
        retryable: outcome.retryable,
        created: outcome.created,
        updated: outcome.updated,
        alreadyIssued: outcome.alreadyIssued,
        candidateUserId: outcome.candidateUserId ?? null,
      },
      ipAddress: request.headers.get("x-forwarded-for") || "unknown",
    });

    if (outcome.retryable) {
      return NextResponse.json(
        {
          error:
            "L'émission reste en échec : corrigez la configuration puis rejouez.",
          code: "ATTESTATION_ISSUE_PENDING",
          state: outcome.state,
          reason: outcome.reason,
        },
        { status: 503 },
      );
    }

    return NextResponse.json({
      message: outcome.message,
      state: outcome.state,
      reason: outcome.reason,
      created: outcome.created,
      updated: outcome.updated,
      alreadyIssued: outcome.alreadyIssued,
    });
  } catch (error: unknown) {
    return handleApiError(error, {
      route: "/api/admin/attestations/issue-retry",
      operation: "retry_attestation_issue",
      userId: adminUser.id ?? undefined,
    });
  }
}
