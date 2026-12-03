import { vi, describe, it, expect, beforeEach } from "vitest";
import { NextResponse } from "next/server";
import { sealCertificate } from "@/lib/crypto/seal";
import { attestationSealPayload } from "@/lib/attestations/proof";

const SEAL_SECRET = "verifier-test-secret-0123456789abcdef";

function sealedAttestation() {
  const endDate = new Date("2026-01-02");
  const base = {
    id: "a1",
    code: "FSA-2026-M01-00001-abcde",
    fullName: "Alice",
    type: "CERTIFICATION",
    status: "VALIDATED",
    certificationScore: 88,
    certificationMention: "TRES_BIEN",
    stageScore: 90,
    issuedAt: new Date("2026-01-02"),
    startDate: new Date("2026-01-01"),
    endDate,
    location: "En ligne",
    instructor: "FSA",
    formation: { name: "Pisciculture", category: "AGRICULTURE" },
  };
  // La production émet désormais en v2 : la fixture doit porter le même
  // snapshot que `issue.ts` (via `attestationSealPayload`), sinon un test
  // « vert » ne prouverait que la compatibilité historique v1.
  const seal = sealCertificate(
    attestationSealPayload({ ...base, sealVersion: 2 }),
    SEAL_SECRET,
  )!;
  return {
    ...base,
    ...seal,
  };
}

const db = vi.hoisted(() => ({
  attestationFindFirst: vi.fn(),
  applyRateLimit: vi.fn(),
}));

vi.mock("@/lib/prisma", () => ({
  prisma: { attestation: { findFirst: db.attestationFindFirst } },
}));

vi.mock("@/lib/rate-limit", () => ({
  applyRateLimit: db.applyRateLimit,
}));

vi.mock("@/lib/sanitization", () => ({
  sanitizeInput: (value: string) => value,
}));

import { GET } from "../../app/api/verifier/route";

function req(code?: string) {
  const url = code
    ? `http://localhost/api/verifier?code=${encodeURIComponent(code)}`
    : "http://localhost/api/verifier";
  return new Request(url);
}

beforeEach(() => {
  vi.clearAllMocks();
  process.env.CERT_SEAL_SECRET = SEAL_SECRET;
  db.applyRateLimit.mockResolvedValue({ allowed: true } as never);
});

