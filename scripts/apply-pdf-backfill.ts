/**
 * Application des PDF historiques — LECTURE SEULE PAR DÉFAUT (dry-run).
 *
 * Le mode `--apply` est le seul chemin d'écriture. Il exige :
 *  - `--business-approval <référence>` : accord métier tracé ;
 *  - `--backup <chemin>` : dump fait avant l'exécution ;
 *  - `--accept-stale-seal-reference` : accord explicite sur le fait que le PDF
 *    imprime la référence du sceau AVANT rescellement (circularité
 *    sealHash <-> pdfHash dans le générateur actuel).
 *
 * Garanties : génération en mémoire, `storage.put` uniquement en mode apply,
 * `updateMany` conditionné sur (id, sealHash, pdfKey: null) dans une garde
 * d'idempotence, aucun code modifié, aucun PDF téléchargé pendant le dry-run.
 *
 * Usage :
 *   AUDIT_DATABASE_URL=postgresql://... \
 *     pnpm exec ts-node --project tsconfig.seed.json scripts/apply-pdf-backfill.ts \
 *     --report reports/fsa-pdf-applied.json
 */
import "dotenv/config";
import dotenv from "dotenv";
import { createHash } from "node:crypto";
import { mkdir, stat, writeFile } from "node:fs/promises";
import { dirname, resolve } from "node:path";
import { PrismaClient, type AttestationStatus } from "@prisma/client";
import { attestationSealPayload } from "../lib/attestations/proof";
import { generateCanonicalAttestationPdf } from "../lib/attestations/pdf-generator";
import { attestationVerificationUrl } from "../lib/attestations/verification-url";
import { getStorage } from "../lib/storage";
import {
  CERTIFICATE_SEAL_VERSION,
  getSealConfigStatus,
  getSealSecret,
  sealCertificate,
  verifyCertificateSeal,
} from "../lib/crypto/seal";
import { DATABASE_URL } from "./backfill-attestation-seals";

dotenv.config({ path: ".env.production", override: true });

const SEALABLE: AttestationStatus[] = ["VALIDATED", "CLAIMED"];
const APP_URL = process.env.NEXT_PUBLIC_APP_URL || "https://attestations.fermestandre.com";

export interface ApplyPdfOptions {
  apply: boolean;
  approval: string;
  backupPath: string;
  acceptStaleReference: boolean;
  suspendCheck: boolean;
  reportPath: string;
}

const CHECK_NAME = "Attestation_certification_session_required";

export function parseArgs(argv: string[]): ApplyPdfOptions {
  let apply = false;
  let approval = "";
  let backupPath = "";
  let acceptStaleReference = false;
  let suspendCheck = false;
  let reportPath = "reports/fsa-pdf-applied.json";
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (arg === "--apply") { apply = true; continue; }
    if (arg === "--accept-stale-seal-reference") { acceptStaleReference = true; continue; }
    if (arg === "--suspend-certification-session-check") { suspendCheck = true; continue; }
    if (["--business-approval", "--backup", "--report"].includes(arg)) {
      const value = argv[++i];
      if (!value || value.startsWith("--")) throw new Error(`Valeur manquante pour ${arg}`);
      if (arg === "--business-approval") approval = value;
      else if (arg === "--backup") backupPath = value;
      else reportPath = value;
      continue;
    }
    throw new Error(`Option inconnue: ${arg}`);
  }
  if (apply) {
    if (approval.trim().length < 10) throw new Error("--business-approval est obligatoire en mode --apply.");
    if (!backupPath) throw new Error("--backup est obligatoire en mode --apply.");
    if (!acceptStaleReference) {
      throw new Error("--accept-stale-seal-reference est obligatoire en mode --apply (référence de sceau imprimée avant rescellement).");
    }
  }
  return { apply, approval: approval.trim(), backupPath, acceptStaleReference, suspendCheck, reportPath };
}

interface Row {
  id: string;
  code: string;
  type: string;
  status: string;
  sealHash: string | null;
  pdfKey: string | null;
  [key: string]: unknown;
}

