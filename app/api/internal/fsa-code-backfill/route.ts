import { NextResponse } from "next/server";
import { verifyCronSecret } from "@/lib/exams/cron-open";
import { backfillUserFsaCodes } from "@/lib/accounts/backfill-fsa-codes";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * POST /api/internal/fsa-code-backfill[?apply=true]
 *
 * Attribue un code FSA personnel aux comptes existants qui n'en ont pas. SANS
 * `apply=true`, simple comptage. N'envoie aucun e-mail (c'est le cron de
 * rappels qui enverra les codes). `Authorization: Bearer $CRON_SECRET`.
 * La réponse ne contient que des compteurs.
 */
export async function POST(request: Request) {
  if (!verifyCronSecret(request.headers.get("authorization"))) {
    return NextResponse.json({ message: "Non autorisé", code: "UNAUTHORIZED" }, { status: 401 });
  }
  const apply = new URL(request.url).searchParams.get("apply") === "true";
  try {
    return NextResponse.json(await backfillUserFsaCodes({ apply }));
  } catch (error) {
    console.error("[FSA CODE BACKFILL] échec:", error);
    return NextResponse.json({ message: "Erreur serveur", code: "INTERNAL_ERROR" }, { status: 500 });
  }
}

export async function GET() {
  return NextResponse.json({ message: "Méthode non autorisée", code: "METHOD_NOT_ALLOWED" }, { status: 405 });
}