describe("GET /api/verifier", () => {
  it("400 si le code est absent ou trop court", async () => {
    const missing = await GET(req());
    expect(missing.status).toBe(400);

    const tooShort = await GET(req("abc"));
    expect(tooShort.status).toBe(400);

    // Même borne haute que le formulaire `/verifier` (max 50) : au-delà,
    // l'API ne doit pas tenter de recherche en base.
    const tooLong = await GET(req("a".repeat(51)));
    expect(tooLong.status).toBe(400);
    expect(db.attestationFindFirst).not.toHaveBeenCalled();
  });

  it("404 si aucun certificat ne correspond", async () => {
    db.attestationFindFirst.mockResolvedValue(null as never);
    const res = await GET(req("FSA-2026-M01-00001-abcde"));
    expect(res.status).toBe(404);
  });

  it("interroge aussi le statut REJECTED, sinon `revoked` mentirait (#224)", async () => {
    db.attestationFindFirst.mockResolvedValue(null as never);
    await GET(req("FSA-2026-M01-00001-abcde"));

    expect(db.attestationFindFirst).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({
          status: { in: expect.arrayContaining(["REJECTED"]) },
        }),
      }),
    );
  });

  it("déclare explicitement la révocation d'une attestation REJECTED (#224)", async () => {
    db.attestationFindFirst.mockResolvedValue({
      id: "a2",
      code: "FSA-2026-M01-00002-abcde",
      fullName: "Bob",
      type: "CERTIFICATION",
      status: "REJECTED",
      certificationScore: null,
      stageScore: null,
      certificationMention: null,
      sealHash: null,
      sealedAt: null,
      issuedAt: new Date("2026-02-01"),
      startDate: new Date("2026-01-01"),
      endDate: new Date("2026-02-01"),
      location: "En ligne",
      instructor: "FSA",
      formation: { name: "Pisciculture", category: "AGRICULTURE" },
    } as never);

    const res = await GET(req("FSA-2026-M01-00002-abcde"));
    // Le certificat existe : on ne renvoie PAS un 404 « introuvable ».
    expect(res.status).toBe(200);

    const body = await res.json();
    expect(body.attestation.status).toBe("REJECTED");
    expect(body.attestation.proof.revoked).toBe(true);
    expect(body.attestation.proof.valid).toBe(false);
    expect(typeof body.attestation.proof.reason).toBe("string");
    expect(body.attestation.proof.reason.length).toBeGreaterThan(0);
    // Divulgation minimale : pas de données personnelles d'un titulaire rejeté.
    expect(body.attestation.fullName).toBeUndefined();
  });

  it("200 et mappe certificationScore -> score quand trouvé", async () => {
    db.attestationFindFirst.mockResolvedValue({
      id: "a1",
      code: "FSA-2026-M01-00001-abcde",
      fullName: "Alice",
      type: "CERTIFICATION",
      status: "VALIDATED",
      certificationScore: 88,
      stageScore: 90,
      issuedAt: new Date("2026-01-02"),
      startDate: new Date("2026-01-01"),
      endDate: new Date("2026-01-02"),
      location: "En ligne",
      instructor: "FSA",
      formation: { name: "Pisciculture", category: "AGRICULTURE" },
    } as never);

    const res = await GET(req("FSA-2026-M01-00001-abcde"));
    expect(res.status).toBe(200);

    const body = await res.json();
    expect(body.attestation.score).toBe(88);
    expect(body.attestation.code).toBe("FSA-2026-M01-00001-abcde");
  });

  it("mappe stageScore -> score lorsque le certificat n'a pas de score de certification", async () => {
    db.attestationFindFirst.mockResolvedValue({
      id: "a3",
      code: "FSA-2026-M01-00003-abcde",
      fullName: "Chloé",
      type: "STAGE",
      status: "VALIDATED",
      certificationScore: null,
      stageScore: 91,
      certificationMention: null,
      sealHash: null,
      sealedAt: null,
      issuedAt: new Date("2026-02-01"),
      startDate: new Date("2026-01-01"),
      endDate: new Date("2026-02-01"),
      location: "En ligne",
      instructor: "FSA",
      formation: { name: "Pisciculture", category: "AGRICULTURE" },
    } as never);

    const res = await GET(req("FSA-2026-M01-00003-abcde"));
    expect(res.status).toBe(200);
    expect((await res.json()).attestation.score).toBe(91);
  });

  it("expose une preuve de scellement valide (#155)", async () => {
    db.attestationFindFirst.mockResolvedValue(sealedAttestation() as never);

    const res = await GET(req("FSA-2026-M01-00001-abcde"));
    expect(res.status).toBe(200);

    const body = await res.json();
    expect(body.attestation.proof.sealed).toBe(true);
    expect(body.attestation.proof.valid).toBe(true);
    expect(body.attestation.proof.algorithm).toBe("HMAC-SHA256");
    expect(body.attestation.proof.sealVersion).toBe(2);
    expect(body.attestation.proof.revoked).toBe(false);
    expect(typeof body.attestation.proof.checkedAt).toBe("string");
  });

  it("signale une preuve invalide si le certificat a été retouché (#155)", async () => {
    // Le score en base a changé mais l'empreinte d'origine est conservée.
    db.attestationFindFirst.mockResolvedValue({
      ...sealedAttestation(),
      certificationScore: 100,
    } as never);

    const res = await GET(req("FSA-2026-M01-00001-abcde"));
    expect(res.status).toBe(200);

    const body = await res.json();
    expect(body.attestation.proof.sealed).toBe(true);
    expect(body.attestation.proof.valid).toBe(false);
  });

  it("v2 : une altération d'un champ hors snapshot v1 invalide la preuve", async () => {
    // `sessionId` n'existe pas dans la charge v1 : si la fixture retombait en
    // v1, cette altération serait invisible et le test resterait vert à tort.
    db.attestationFindFirst.mockResolvedValue({
      ...sealedAttestation(),
      sessionId: "session-injectee",
    } as never);

    const res = await GET(req("FSA-2026-M01-00001-abcde"));
    const body = await res.json();
    expect(body.attestation.proof.sealed).toBe(true);
    expect(body.attestation.proof.valid).toBe(false);
    expect(body.attestation.proof.sealVersion).toBe(2);
  });

  it("expose pdfKey indirectement et les métadonnées du PDF canonique", async () => {
    const row = {
      ...sealedAttestation(),
      sealVersion: 2,
      pdfKey: "attestations/FSA-2026-M01-00001-abcde/v1.pdf",
      pdfHash: "b".repeat(64),
      pdfVersion: 1,
      pdfGeneratedAt: new Date("2026-01-03T00:00:00Z"),
    };
    const payload = attestationSealPayload(row);
    const seal = sealCertificate(payload, SEAL_SECRET)!;
    db.attestationFindFirst.mockResolvedValue({
      ...row,
      ...seal,
      issuedAt: new Date("2026-01-02T00:00:00Z"),
    } as never);

    const res = await GET(req(row.code));
    const body = await res.json();
    expect(body.attestation.proof.valid).toBe(true);
    expect(body.attestation.proof.sealVersion).toBe(2);
    expect(body.attestation.proof.pdf).toMatchObject({
      available: true,
      version: 1,
      hash: "b".repeat(64),
    });
    expect(JSON.stringify(body)).not.toContain("X-Amz-Signature");
  });

  it("respecte le rate limiting (renvoie la réponse 429)", async () => {
    db.applyRateLimit.mockResolvedValue({
      allowed: false,
      response: NextResponse.json(
        { error: "Trop de requêtes" },
        { status: 429 },
      ),
    } as never);

    const res = await GET(req("FSA-2026-M01-00001-abcde"));
    expect(res.status).toBe(429);
    expect(db.attestationFindFirst).not.toHaveBeenCalled();
  });
});
