import { NextResponse } from "next/server";
import { verifyCronSecret } from "@/lib/exams/cron-open";
import { ResealError, resealStageAttestations } from "@/lib/attestations/reseal-stage";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * POST /api/internal/reseal-stage-attestations
 * Corps : `{}` (simulation) ou `{ "apply": true, "codes": ["FSA-…", …] }`.
 *
 * Simulation : liste les CODES des attestations de stage dont le sceau ne
 * correspond pas aux données (aucun nom, aucun e-mail). Application : ne
 * rescelle que les codes listés explicitement. Voir lib/attestations/reseal-stage.ts.
 */
export async function POST(request: Request) {
  if (!verifyCronSecret(request.headers.get("authorization"))) {
    return NextResponse.json({ message: "Non autorisé", code: "UNAUTHORIZED" }, { status: 401 });
  }

  let body: { apply?: unknown; codes?: unknown } = {};
  try {
    const text = await request.text();
    body = text.trim() ? JSON.parse(text) : {};
  } catch {
    return NextResponse.json({ message: "Corps JSON invalide", code: "VALIDATION_ERROR" }, { status: 400 });
  }
  const codes =
    Array.isArray(body.codes) && body.codes.every((c) => typeof c === "string") ? (body.codes as string[]) : undefined;
  if (body.codes !== undefined && !codes) {
    return NextResponse.json({ message: "`codes` doit être une liste de chaînes", code: "VALIDATION_ERROR" }, { status: 400 });
  }

  try {
    return NextResponse.json(await resealStageAttestations({ apply: body.apply === true, codes }));
  } catch (error) {
    if (error instanceof ResealError) {
      return NextResponse.json({ message: error.message, code: error.code }, { status: error.code === "SEAL_KEY_MISSING" ? 503 : 400 });
    }
    console.error("[RESEAL STAGE] échec:", error);
    return NextResponse.json({ message: "Erreur serveur", code: "INTERNAL_ERROR" }, { status: 500 });
  }
}

export async function GET() {
  return NextResponse.json({ message: "Méthode non autorisée", code: "METHOD_NOT_ALLOWED" }, { status: 405 });
}
