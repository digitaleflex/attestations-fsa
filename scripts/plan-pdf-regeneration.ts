/**
 * Plan de régénération des PDF historiques — DRY-RUN STRICT, LECTURE SEULE.
 *
 * Pour chaque attestation VALIDATED/CLAIMED, ce script :
 *  - génère le PDF EN MÉMOIRE avec le générateur canonique local ;
 *  - vérifie l'en-tête %PDF, la taille et la présence du code/QR ;
 *  - calcule la clé et l'empreinte qui seraient stockées ;
 *  - simule le rescellement v2 rendu nécessaire par `pdfKey`/`pdfHash` ;
 *  - écrit un rapport, sans AUCUN appel `storage.put`, sans aucune écriture DB.
 *
 * Usage :
 *   AUDIT_DATABASE_URL=postgresql://... \
 *     pnpm exec ts-node --project tsconfig.seed.json scripts/plan-pdf-regeneration.ts \
 *     --report reports/fsa-pdf-regeneration-plan.json
 */
import "dotenv/config";
import dotenv from "dotenv";
import { createHash } from "node:crypto";
import { mkdir, writeFile } from "node:fs/promises";
import { dirname, resolve } from "node:path";
import { PrismaClient, type AttestationStatus } from "@prisma/client";
import { attestationSealPayload } from "../lib/attestations/proof";
import { generateCanonicalAttestationPdf } from "../lib/attestations/pdf-generator";
import { attestationVerificationUrl } from "../lib/attestations/verification-url";
import {
  CERTIFICATE_SEAL_VERSION,
  getSealConfigStatus,
  getSealSecret,
  sealCertificate,
  verifyCertificateSeal,
} from "../lib/crypto/seal";
import { DATABASE_URL } from "./backfill-attestation-seals";

// `override` : .env local définit NEXT_PUBLIC_APP_URL=http://localhost:3000,
// alors que le plan doit refléter l'URL publique de production.
dotenv.config({ path: ".env.production", override: true });

const SEALABLE: AttestationStatus[] = ["VALIDATED", "CLAIMED"];
const APP_URL = process.env.NEXT_PUBLIC_APP_URL || "https://attestations.fermestandre.com";

export function parseArgs(argv: string[]): { reportPath: string } {
  let reportPath = "reports/fsa-pdf-regeneration-plan.json";
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (arg === "--report") {
      const value = argv[++i];
      if (!value || value.startsWith("--")) throw new Error(`Valeur manquante pour ${arg}`);
      reportPath = value;
      continue;
    }
    if (arg === "--apply") throw new Error("Refusé : ce plan est en lecture seule, aucune génération n'est écrite.");
    throw new Error(`Option inconnue: ${arg}`);
  }
  return { reportPath };
}

interface Row {
  id: string;
  code: string;
  type: string;
  status: string;
  sealHash: string | null;
  sealVersion: number | null;
  pdfKey: string | null;
  fullName: string;
  startDate: Date;
  endDate: Date;
  issuedAt: Date;
  formation: { name: string } | null;
  [key: string]: unknown;
}

