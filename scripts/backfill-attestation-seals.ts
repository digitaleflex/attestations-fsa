/**
 * Plan de rescellement des attestations historiques FSA — DRY-RUN STRICT.
 *
 * Outil d'INVENTAIRE, pas de migration : il calcule l'empreinte que recevrait
 * chaque attestation VALIDATED/CLAIMED encore non scellée, vérifie que cette
 * empreinte résisterait au recalcul de `/api/verifier`, et écrit un rapport.
 * Il ne modifie AUCUNE ligne. `--apply` est refusé : l'invariant M9 interdit
 * tout HMAC rétroactif sans preuve métier validée et tracée.
 *
 * `buildSealPlan` est réutilisé par `apply-attestation-seal-backfill.ts`,
 * qui lui est le seul chemin d'écriture autorisé (après validation explicite).
 *
 * Usage :
 *   AUDIT_DATABASE_URL=postgresql://... \
 *     pnpm exec ts-node --project tsconfig.seed.json \
 *       scripts/backfill-attestation-seals.ts --dry-run \
 *       --report reports/fsa-seal-backfill-plan.json
 */
import "dotenv/config";
import dotenv from "dotenv";
import { mkdir, writeFile } from "node:fs/promises";
import { dirname, resolve } from "node:path";
import { PrismaClient, type AttestationStatus } from "@prisma/client";
import {
  CERTIFICATE_SEAL_VERSION,
  canonicalizeSealPayload,
  computeSealHash,
  getSealConfigStatus,
  getSealSecret,
  verifyCertificateSeal,
} from "../lib/crypto/seal";
import { attestationSealPayload } from "../lib/attestations/proof";

dotenv.config({ path: ".env.production" });

export const DATABASE_URL = process.env.AUDIT_DATABASE_URL || process.env.DATABASE_URL || "";
const SEALABLE_STATUSES: AttestationStatus[] = ["VALIDATED", "CLAIMED"];

export const APPLY_REFUSAL_MESSAGE =
  "Refusé : --apply n'est pas supporté. Aucun chemin d'écriture n'existe dans cet outil : " +
  "l'invariant M9 interdit de créer un HMAC rétroactif sans preuve métier validée et tracée. " +
  "Voir apply-attestation-seal-backfill.ts, qui exige accord explicite et sauvegarde préalable.";

export interface CliOptions {
  mode: "dry-run";
  readOnly: true;
  reportPath: string;
}

export function parseArgs(argv: string[]): CliOptions {
  let reportPath = "reports/fsa-seal-backfill-plan.json";
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (arg === "--dry-run" || arg === "--read-only") continue;
    if (arg === "--apply") throw new Error(APPLY_REFUSAL_MESSAGE);
    if (arg === "--report") {
      const value = argv[++i];
      if (!value || value.startsWith("--")) throw new Error(`Valeur manquante pour ${arg}`);
      reportPath = value;
      continue;
    }
    throw new Error(`Option inconnue: ${arg}`);
  }
  return { mode: "dry-run", readOnly: true, reportPath };
}

interface SealFieldRow {
  id: string;
  code: string;
  status: string;
  sealHash: string | null;
  sealVersion: number | null;
  sessionId: string | null;
  userId: string | null;
  formationId: string | null;
  pdfKey: string | null;
  [key: string]: unknown;
}

const SEAL_FIELDS = {
  id: true,
  code: true,
  fullName: true,
  type: true,
  status: true,
  certificationScore: true,
  stageScore: true,
  certificationMention: true,
  sealHash: true,
  sealedAt: true,
  sealVersion: true,
  sessionId: true,
  userId: true,
  formationId: true,
  email: true,
  gender: true,
  birthDate: true,
  birthPlace: true,
  issuingCompany: true,
  certificationHours: true,
  certificationObservations: true,
  stageHours: true,
  stageObservations: true,
  pdfKey: true,
  pdfHash: true,
  pdfVersion: true,
  pdfGeneratedAt: true,
  issuedAt: true,
  startDate: true,
  endDate: true,
  location: true,
  instructor: true,
  formation: { select: { name: true, category: true } },
} as const;

/** Entrée interne : `sealHash` et `id` ne sont JAMAIS publiés dans un rapport. */
export interface SealPlanEntry {
  id: string;
  code: string;
  status: string;
  currentSealVersion: number | null;
  sealHash: string;
  proposedSealedAt: string;
  warnings: string[];
}

export interface SealPlan {
  now: Date;
  total: number;
  alreadySealed: number;
  revokedOrRejected: number;
  deleted: number;
  entries: SealPlanEntry[];
  warningCounts: Record<string, number>;
}