interface PlannedPdf {
  id: string;
  code: string;
  type: string;
  status: string;
  currentSealHash: string | null;
  pdfKey: string;
  pdfHash: string;
  pdfVersion: number;
  sealedAt: Date;
  sealHash: string;
  bytes: Buffer;
  title: string;
  staleSealReference: boolean;
}

export async function main(argv = process.argv.slice(2)) {
  const options = parseArgs(argv);
  let backupSize: number | null = null;
  if (options.backupPath) {
    const backup = await stat(resolve(options.backupPath));
    if (!backup.isFile() || backup.size === 0) throw new Error(`Sauvegarde absente ou vide : ${options.backupPath}`);
    backupSize = backup.size;
  }
  const config = getSealConfigStatus();
  const secret = getSealSecret();
  if (!config.configured || !secret) throw new Error(`Clé de scellement indisponible : ${config.reason ?? "absente"}`);

  const prisma = new PrismaClient({ datasources: { db: { url: DATABASE_URL } } });
  const now = new Date();
  try {
    const rows = await prisma.attestation.findMany({
      where: { status: { in: SEALABLE }, deletedAt: null, sealHash: { not: null } },
      select: {
        id: true, code: true, type: true, status: true,
        fullName: true, email: true, gender: true, birthDate: true, birthPlace: true,
        startDate: true, endDate: true, issuedAt: true,
        location: true, instructor: true, issuingCompany: true,
        certificationHours: true, certificationMention: true, certificationObservations: true,
        certificationScore: true, stageHours: true, stageObservations: true, stageScore: true,
        sessionId: true, userId: true, formationId: true,
        sealHash: true, sealedAt: true, sealVersion: true,
        pdfKey: true, pdfHash: true, pdfVersion: true, pdfGeneratedAt: true,
        formation: { select: { name: true } },
      },
      orderBy: { code: "asc" },
    });

    const planned: PlannedPdf[] = [];
    const failures: Array<{ code: string; reason: string }> = [];
    for (const raw of rows) {
      const row = raw as Row;
      if (row.pdfKey) continue; // idempotence : déjà traité
      try {
        const payload = attestationSealPayload(row as never);
        const pdfKey = `attestations/${row.code}/v1.pdf`;
        const bytes = Buffer.from(await generateCanonicalAttestationPdf({
          ...payload,
          sealVersion: 2,
          pdfVersion: 1,
          verificationUrl: attestationVerificationUrl(APP_URL, row.code),
        }));
        if (bytes.subarray(0, 5).toString("ascii") !== "%PDF-") throw new Error("PDF invalide");
        const pdfHash = createHash("sha256").update(bytes).digest("hex");
        const title = row.type === "FORMATION" ? "ATTESTATION DE FORMATION"
          : row.type === "STAGE" ? "ATTESTATION DE STAGE"
          : "ATTESTATION DE CERTIFICATION";
        if (!bytes.includes(Buffer.from(title, "latin1"))) throw new Error(`titre incorrect : ${title}`);

        const newPayload = {
          ...payload, sealVersion: 2, pdfKey, pdfHash, pdfVersion: 1, pdfGeneratedAt: now,
        };
        const seal = sealCertificate(newPayload, secret, now);
        if (!seal) throw new Error("clé de scellement indisponible");
        if (!verifyCertificateSeal({ ...newPayload, sealHash: seal.sealHash } as never, secret).valid) {
          throw new Error("rescellement simulé invalide");
        }
        planned.push({
          id: row.id, code: row.code, type: row.type, status: row.status,
          currentSealHash: row.sealHash, pdfKey, pdfHash, pdfVersion: 1,
          sealedAt: now, sealHash: seal.sealHash, bytes, title,
          staleSealReference: seal.sealHash.slice(0, 16) !== (row.sealHash ?? "").slice(0, 16),
        });
      } catch (error) {
        failures.push({ code: row.code, reason: error instanceof Error ? error.message : String(error) });
      }
    }

    const applied: string[] = [];
    const skipped: Array<{ code: string; reason: string }> = [];
    if (options.apply) {
      const storage = getStorage();
      // Upload d'abord, hors transaction : une DB inchangée permet une reprise
      // idempotente (la même clé est réécrite sans créer de nouvelle version).
      for (const entry of planned) {
        await storage.put(entry.pdfKey, entry.bytes, "application/pdf");
      }

      const { applied: done, skipped: refused } = await prisma.$transaction(async (tx) => {
        let restoredDefinition: string | null = null;
        if (options.suspendCheck) {
          const constraints = await tx.$queryRaw<Array<{ def: string; validated: boolean }>>`
            SELECT pg_get_constraintdef(oid) AS def, convalidated AS validated
            FROM pg_constraint
            WHERE conrelid = '"Attestation"'::regclass
              AND conname = ${CHECK_NAME}
              AND contype = 'c'
          `;
          if (constraints.length !== 1) throw new Error(`Contrainte ${CHECK_NAME} introuvable : suspension refusée.`);
          restoredDefinition = `${constraints[0].def}${constraints[0].validated ? "" : " NOT VALID"}`;
          // Verrou ACCESS EXCLUSIVE jusqu'à la fin de la transaction.
          await tx.$executeRawUnsafe(`ALTER TABLE "Attestation" DROP CONSTRAINT "${CHECK_NAME}"`);
        }

        const ok: string[] = [];
        const no: Array<{ code: string; reason: string }> = [];
        for (const entry of planned) {
          const result = await tx.attestation.updateMany({
            where: {
              id: entry.id,
              sealHash: entry.currentSealHash,
              pdfKey: null,
              status: { in: SEALABLE },
              deletedAt: null,
            },
            data: {
              pdfKey: entry.pdfKey,
              pdfHash: entry.pdfHash,
              pdfVersion: entry.pdfVersion,
              pdfGeneratedAt: entry.sealedAt,
              sealHash: entry.sealHash,
              sealedAt: entry.sealedAt,
              sealVersion: CERTIFICATE_SEAL_VERSION,
            },
          });
          if (result.count !== 1) {
            no.push({ code: entry.code, reason: "ligne modifiée ou PDF déjà présent entre-temps" });
            continue;
          }
          ok.push(entry.code);
        }

        if (restoredDefinition) {
          await tx.$executeRawUnsafe(
            `ALTER TABLE "Attestation" ADD CONSTRAINT "${CHECK_NAME}" ${restoredDefinition}`,
          );
        }
        return { applied: ok, skipped: no };
      });
      applied.push(...done);
      skipped.push(...refused);
    }

    const report = {
      generatedAt: now.toISOString(),
      dryRun: !options.apply,
      database: DATABASE_URL.replace(/\/\/[^@]*@/, "//***@"),
      appUrl: APP_URL,
      storage: { driver: process.env.STORAGE_DRIVER ?? "(non configuré)", bucket: process.env.S3_BUCKET ?? "(non configuré)" },
      approval: options.apply ? options.approval : null,
      backup: options.backupPath ? { path: options.backupPath, sizeBytes: backupSize } : null,
      staleSealReferenceAccepted: options.acceptStaleReference,
      constraintSuspendedAndRestored: options.suspendCheck ? CHECK_NAME : null,
      plan: {
        candidates: rows.length,
        planned: planned.length,
        failures,
        writesPerformed: options.apply ? applied.length : 0,
      },
      // Aucune empreinte, aucun contenu PDF : codes et métadonnées seulement.
      codes: planned.map(({ code, type, title, pdfKey, pdfVersion, staleSealReference }) => ({
        code, type, title, pdfKey, pdfVersion, staleSealReference,
      })),
      applied,
      skipped,
    };

    const absolute = resolve(options.reportPath);
    await mkdir(dirname(absolute), { recursive: true });
    await writeFile(absolute, `${JSON.stringify(report, null, 2)}\n`, { encoding: "utf8", flag: "w" });

    console.log(`${report.dryRun ? "Dry-run" : "Application"} PDF : ${planned.length} plans, ${failures.length} échecs, ${applied.length} écritures.`);
    console.log(`Rapport : ${options.reportPath}`);
    return report;
  } finally {
    await prisma.$disconnect();
  }
}

if (process.argv[1]?.endsWith("apply-pdf-backfill.ts")) {
  main().catch((error: unknown) => {
    console.error("[APPLY_PDF_ERROR]", error instanceof Error ? error.message : String(error));
    process.exitCode = 1;
  });
}
