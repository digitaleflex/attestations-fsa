// #476 — État d'émission consultable par le candidat concerné.
//
// GET /api/user/attestations/issue-state?sessionId=…
//
// Lit le DERNIER état journalisé pour la session et le candidat courant.
// Seules des valeurs stables (state / reason / retryable) sont renvoyées :
// jamais le message technique du hub, jamais une donnée d'un autre candidat.
import { NextResponse } from "next/server";
import { getCurrentUser } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { ATTESTATION_ISSUE_STATE_ACTION } from "@/lib/attestations/issue-codes";

export async function GET(request: Request) {
  const user = await getCurrentUser(request);
  if (!user) {
    return NextResponse.json({ error: "Non autorisé" }, { status: 401 });
  }

  const sessionId = new URL(request.url).searchParams.get("sessionId")?.trim();
  if (!sessionId) {
    return NextResponse.json(
      { error: "sessionId requis", code: "VALIDATION_ERROR" },
      { status: 400 },
    );
  }

  try {
    const log = await prisma.auditLog.findFirst({
      where: {
        userId: user.id,
        resourceId: sessionId,
        action: ATTESTATION_ISSUE_STATE_ACTION,
      },
      orderBy: { timestamp: "desc" },
      select: { newValue: true, timestamp: true },
    });
    const value = log?.newValue;
    const state =
      value && typeof value === "object" && !Array.isArray(value) && "state" in value
        ? String((value as Record<string, unknown>).state)
        : null;
    const reason =
      value && typeof value === "object" && !Array.isArray(value) && "reason" in value
        ? String((value as Record<string, unknown>).reason)
        : null;
    const retryable =
      value &&
      typeof value === "object" &&
      !Array.isArray(value) &&
      "retryable" in value &&
      (value as Record<string, unknown>).retryable === true;

    if (!state) {
      return NextResponse.json(
        { error: "Aucun état d'émission", code: "NO_ISSUE_STATE" },
        { status: 404 },
      );
    }

    return NextResponse.json({
      sessionId,
      state,
      reason,
      retryable: retryable === true,
      updatedAt: log?.timestamp,
    });
  } catch {
    return NextResponse.json(
      { error: "Erreur lors de la lecture de l'état", code: "INTERNAL_ERROR" },
      { status: 500 },
    );
  }
}
