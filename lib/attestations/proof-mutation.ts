// Point unique de mutation probante d'une attestation : toute modification
// d'un champ scellé recalcule le PDF et le sceau v2, puis écrit dans une
// transaction avec une garde de concurrence sur l'ancien `sealHash`.
import type { Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { attestationSealPayload } from "@/lib/attestations/proof";
import { generateOfficialPdf, type OfficialPdfProof } from "@/lib/attestations/pdf";
import { sealCertificate } from "@/lib/crypto/seal";

/** Champs de preuve : jamais écrits depuis l'appelant, jamais surchargés. */
export const PROOF_IMMUTABLE_FIELDS = [
  "code",
  "sealHash",
  "sealedAt",
  "sealVersion",
  "pdfKey",
  "pdfHash",
  "pdfVersion",
  "pdfGeneratedAt",
] as const;

export class ProofMutationError extends Error {
  constructor(
    message: string,
    readonly code:
      | "IMMUTABLE_FIELD"
      | "NOT_FOUND"
      | "SEAL_UNAVAILABLE"
      | "CONCURRENT_MUTATION",
  ) {
    super(message);
    this.name = "ProofMutationError";
  }
}

export type ProofMutationInput = {
  /** Identifiant interne de l'attestation (cuid/uuid), jamais le code imprimé. */
  attestationId: string;
  /** Uniquement des champs métier ; les champs de preuve sont refusés. */
  patch: Record<string, unknown>;
  /**
   * Régénérer le PDF. Par défaut : vrai si le statut résultant est
   * VALIDATED/CLAIMED et qu'un PDF existe déjà ou que le type est CERTIFICATION.
   */
  regeneratePdf?: boolean;
  now?: Date;
};

export type ProofMutationResult = {
  id: string;
  resealed: boolean;
  pdfRegenerated: boolean;
  sealHash: string;
  pdfKey: string | null;
  pdfVersion: number | null;
  status: string;
};

export async function applyProofMutation(
  input: ProofMutationInput,
  tx?: Prisma.TransactionClient,
): Promise<ProofMutationResult> {
  // Refus immédiat, avant toute lecture : un champ de preuve ne transite jamais
  // depuis l'appelant vers la charge scellée ou vers l'écriture.
  const forbidden = PROOF_IMMUTABLE_FIELDS.find((field) => field in input.patch);
  if (forbidden) {
    throw new ProofMutationError(
      `Champ de preuve immuable : ${forbidden}.`,
      "IMMUTABLE_FIELD",
    );
  }

  const client = tx ?? prisma;
  const row = await client.attestation.findFirst({
    where: { id: input.attestationId, deletedAt: null },
    include: { formation: { select: { name: true } } },
  });
  if (!row) {
    throw new ProofMutationError("Attestation introuvable ou supprimée.", "NOT_FOUND");
  }

  const status = String((input.patch.status as string | undefined) ?? row.status ?? "");
  const pdfRegenerated =
    input.regeneratePdf ??
    ((status === "VALIDATED" || status === "CLAIMED") &&
      (Boolean(row.pdfKey) || row.type === "CERTIFICATION"));

  const payload = attestationSealPayload({ ...row, ...input.patch, sealVersion: 2 });

  // Le générateur est appelé AVANT toute écriture : une indisponibilité
  // (OfficialPdfUnavailableError) remonte sans laisser de ligne à moitié scellée.
  const proof: Partial<OfficialPdfProof> = pdfRegenerated
    ? await generateOfficialPdf(payload, row.pdfVersion, { now: input.now })
    : {};

  // L'ancien `sealHash` reste volontairement dans le payload : canonicalizeV2
  // ne le hache pas. Il sert uniquement de garde de concurrence dans le `where`
  // ci-dessous, et n'est jamais réécrit depuis l'entrée de l'appelant.
  const seal = sealCertificate({ ...payload, ...proof });
  if (!seal) {
    throw new ProofMutationError(
      "Rescellement impossible : clé de scellement indisponible.",
      "SEAL_UNAVAILABLE",
    );
  }

  const { count } = await client.attestation.updateMany({
    where: { id: input.attestationId, deletedAt: null, sealHash: row.sealHash },
    data: {
      ...input.patch,
      ...proof,
      sealHash: seal.sealHash,
      sealedAt: seal.sealedAt,
      sealVersion: 2,
      pdfUrl: null,
    } as Prisma.AttestationUpdateManyMutationInput,
  });
  if (count === 0) {
    throw new ProofMutationError(
      "Attestation modifiée simultanément : rescellement abandonné.",
      "CONCURRENT_MUTATION",
    );
  }

  return {
    id: input.attestationId,
    resealed: true,
    pdfRegenerated,
    sealHash: seal.sealHash,
    pdfKey: proof.pdfKey ?? row.pdfKey ?? null,
    pdfVersion: proof.pdfVersion ?? row.pdfVersion ?? null,
    status,
  };
}
