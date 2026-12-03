import { NextResponse } from "next/server";
import { Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { getCurrentUser } from "@/lib/auth";
import { applyRateLimitByUser } from "@/lib/rate-limit";
import {
  applyProofMutation,
  ProofMutationError,
} from "@/lib/attestations/proof-mutation";

export async function POST(
  request: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const user = await getCurrentUser(request);
    if (!user) {
      return NextResponse.json({ error: "Non autorisé" }, { status: 401 });
    }

    // #310 — Le claim est une mutation sensible (bascule VALIDATED -> CLAIMED
    // et rescellage du certificat) : quota distribué IP + utilisateur, et
    // refus (503) si le compteur est indisponible — pas de filet mémoire
    // fail-open ici, contrairement aux endpoints non sensibles.
    const rateLimit = await applyRateLimitByUser(
      request,
      user.id,
      "attestationClaim",
    );
    if (!rateLimit.allowed) return rateLimit.response;

    const { id } = await params;

    const attestation = await prisma.attestation.findUnique({
      where: { id },
      include: { formation: { select: { name: true } } }
    });

    if (!attestation) {
      return NextResponse.json({ error: "Attestation introuvable" }, { status: 404 });
    }

    if (attestation.userId !== user.id) {
      return NextResponse.json({ error: "Non autorisé" }, { status: 403 });
    }

    // On passe en statut CLAIMED seulement si elle était VALIDATED.
    if (attestation.status === "VALIDATED") {
      // Les documents scellés en v2 — y compris les stages sans session —
      // sont rescellés via le point unique de mutation probante. Le contenu du
      // PDF ne change pas : seul le statut évolue, aucun nouveau PDF n'est
      // généré. L'écriture conditionnelle protège contre une révocation
      // concurrente.
      if (attestation.sealVersion === 2 || attestation.sessionId) {
        await applyProofMutation({
          attestationId: id,
          patch: { status: "CLAIMED" },
          regeneratePdf: false,
        });
      } else {
        // Documents historiques v1 sans session : conserver l'ancien
        // comportement, sans rescellement, pour ne pas invalider une preuve
        // historique déjà délivrée.
        const mutation = {
          status: "CLAIMED",
        } satisfies Prisma.AttestationUncheckedUpdateInput;
        await prisma.attestation.update({
          where: { id },
          data: mutation
        });
      }
    }

    return NextResponse.json({ success: true });
  } catch (error) {
    if (error instanceof ProofMutationError) {
      switch ((error as ProofMutationError).code) {
        case "IMMUTABLE_FIELD":
          return NextResponse.json(
            { error: "Récupération refusée : une preuve du document ne peut pas être modifiée." },
            { status: 400 },
          );
        case "NOT_FOUND":
          return NextResponse.json(
            { error: "Attestation introuvable : récupération impossible." },
            { status: 404 },
          );
        case "CONCURRENT_MUTATION":
          return NextResponse.json(
            { error: "Attestation modifiée simultanément, rechargez la page." },
            { status: 409 },
          );
        case "SEAL_UNAVAILABLE":
          return NextResponse.json(
            { error: "Scellement indisponible : la récupération n'a pas été appliquée." },
            { status: 503 },
          );
      }
    }
    console.error("Error claiming attestation:", error);
    return NextResponse.json({ error: "Erreur interne" }, { status: 500 });
  }
}
