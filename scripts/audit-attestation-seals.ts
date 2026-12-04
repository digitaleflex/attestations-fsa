/**
 * Audit LECTURE SEULE de tous les codes d'attestation : rejoue exactement la
 * logique de `/api/verifier` (whitelist de statuts + recalcul du sceau) sans
 * appeler l'endpoint public, donc sans rate limit et sans toucher aux données.
 *
 * Usage (la clé de scellement vient de .env.production, la base peut être
 * surchargée avec AUDIT_DATABASE_URL pour auditer la production depuis un
 * environnement de développement) :
 *
 *   AUDIT_DATABASE_URL=postgresql://... \
 *     pnpm exec ts-node --project tsconfig.seed.json scripts/audit-attestation-seals.ts
 *
 * Aucune écriture, aucun secret affiché.
 */
import "dotenv/config";
import dotenv from "dotenv";
import { PrismaClient, type AttestationStatus } from "@prisma/client";
import { getSealConfigStatus, verifyCertificateSeal } from "../lib/crypto/seal";
import { attestationSealPayload } from "../lib/attestations/proof";

dotenv.config({ path: ".env.production" });

const DATABASE_URL = process.env.AUDIT_DATABASE_URL || process.env.DATABASE_URL || "";
const PUBLIC_STATUSES: AttestationStatus[] = ["VALIDATED", "CLAIMED", "REJECTED", "REVOKED"];

const SEAL_FIELDS = {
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

type Verdict = "_VALIDE" | "_SCEAU_INVALIDE" | "_REVOCATION";

interface Row {
  code: string;
  status: string;
  sealVersion: number | null;
  sealedAt: Date | null;
  deletedAt: Date | null;
  pdfKey: string | null;
  [key: string]: unknown;
}

async function main() {
  const config = getSealConfigStatus();
  console.log(`Clé de scellement : ${config.configured ? "configurée" : `ABSENTE (${config.reason ?? "?"})`}`);
  console.log(`Base : ${DATABASE_URL.replace(/\/\/[^@]*@/, "//***@")}`);
  console.log("");

  const prisma = new PrismaClient({ datasources: { db: { url: DATABASE_URL } } });
  try {
    const attestations = await prisma.attestation.findMany({
      where: { status: { in: PUBLIC_STATUSES } },
      select: { ...SEAL_FIELDS, deletedAt: true },
      orderBy: { code: "asc" },
    });

    const summary: Record<Verdict, number> = { _VALIDE: 0, _SCEAU_INVALIDE: 0, _REVOCATION: 0 };
    const downloads: Record<string, number> = {};
    const problems: Array<{ code: string; status: string; reason: string; version: number | null }> = [];

    console.log("CODE\tSTATUT\tVERDICT_PUBLIC\tTELECHARGEMENT_PDF\tMOTIF");
    for (const raw of attestations) {
      const a = raw as unknown as Row;
      const seal = a.deletedAt || a.status === "REJECTED" || a.status === "REVOKED"
        ? null
        : verifyCertificateSeal(attestationSealPayload(a as never));
      let verdict: Verdict;
      let motive: string;

      if (a.deletedAt) {
        verdict = "_SCEAU_INVALIDE";
        motive = "suppression logique (404 public)";
      } else if (a.status === "REJECTED" || a.status === "REVOKED") {
        verdict = "_REVOCATION";
        motive = a.status === "REVOKED" ? "attestation révoquée" : "attestation rejetée";
      } else if (seal?.sealed && seal.valid) {
        verdict = "_VALIDE";
        motive = `sceau v${seal.sealVersion} vérifié`;
      } else {
        verdict = "_SCEAU_INVALIDE";
        motive = seal?.reason ?? "sceau invalide";
      }

      // Mêmes conditions que /api/verifier/pdf : statut, sceau, puis pdfKey.
      const download =
        a.status !== "VALIDATED" && a.status !== "CLAIMED"
          ? "404_PDF_NON_DISPONIBLE"
          : !seal?.valid || !a.pdfKey
            ? "409_PDF_NON_PROBANT"
            : "307_URL_SIGNEE_60S";
      downloads[download] = (downloads[download] ?? 0) + 1;

      summary[verdict] += 1;
      if (verdict !== "_VALIDE") {
        problems.push({ code: a.code, status: a.status, reason: motive, version: a.sealVersion });
      }
      console.log(`${a.code}\t${a.status}\t${verdict}\t${download}\t${motive}`);
    }

    console.log("");
    console.log(`TOTAL : ${attestations.length} codes testés`);
    console.log(`  valides            : ${summary._VALIDE}`);
    console.log(`  sceau invalide     : ${summary._SCEAU_INVALIDE}`);
    console.log(`  révoqués/rejetés   : ${summary._REVOCATION}`);
    console.log("  téléchargement PDF :", JSON.stringify(downloads));
    console.log("");
    console.log("Codes posant problème :");
    for (const p of problems) {
      console.log(`  - ${p.code} [${p.status}] : ${p.reason} (sealVersion=${p.version ?? "null"})`);
    }
  } finally {
    await prisma.$disconnect();
  }
}

main().catch((error: unknown) => {
  console.error("[AUDIT_SEALS_ERROR]", error instanceof Error ? error.message : String(error));
  process.exitCode = 1;
});
