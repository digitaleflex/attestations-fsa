import { prisma } from "@/lib/prisma";
import { createAuditLog } from "@/lib/audit";
import { attestationSealPayload } from "@/lib/attestations/proof";
import { getSealSecret, sealCertificate, verifyCertificateSeal } from "@/lib/crypto/seal";

/**
 * Rescellement des attestations de STAGE dont le sceau ne correspond pas aux
 * données enregistrées.
 *
 * Contexte : jusqu'au correctif « store exactly what is sealed », l'émission d'une
 * attestation de stage scellait l'e-mail, le genre et `issuedAt` sans les
 * enregistrer (ou l'inverse). Le vérificateur public recalcule l'empreinte depuis
 * la ligne et déclarait donc ces documents « altérés ».
 *
 * Rescellement = recalculer le sceau sur les données ACTUELLES de la ligne. Ce
 * n'est PAS anodin : on atteste que les données enregistrées sont correctes. Il
 * est donc :
 *  - en simulation par défaut (la simulation ne renvoie que des codes, jamais de
 *    noms ni d'e-mails) ;
 *  - appliqué UNIQUEMENT aux codes listés explicitement après relecture, et
 *    uniquement s'ils figurent bien parmi les documents en écart ;
 *  - limité en volume, journalisé (auteur obligatoire) et conditionnel (la ligne
 *    ne doit pas avoir changé entre-temps) ;
 *  - sans effet sur les données du document : seuls `sealHash`, `sealedAt` et
 *    `sealVersion` sont écrits.
 */
export const MAX_RESEAL_PER_CALL = 50;

export class ResealError extends Error {
  constructor(readonly code: "SEAL_KEY_MISSING" | "CODES_REQUIRED" | "TOO_MANY_CODES" | "NO_AUDIT_ACTOR", message: string) {
    super(message);
    this.name = "ResealError";
  }
}

export interface ResealReport {
  dryRun: boolean;
  /** Attestations de stage valides examinées. */
  checked: number;
  /** Codes dont le sceau ne correspond pas aux données (candidats au rescellement). */
  mismatching: string[];
  resealed: string[];
  /** Codes demandés mais refusés (inconnus, déjà valides, modifiés entre-temps). */
  skipped: { code: string; reason: string }[];
}

async function resolveActorId(): Promise<string | null> {
  const configured = process.env.CRON_AUDIT_USER_ID?.trim();
  if (configured) return configured;
  const admin = await prisma.user.findFirst({
    where: { role: "admin" },
    orderBy: { createdAt: "asc" },
    select: { id: true },
  });
  return admin?.id ?? null;
}

export async function resealStageAttestations(options: {
  apply?: boolean;
  codes?: string[];
  now?: Date;
} = {}): Promise<ResealReport> {
  const apply = options.apply === true;
  const now = options.now ?? new Date();

  if (!getSealSecret()) {
    throw new ResealError("SEAL_KEY_MISSING", "Clé de scellement indisponible : aucune vérification possible.");
  }

  const rows = await prisma.attestation.findMany({
    where: {
      type: "STAGE",
      deletedAt: null,
      status: { in: ["VALIDATED", "CLAIMED"] },
      sealHash: { not: null },
    },
    include: { formation: { select: { name: true } } },
    orderBy: { issuedAt: "asc" },
  });

  const mismatching = rows.filter(
    (row) => !verifyCertificateSeal(attestationSealPayload(row as unknown as Record<string, unknown>)).valid,
  );

  const report: ResealReport = {
    dryRun: !apply,
    checked: rows.length,
    mismatching: mismatching.map((row) => row.code),
    resealed: [],
    skipped: [],
  };
  if (!apply) return report;

  const codes = [...new Set((options.codes ?? []).map((c) => c.trim()).filter(Boolean))];
  if (codes.length === 0) {
    throw new ResealError("CODES_REQUIRED", "Rescellement refusé : listez explicitement les codes à resceller (après relecture de la simulation).");
  }
  if (codes.length > MAX_RESEAL_PER_CALL) {
    throw new ResealError("TOO_MANY_CODES", `Rescellement refusé : ${MAX_RESEAL_PER_CALL} codes au plus par appel.`);
  }
  const actorId = await resolveActorId();
  if (!actorId) {
    throw new ResealError("NO_AUDIT_ACTOR", "Rescellement refusé : aucun auteur d'audit (compte admin ou CRON_AUDIT_USER_ID).");
  }

  const byCode = new Map(mismatching.map((row) => [row.code, row]));
  for (const code of codes) {
    const row = byCode.get(code);
    if (!row) {
      report.skipped.push({ code, reason: "absent des documents en écart (inconnu, déjà valide ou non éligible)" });
      continue;
    }
    const payload = { ...attestationSealPayload(row as unknown as Record<string, unknown>), sealVersion: 2 };
    const seal = sealCertificate(payload, undefined, now);
    if (!seal) {
      report.skipped.push({ code, reason: "clé de scellement indisponible" });
      continue;
    }
    // Conditionnel : la ligne ne doit pas avoir été rescellée ou modifiée entre-temps.
    const written = await prisma.attestation.updateMany({
      where: { id: row.id, type: "STAGE", sealHash: row.sealHash },
      data: { sealHash: seal.sealHash, sealedAt: seal.sealedAt, sealVersion: seal.sealVersion },
    });
    if (written.count !== 1) {
      report.skipped.push({ code, reason: "modifié entre-temps" });
      continue;
    }
    await createAuditLog({
      userId: actorId,
      action: "ATTESTATION_RESEALED",
      resource: "ATTESTATION",
      resourceId: row.id,
      oldValue: { sealVersion: row.sealVersion, sealedAt: row.sealedAt },
      newValue: { sealVersion: seal.sealVersion, sealedAt: seal.sealedAt, reason: "seal-did-not-match-stored-data" },
    });
    report.resealed.push(code);
  }
  return report;
}
