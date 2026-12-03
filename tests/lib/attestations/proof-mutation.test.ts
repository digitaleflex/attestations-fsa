import { vi, describe, it, expect, beforeEach, afterEach } from "vitest";

const db = vi.hoisted(() => ({
  attestationFindFirst: vi.fn(),
  attestationUpdateMany: vi.fn(),
  txFindFirst: vi.fn(),
  txUpdateMany: vi.fn(),
}));
const pdf = vi.hoisted(() => ({ generateOfficialPdf: vi.fn() }));
const seal = vi.hoisted(() => ({ sealCertificate: vi.fn() }));

vi.mock("@/lib/prisma", () => ({
  prisma: {
    attestation: {
      findFirst: db.attestationFindFirst,
      updateMany: db.attestationUpdateMany,
    },
  },
}));

vi.mock("@/lib/attestations/pdf", () => ({
  generateOfficialPdf: pdf.generateOfficialPdf,
}));

vi.mock("@/lib/crypto/seal", () => ({
  sealCertificate: seal.sealCertificate,
}));

import {
  applyProofMutation,
  PROOF_IMMUTABLE_FIELDS,
  ProofMutationError,
} from "../../../lib/attestations/proof-mutation";

const NOW = new Date("2026-12-03T10:00:00Z");
const OLD_SEAL = "old-seal";
const NEW_SEAL = "new-seal";
const OLD_KEY = "attestations/FSA-2026-M12-00001-abcde/v1.pdf";
const NEW_KEY = "attestations/FSA-2026-M12-00001-abcde/v2.pdf";

function makeRow(overrides: Record<string, unknown> = {}) {
  return {
    id: "att-1",
    code: "FSA-2026-M12-00001-abcde",
    type: "CERTIFICATION",
    status: "VALIDATED",
    sessionId: "session-1",
    userId: "user-1",
    formationId: "formation-1",
    fullName: "Alice",
    email: "alice@example.test",
    gender: "F",
    birthDate: new Date("2000-01-01"),
    birthPlace: "Cotonou",
    startDate: new Date("2026-09-01"),
    endDate: new Date("2026-09-20"),
    issuedAt: new Date("2026-09-20T12:00:00Z"),
    location: "En ligne (Plateforme FSA)",
    instructor: "Direction Technique FSA",
    issuingCompany: "FSA",
    certificationHours: null,
    certificationMention: "TRES_BIEN",
    certificationObservations: null,
    certificationScore: 80,
    stageHours: null,
    stageObservations: null,
    stageScore: 15,
    pdfKey: OLD_KEY,
    pdfHash: "a".repeat(64),
    pdfVersion: 1,
    pdfGeneratedAt: new Date("2026-09-20T12:00:00Z"),
    sealHash: OLD_SEAL,
    sealedAt: new Date("2026-09-20T12:00:00Z"),
    sealVersion: 2,
    deletedAt: null,
    formation: { name: "Pisciculture" },
    ...overrides,
  } as never;
}

beforeEach(() => {
  vi.clearAllMocks();
  vi.stubEnv("CERT_SEAL_SECRET", "proof-test-secret-0123456789abcdef");
  db.attestationFindFirst.mockResolvedValue(makeRow() as never);
  db.attestationUpdateMany.mockResolvedValue({ count: 1 } as never);
  pdf.generateOfficialPdf.mockResolvedValue({
    pdfKey: NEW_KEY,
    pdfHash: "b".repeat(64),
    pdfVersion: 2,
    pdfGeneratedAt: NOW,
  });
  seal.sealCertificate.mockReturnValue({
    sealHash: NEW_SEAL,
    sealedAt: NOW,
    sealVersion: 2,
  });
});

