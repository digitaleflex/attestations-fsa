/**
 * Application du rescellement des attestations historiques — SEUL chemin
 * d'écriture autorisé, et uniquement après validation métier explicite.
 *
 * Exige :
 *  - `--business-approval <référence>` : accord tracé dans le rapport ;
 *  - `--backup <chemin>` : dump de la base fait AVANT l'exécution.
 *
 * Garanties : une seule transaction, `updateMany` conditionné à
 * `sealHash = null` (idempotent + garde anti-concurrence), aucun code modifié,
 * aucune ligne rejetée/révoquée/supprimée touchée, ni empreinte ni secret
 * écrits dans le rapport.
 *
 * Usage :
 *   AUDIT_DATABASE_URL=postgresql://... \
 *     pnpm exec ts-node --project tsconfig.seed.json \
 *       scripts/apply-attestation-seal-backfill.ts \
 *       --business-approval "<réfé>" --backup /chemin/backup.dump \
 *       --report reports/fsa-seal-backfill-applied.json
 */
import "dotenv/config";
import dotenv from "dotenv";
import { mkdir, stat, writeFile } from "node:fs/promises";
import { dirname, resolve } from "node:path";
import { PrismaClient, type AttestationStatus } from "@prisma/client";
import { CERTIFICATE_SEAL_VERSION, getSealConfigStatus, getSealSecret } from "../lib/crypto/seal";
import { buildSealPlan, DATABASE_URL } from "./backfill-attestation-seals";

dotenv.config({ path: ".env.production" });

const SEALABLE_STATUSES: AttestationStatus[] = ["VALIDATED", "CLAIMED"];
const MIN_APPROVAL_LENGTH = 10;

export interface ApplyOptions {
  approval: string;
  backupPath: string;
  reportPath: string;
  /** Suspension/restauration de la contrainte NOT VALID pour les 8 CERTIFICATION sans session. */
  suspendCheck: boolean;
}

const CHECK_NAME = "Attestation_certification_session_required";

export function parseArgs(argv: string[]): ApplyOptions {
  let approval = "";
  let backupPath = "";
  let reportPath = "reports/fsa-seal-backfill-applied.json";
  let suspendCheck = false;
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (arg === "--suspend-certification-session-check") {
      suspendCheck = true;
      continue;
    }
    if (arg === "--business-approval" || arg === "--backup" || arg === "--report") {
      const value = argv[++i];
      if (!value || value.startsWith("--")) throw new Error(`Valeur manquante pour ${arg}`);
      if (arg === "--business-approval") approval = value;
      else if (arg === "--backup") backupPath = value;
      else reportPath = value;
      continue;
    }
    if (arg === "--dry-run") {
      throw new Error("Ce script applique le scellement. Utilisez backfill-attestation-seals.ts pour le dry-run.");
    }
    throw new Error(`Option inconnue: ${arg}`);
  }
  if (approval.trim().length < MIN_APPROVAL_LENGTH) {
    throw new Error(`--business-approval est obligatoire (référence d'au moins ${MIN_APPROVAL_LENGTH} caractères).`);
  }
  if (!backupPath) throw new Error("--backup est obligatoire (dump fait avant l'application).");
  return { approval: approval.trim(), backupPath, reportPath, suspendCheck };
}