/** Calcule les empreintes candidates sans aucune écriture. */
export async function buildSealPlan(
  prisma: PrismaClient,
  secret: string,
  now: Date = new Date(),
): Promise<SealPlan> {
  const [total, alreadySealed, revokedOrRejected, deleted, candidates] = await Promise.all([
    prisma.attestation.count(),
    prisma.attestation.count({ where: { sealHash: { not: null } } }),
    prisma.attestation.count({ where: { status: { in: ["REJECTED", "REVOKED"] as AttestationStatus[] } } }),
    prisma.attestation.count({ where: { deletedAt: { not: null } } }),
    prisma.attestation.findMany({
      where: { status: { in: SEALABLE_STATUSES }, sealHash: null, deletedAt: null },
      select: { ...SEAL_FIELDS, deletedAt: true },
      orderBy: { code: "asc" },
    }),
  ]);

  const entries: SealPlanEntry[] = candidates.map((raw) => {
    const row = raw as SealFieldRow;
    // v2 couvre le document complet ; les lignes historiques n'ont pas de
    // version de sceau, on propose donc explicitement la version courante.
    const payload = attestationSealPayload({
      ...row,
      sealVersion: CERTIFICATE_SEAL_VERSION,
    } as never);
    const sealHash = computeSealHash(canonicalizeSealPayload(payload), secret);
    const check = verifyCertificateSeal(
      { ...payload, sealHash, sealVersion: CERTIFICATE_SEAL_VERSION } as never,
      secret,
    );
    if (!check.sealed || !check.valid) {
      throw new Error(`Sceau proposé invalide pour ${row.code} : ${check.reason ?? "raison inconnue"}`);
    }

    const warnings: string[] = [];
    if (!row.pdfKey) warnings.push("PDF officiel absent : le sceau ne couvre aucun document téléchargeable");
    if (!row.sessionId) warnings.push("session d'examen absente : aucun parcours vérifiable");
    if (!row.userId) warnings.push("titulaire non rattaché à un compte");

    return {
      id: row.id,
      code: row.code,
      status: row.status,
      currentSealVersion: row.sealVersion,
      sealHash,
      proposedSealedAt: now.toISOString(),
      warnings,
    };
  });

  const warningCounts: Record<string, number> = {};
  for (const entry of entries) {
    for (const warning of entry.warnings) {
      warningCounts[warning] = (warningCounts[warning] ?? 0) + 1;
    }
  }

  return { now, total, alreadySealed, revokedOrRejected, deleted, entries, warningCounts };
}

export async function main(argv = process.argv.slice(2)) {
  const options = parseArgs(argv);
  const config = getSealConfigStatus();
  const secret = getSealSecret();
  if (!config.configured || !secret) {
    throw new Error(`Clé de scellement indisponible : ${config.reason ?? "absente"}`);
  }

  const prisma = new PrismaClient({ datasources: { db: { url: DATABASE_URL } } });
  try {
    const plan = await buildSealPlan(prisma, secret);
    const report = {
      generatedAt: plan.now.toISOString(),
      dryRun: true,
      database: DATABASE_URL.replace(/\/\/[^@]*@/, "//***@"),
      algorithm: config.algorithm,
      businessValidation: "ABSENTE — aucune écriture n'est autorisée par ce rapport",
      honestyNote:
        "Le sealedAt proposé est la date du backfill, pas la date d'émission : " +
        "un tel sceau atteste des données telles qu'elles sont aujourd'hui, pas de leur intégrité à l'émission.",
      summary: {
        totalAttestations: plan.total,
        alreadySealed: plan.alreadySealed,
        revokedOrRejected: plan.revokedOrRejected,
        logicallyDeleted: plan.deleted,
        candidates: plan.entries.length,
        warningCounts: plan.warningCounts,
      },
      // Ni `id` interne, ni empreinte HMAC : le rapport reste non sensible.
      candidates: plan.entries.map(({ code, status, currentSealVersion, proposedSealedAt, warnings }) => ({
        code,
        status,
        currentSealVersion,
        proposal: { sealVersion: CERTIFICATE_SEAL_VERSION, sealedAt: proposedSealedAt },
        wouldVerify: true,
        warnings,
      })),
    };

    const absolute = resolve(options.reportPath);
    await mkdir(dirname(absolute), { recursive: true });
    await writeFile(absolute, `${JSON.stringify(report, null, 2)}\n`, { encoding: "utf8", flag: "w" });

    console.log(`Plan de rescellement (dry-run) écrit dans ${options.reportPath}`);
    console.log(`${plan.total} attestations : ${plan.alreadySealed} déjà scellées, ${plan.revokedOrRejected} rejetées/révoquées, ${plan.deleted} supprimées, ${plan.entries.length} candidates`);
    console.log("Avertissements :", JSON.stringify(plan.warningCounts));
    console.log("Aucune écriture en base. Validation métier requise avant tout rescellement.");
    return report;
  } finally {
    await prisma.$disconnect();
  }
}

if (process.argv[1]?.endsWith("backfill-attestation-seals.ts")) {
  main().catch((error: unknown) => {
    console.error("[BACKFILL_SEALS_ERROR]", error instanceof Error ? error.message : String(error));
    process.exitCode = 1;
  });
}