afterEach(() => {
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

describe("applyProofMutation — valeur probante (#F1/#F2/#F6)", () => {
  it.each(PROOF_IMMUTABLE_FIELDS)("refuse le champ immuable %s sans aucune écriture", async (field) => {
    await expect(
      applyProofMutation({ attestationId: "att-1", patch: { [field]: "intrus" } }),
    ).rejects.toMatchObject({
      name: "ProofMutationError",
      code: "IMMUTABLE_FIELD",
    });
    expect(db.attestationFindFirst).not.toHaveBeenCalled();
    expect(db.attestationUpdateMany).not.toHaveBeenCalled();
  });

  it("ligne absente → NOT_FOUND, aucune écriture", async () => {
    db.attestationFindFirst.mockResolvedValue(null as never);
    await expect(
      applyProofMutation({ attestationId: "att-1", patch: { fullName: "Bob" } }),
    ).rejects.toMatchObject({ code: "NOT_FOUND" });
    expect(db.attestationUpdateMany).not.toHaveBeenCalled();
  });

  it("ligne soft-deletée → NOT_FOUND, aucune écriture", async () => {
    db.attestationFindFirst.mockResolvedValue(null as never);
    await expect(
      applyProofMutation({ attestationId: "att-1", patch: { status: "VALIDATED" } }),
    ).rejects.toMatchObject({ code: "NOT_FOUND" });
    expect(db.attestationFindFirst).toHaveBeenCalledWith({
      where: { id: "att-1", deletedAt: null },
      include: { formation: { select: { name: true } } },
    });
    expect(db.attestationUpdateMany).not.toHaveBeenCalled();
  });

  it("mutation v2 : PDF régénéré puis rescellement et écriture conditionnelle", async () => {
    const result = await applyProofMutation({
      attestationId: "att-1",
      patch: { certificationScore: 85, certificationMention: "EXCELLENCE" },
      now: NOW,
    });

    expect(pdf.generateOfficialPdf).toHaveBeenCalledWith(
      expect.objectContaining({
        code: "FSA-2026-M12-00001-abcde",
        sealVersion: 2,
        formationName: "Pisciculture",
        certificationScore: 85,
        certificationMention: "EXCELLENCE",
      }),
      1, // version PDF précédente
      { now: NOW },
    );
    // L'ancien sealHash reste dans la charge (canonicalizeV2 ne le hache pas),
    // mais les nouvelles preuves PDF entrent bien dans le scellement.
    expect(seal.sealCertificate).toHaveBeenCalledWith(
      expect.objectContaining({
        sealHash: OLD_SEAL,
        sealVersion: 2,
        certificationScore: 85,
        pdfKey: NEW_KEY,
        pdfHash: "b".repeat(64),
        pdfVersion: 2,
        pdfGeneratedAt: NOW,
      }),
    );
    expect(db.attestationUpdateMany).toHaveBeenCalledWith({
      where: { id: "att-1", deletedAt: null, sealHash: OLD_SEAL },
      data: expect.objectContaining({
        certificationScore: 85,
        certificationMention: "EXCELLENCE",
        sealHash: NEW_SEAL,
        sealedAt: NOW,
        sealVersion: 2,
        pdfKey: NEW_KEY,
        pdfHash: "b".repeat(64),
        pdfVersion: 2,
        pdfGeneratedAt: NOW,
        pdfUrl: null,
      }),
    });
    expect(result).toEqual({
      id: "att-1",
      resealed: true,
      pdfRegenerated: true,
      sealHash: NEW_SEAL,
      pdfKey: NEW_KEY,
      pdfVersion: 2,
      status: "VALIDATED",
    });
  });

  it("count === 0 → CONCURRENT_MUTATION (révocation concurrente non écrasée)", async () => {
    db.attestationUpdateMany.mockResolvedValue({ count: 0 } as never);
    await expect(
      applyProofMutation({ attestationId: "att-1", patch: { status: "CLAIMED" } }),
    ).rejects.toMatchObject({ code: "CONCURRENT_MUTATION" });
  });

  it("sceau indisponible → SEAL_UNAVAILABLE, aucune écriture", async () => {
    seal.sealCertificate.mockReturnValue(null);
    await expect(
      applyProofMutation({ attestationId: "att-1", patch: { fullName: "Bob" } }),
    ).rejects.toMatchObject({ code: "SEAL_UNAVAILABLE" });
    expect(db.attestationUpdateMany).not.toHaveBeenCalled();
  });

  it("regeneratePdf:false → aucun PDF mais rescellement avec les preuves existantes", async () => {
    const result = await applyProofMutation({
      attestationId: "att-1",
      patch: { status: "CLAIMED" },
      regeneratePdf: false,
      now: NOW,
    });

    expect(pdf.generateOfficialPdf).not.toHaveBeenCalled();
    expect(seal.sealCertificate).toHaveBeenCalledWith(
      expect.objectContaining({
        status: "CLAIMED",
        sealVersion: 2,
        pdfKey: OLD_KEY,
        pdfHash: "a".repeat(64),
        pdfVersion: 1,
      }),
    );
    expect(db.attestationUpdateMany).toHaveBeenCalledWith({
      where: { id: "att-1", deletedAt: null, sealHash: OLD_SEAL },
      data: expect.objectContaining({
        status: "CLAIMED",
        sealHash: NEW_SEAL,
        sealedAt: NOW,
        sealVersion: 2,
        pdfUrl: null,
      }),
    });
    expect(result).toEqual({
      id: "att-1",
      resealed: true,
      pdfRegenerated: false,
      sealHash: NEW_SEAL,
      pdfKey: OLD_KEY,
      pdfVersion: 1,
      status: "CLAIMED",
    });
  });

  it("tx fourni → lit et écrit dans la transaction, pas sur le client global", async () => {
    db.txFindFirst.mockResolvedValue(makeRow() as never);
    db.txUpdateMany.mockResolvedValue({ count: 1 } as never);
    const tx = {
      attestation: { findFirst: db.txFindFirst, updateMany: db.txUpdateMany },
    } as never;

    await applyProofMutation({ attestationId: "att-1", patch: { fullName: "Bob" }, regeneratePdf: false }, tx);

    expect(db.txFindFirst).toHaveBeenCalledOnce();
    expect(db.txUpdateMany).toHaveBeenCalledOnce();
    expect(db.attestationFindFirst).not.toHaveBeenCalled();
    expect(db.attestationUpdateMany).not.toHaveBeenCalled();
  });

  it("ProofMutationError porte le bon nom et est une Error", async () => {
    db.attestationFindFirst.mockResolvedValue(null as never);
    const error = await applyProofMutation({
      attestationId: "att-1",
      patch: { fullName: "Bob" },
    }).catch((caught: unknown) => caught);
    expect(error).toBeInstanceOf(Error);
    expect(error).toBeInstanceOf(ProofMutationError);
    expect((error as ProofMutationError).name).toBe("ProofMutationError");
  });
});