export async function main(argv = process.argv.slice(2)) {
  const options = parseArgs(argv);
  const backup = await stat(resolve(options.backupPath));
  if (!backup.isFile() || backup.size === 0) {
    throw new Error(`Sauvegarde absente ou vide : ${options.backupPath}`);
  }
  const config = getSealConfigStatus();
  const secret = getSealSecret();
  if (!config.configured || !secret) {
    throw new Error(`Clé de scellement indisponible : ${config.reason ?? "absente"}`);
  }

  const prisma = new PrismaClient({ datasources: { db: { url: DATABASE_URL } } });
  try {
    const plan = await buildSealPlan(prisma, secret);
    if (plan.entries.length === 0) {
      console.log("Aucune attestation à sceller (toutes les candidates sont déjà scellées).");
      return { appliedAt: plan.now.toISOString(), applied: [] as string[] };
    }

    const applied = await prisma.$transaction(async (tx) => {
      let restoredDefinition: string | null = null;
      if (options.suspendCheck) {
        const rows = await tx.$queryRaw<Array<{ def: string; validated: boolean }>>`
          SELECT pg_get_constraintdef(oid) AS def, convalidated AS validated
          FROM pg_constraint
          WHERE conrelid = '"Attestation"'::regclass
            AND conname = ${CHECK_NAME}
            AND contype = 'c'
        `;
        if (rows.length !== 1) {
          throw new Error(`Contrainte ${CHECK_NAME} introuvable : suspension refusée.`);
        }
        restoredDefinition = `${rows[0].def}${rows[0].validated ? "" : " NOT VALID"}`;
        // Le DROP prend un verrou ACCESS EXCLUSIVE maintenu jusqu'à la fin de
        // la transaction : aucune écriture concurrente n'est possible pendant
        // la suspension. En cas d'erreur, le rollback rétablit la contrainte.
        await tx.$executeRawUnsafe(`ALTER TABLE "Attestation" DROP CONSTRAINT "${CHECK_NAME}"`);
      }

      const done: string[] = [];
      for (const entry of plan.entries) {
        const result = await tx.attestation.updateMany({
          where: {
            id: entry.id,
            sealHash: null,
            status: { in: SEALABLE_STATUSES },
            deletedAt: null,
          },
          data: {
            sealHash: entry.sealHash,
            sealedAt: new Date(entry.proposedSealedAt),
            sealVersion: CERTIFICATE_SEAL_VERSION,
          },
        });
        if (result.count !== 1) {
          throw new Error(`Mise à jour refusée (ligne modifiée ou déjà scellée) : ${entry.code}`);
        }
        done.push(entry.code);
      }

      if (restoredDefinition) {
        await tx.$executeRawUnsafe(
          `ALTER TABLE "Attestation" ADD CONSTRAINT "${CHECK_NAME}" ${restoredDefinition}`,
        );
      }
      return done;
    });

    const report = {
      appliedAt: plan.now.toISOString(),
      dryRun: false,
      businessApproval: options.approval,
      backup: { path: options.backupPath, sizeBytes: backup.size },
      database: DATABASE_URL.replace(/\/\/[^@]*@/, "//***@"),
      algorithm: config.algorithm,
      sealVersion: CERTIFICATE_SEAL_VERSION,
      constraintSuspendedAndRestored: options.suspendCheck ? CHECK_NAME : null,
      honestyNote:
        "sealedAt = date du backfill, pas date d'émission : le sceau atteste des données " +
        "telles qu'elles sont aujourd'hui, pas de leur intégrité à l'émission. Aucun PDF créé.",
      appliedCount: applied.length,
      // Codes seulement : ni cuid interne, ni empreinte, ni secret.
      codes: plan.entries.map(({ code, warnings }) => ({ code, warnings })),
    };

    const absolute = resolve(options.reportPath);
    await mkdir(dirname(absolute), { recursive: true });
    await writeFile(absolute, `${JSON.stringify(report, null, 2)}\n`, { encoding: "utf8", flag: "w" });

    console.log(`${applied.length} attestations scellées en une transaction (v${CERTIFICATE_SEAL_VERSION}).`);
    console.log(`Rapport d'application : ${options.reportPath}`);
    console.log(`Sauvegarde utilisée : ${options.backupPath}`);
    return report;
  } finally {
    await prisma.$disconnect();
  }
}

if (process.argv[1]?.endsWith("apply-attestation-seal-backfill.ts")) {
  main().catch((error: unknown) => {
    console.error("[APPLY_SEALS_ERROR]", error instanceof Error ? error.message : String(error));
    process.exitCode = 1;
  });
}
