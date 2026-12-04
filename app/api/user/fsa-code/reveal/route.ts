import { NextResponse } from "next/server";
import { getCurrentUser } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { createAuditLog } from "@/lib/audit";
import { applyRateLimitByUser, getClientIp } from "@/lib/rate-limit";

/**
 * Révélation du Code FSA personnel au candidat lui-même.
 *
 * Les endpoints de lecture ne renvoient que `fsaCodeMasked` : le code complet
 * n'est transmis qu'ici, à la demande explicite du titulaire, et l'action est
 * tracée sans jamais journaliser la valeur du code.
 */
export async function POST(request: Request) {
  try {
    const session = await getCurrentUser(request);
    if (!session) {
      return NextResponse.json({ error: "Non autorisé" }, { status: 401 });
    }

    // Quota par IP + utilisateur : la révélation reste une action coûteuse,
    // mais ne doit pas bloquer la lecture du tableau de bord.
    const rateLimit = await applyRateLimitByUser(request, session.id, "api");
    if (!rateLimit.allowed) return rateLimit.response;

    const user = await prisma.user.findUnique({
      where: { id: session.id },
      select: { fsaCode: true },
    });
    if (!user?.fsaCode) {
      return NextResponse.json({ error: "Code FSA non attribué" }, { status: 404 });
    }

    await createAuditLog({
      userId: session.id,
      action: "FSA_CODE_REVEALED",
      resource: "User",
      resourceId: session.id,
      newValue: { type: "SELF_REVEAL" },
      ipAddress: getClientIp(request),
    });

    return NextResponse.json(
      { fsaCode: user.fsaCode },
      { headers: { ...rateLimit.headers, "Cache-Control": "no-store" } },
    );
  } catch (error: unknown) {
    console.error("Erreur révélation code FSA:", error);
    return NextResponse.json({ error: "Erreur serveur" }, { status: 500 });
  }
}