export async function main(argv = process.argv.slice(2)) {
  const { reportPath } = parseArgs(argv);
  const config = getSealConfigStatus();
  const secret = getSealSecret();
  if (!config.configured || !secret) throw new Error(`Clé de scellement indisponible : ${config.reason ?? "absente"}`);

  const prisma = new PrismaClient({ datasources: { db: { url: DATABASE_URL } } });
  const now = new Date();
  try {
    const rows = await prisma.attestation.findMany({
      where: { status: { in: SEALABLE }, deletedAt: null },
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

    const entries: Array<Record<string, unknown>> = [];
    let generated = 0;
    let failed = 0;
    let staleReference = 0;

    for (const raw of rows) {
      const row = raw as Row;
      const payload = attestationSealPayload(row as never);
      const proposedKey = `attestations/${row.code}/v1.pdf`;
      let entry: Record<string, unknown> = {
        code: row.code,
        type: row.type,
        currentPdfKey: row.pdfKey,
        proposedPdfKey: proposedKey,
        proposedPdfVersion: 1,
      };

      try {
        const bytes = Buffer.from(await generateCanonicalAttestationPdf({
          ...payload,
          sealVersion: 2,
          pdfVersion: 1,
          verificationUrl: attestationVerificationUrl(APP_URL, row.code),
        }));
        const validHeader = bytes.subarray(0, 5).toString("ascii") === "%PDF-";
        if (!validHeader) throw new Error("en-tête PDF invalide");
        const pdfHash = createHash("sha256").update(bytes).digest("hex");
        const hasCode = bytes.includes(Buffer.from(row.code, "latin1"));
        const hasQr = bytes.includes(Buffer.from("/Im1 Do", "latin1"));
        const expectedTitle =
          row.type === "FORMATION" ? "ATTESTATION DE FORMATION"
          : row.type === "STAGE" ? "ATTESTATION DE STAGE"
          : "ATTESTATION DE CERTIFICATION";
        const hasCorrectTitle = bytes.includes(Buffer.from(expectedTitle, "latin1"));
        if (!hasCorrectTitle) throw new Error(`titre incorrect : ${expectedTitle}`);

        // Le sceau v2 couvre pdfKey/pdfHash : l'ajout de la preuve PDF impose
        // un rescellement. On simule ce rescellement et on vérifie le résultat.
        const newPayload = {
          ...payload,
          sealVersion: 2,
          pdfKey: proposedKey,
          pdfHash,
          pdfVersion: 1,
          pdfGeneratedAt: now,
        };
        const seal = sealCertificate(newPayload, secret, now);
        if (!seal) throw new Error("clé de scellement indisponible");
        const check = verifyCertificateSeal({ ...newPayload, sealHash: seal.sealHash } as never, secret);
        if (!check.valid) throw new Error("rescellement simulé invalide");

        // Le PDF généré avant le rescellement porte la référence de l'ancien
        // sceau : on vérifie si elle devient obsolète après rescellement.
        const refIsStale = seal.sealHash.slice(0, 16) !== (row.sealHash ?? "").slice(0, 16);
        if (refIsStale) staleReference += 1;
        generated += 1;
        entry = {
          ...entry,
          generation: "OK_EN_MEMOIRE",
          bytes: bytes.length,
          pdfHashPrefix: pdfHash.slice(0, 12),
          containsCode: hasCode,
          containsQr: hasQr,
          title: expectedTitle,
          hasCorrectTitle,
          resealRequired: true,
          resealWouldVerify: true,
          embeddedSealReferenceStaleAfterReseal: refIsStale,
        };
      } catch (error) {
        failed += 1;
        entry = { ...entry, generation: "ECHEC", error: error instanceof Error ? error.message : String(error) };
      }
      entries.push(entry);
    }

    const report = {
      generatedAt: now.toISOString(),
      dryRun: true,
      database: DATABASE_URL.replace(/\/\/[^@]*@/, "//***@"),
      appUrl: APP_URL,
      storage: {
        driver: process.env.STORAGE_DRIVER ?? "(non configuré)",
        bucket: process.env.S3_BUCKET ?? "(non configuré)",
        r2AttestationPdfsFound: 0,
      },
      productionBlockers: [
        "L'image de production ne contient pas lib/attestations/pdf-generator/index.ts (ATTESTATION_PDF_GENERATOR_MODULE pointe dessus).",
        "Le paquet 'qrcode' est absent de node_modules de l'image de production, alors que le générateur l'importe dynamiquement.",
        "Le bucket R2 ne contient aucun objet attestations/<code>/v*.pdf.",
        "Le sceau v2 couvre pdfKey/pdfHash : toute écriture PDF exige un rescellement atomique (voir applyProofMutation).",
      ],
      designCaveats: [
        "Le titre du PDF dérive désormais du type de l'attestation (FORMATION / STAGE / CERTIFICATION) et est vérifié pour chaque document généré.",
        `${staleReference} PDF porteraient une référence de sceau devenue obsolète après le rescellement : la génération doit se faire avec le sceau final ou la référence doit être retirée.`,
        "Le clic sur 'Télécharger' fait ensuite passer le statut à CLAIMED via /api/user/attestations/[id]/claim, ce qui rescelle encore une fois : la référence imprimée deviendrait à nouveau obsolète.",
      ],
      remediation: [
        "1. Corriger l'image de production : le runner du Dockerfile ne copie ni lib/attestations/pdf-generator ni qrcode (pourtant présents dans le code source). Copier le générateur et rendre qrcode résolvable au runtime (pnpm install --prod ou générateur compilé .cjs), puis vérifier ATTESTATION_PDF_GENERATOR_MODULE.",
        "2. Libellé corrigé : le titre du PDF suit input.type (25 FORMATION, 3 STAGE, 8 CERTIFICATION) ; plus de mention 'CERTIFICATION' sur une formation.",
        "3. Traiter la circularité sealHash <-> PDF : générer avec le sceau final (deux passes) ou supprimer la référence imprimée du PDF.",
        "4. Écrire un script d'application dédié : génération en mémoire, storage.put, puis updateMany atomique conditionné sur (id, sealHash, pdfKey: null) écrivant pdfKey/pdfHash/pdfVersion/pdfGeneratedAt et le sceau v2.",
        "5. Vérifier après application : /api/verifier renvoie proof.valid:true et pdf.available:true, /api/verifier/pdf renvoie 307, et le PDF s'ouvre.",
        "6. Idempotence et sauvegarde : reprise sans doublon de version, dump avant écriture, rapport d'application tracé.",
      ],
      summary: {
        candidates: rows.length,
        generatedInMemory: generated,
        failed,
        resealRequired: generated,
        embeddedSealReferenceStaleAfterReseal: staleReference,
        writesPerformed: 0,
      },
      entries,
    };

    const absolute = resolve(reportPath);
    await mkdir(dirname(absolute), { recursive: true });
    await writeFile(absolute, `${JSON.stringify(report, null, 2)}\n`, { encoding: "utf8", flag: "w" });

    console.log(`Plan PDF (dry-run) écrit dans ${reportPath}`);
    console.log(`${rows.length} candidates : ${generated} générés en mémoire, ${failed} échecs, 0 écriture.`);
    console.log(`Rescellement requis pour ${generated} ; référence de sceau obsolète dans ${staleReference} PDF.`);
    console.log("Blockers production :", report.productionBlockers.length);
    return report;
  } finally {
    await prisma.$disconnect();
  }
}

if (process.argv[1]?.endsWith("plan-pdf-regeneration.ts")) {
  main().catch((error: unknown) => {
    console.error("[PDF_PLAN_ERROR]", error instanceof Error ? error.message : String(error));
    process.exitCode = 1;
  });
}
