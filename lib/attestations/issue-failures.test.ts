// #476 — les quatre scénarios d'échec doivent produire une RAISON stable,
// pas seulement un message libre que l'appelant devrait analyser.
import { vi, describe, it, expect, beforeEach, afterEach } from "vitest";

const mocks = vi.hoisted(() => ({
  sessionFindUnique: vi.fn(),
  formationFindFirst: vi.fn(),
  attestationFindFirst: vi.fn(),
  attestationCount: vi.fn(),
  attestationCreate: vi.fn(),
  attestationUpdate: vi.fn(),
  createNotification: vi.fn(),
}));

vi.mock("@/lib/prisma", () => ({
  prisma: {
    $queryRaw: async () => [{ nextval: BigInt(1) }],
    user: { findUnique: async () => null },
    examSession: { findUnique: mocks.sessionFindUnique },
    formation: { findFirst: mocks.formationFindFirst },
    attestation: {
      findFirst: mocks.attestationFindFirst,
      count: mocks.attestationCount,
      create: mocks.attestationCreate,
      update: mocks.attestationUpdate,
    },
  },
}));
vi.mock("@/lib/notifications", () => ({
  createNotification: mocks.createNotification,
}));

import { issueExamAttestation } from "./issue";

function session(identityStatus = "VERIFIED") {
  return {
    id: "session-1",
    userId: "user-1",
    status: "GRADED",
    type: "OFFICIAL",
    finalScore: 88,
    internshipScore: 0,
    startedAt: new Date("2026-01-01T10:00:00Z"),
    submittedAt: new Date("2026-01-01T11:00:00Z"),
    exam: {
      type: "OFFICIAL",
      passingScore: 65,
      internshipEnabled: false,
      formationId: "formation-1",
      formation: { name: "Formation FSA" },
    },
    candidate: {
      name: "Alice Candidat",
      email: "alice@example.test",
      gender: "F",
      birthDate: new Date("2000-05-05"),
      birthPlace: "Cotonou",
      identityStatus,
    },
  };
}

const options = () => ({
  now: new Date("2026-01-02T12:00:00Z"),
  generator: {
    generateCanonicalAttestationPdf: vi
      .fn()
      .mockResolvedValue(Buffer.from("%PDF-1.7\nvalide")),
  },
  storage: {
    put: vi.fn().mockResolvedValue(undefined),
    getSignedUrl: vi.fn().mockResolvedValue(""),
    delete: vi.fn().mockResolvedValue(undefined),
    exists: vi.fn().mockResolvedValue(true),
    get: vi.fn().mockResolvedValue(Buffer.from("%PDF-1.7\nvalide")),
  },
});

beforeEach(() => {
  vi.clearAllMocks();
  vi.stubEnv("CERT_SEAL_SECRET", "test-certificate-seal-secret-32-chars");
  mocks.attestationFindFirst.mockResolvedValue(null);
  mocks.attestationCount.mockResolvedValue(0);
  mocks.attestationCreate.mockResolvedValue({ id: "att-1" });
  mocks.createNotification.mockResolvedValue({ id: "notif-1" });
  mocks.sessionFindUnique.mockResolvedValue(session());
});

afterEach(() => {
  vi.unstubAllEnvs();
});

describe("issueExamAttestation — raisons stables (#476)", () => {
  it("clé de scellement absente → SEAL_KEY_MISSING, aucune ligne créée", async () => {
    vi.stubEnv("CERT_SEAL_SECRET", "");
    const result = await issueExamAttestation("session-1", options());

    expect(result.created).toBe(false);
    expect(result.reason).toBe("SEAL_KEY_MISSING");
    expect(mocks.attestationCreate).not.toHaveBeenCalled();
  });

  it("échec de génération PDF → PDF_GENERATION_FAILED", async () => {
    const opts = options();
    opts.generator.generateCanonicalAttestationPdf.mockResolvedValue(
      Buffer.from("pas un pdf"),
    );

    const result = await issueExamAttestation("session-1", opts);

    expect(result.created).toBe(false);
    expect(result.reason).toBe("PDF_GENERATION_FAILED");
    expect(mocks.attestationCreate).not.toHaveBeenCalled();
  });

  it("échec de stockage → PDF_STORAGE_FAILED, aucun doublon", async () => {
    const opts = options();
    opts.storage.put.mockRejectedValue(new Error("S3 bucket write failed: EACCES"));

    const result = await issueExamAttestation("session-1", opts);

    expect(result.created).toBe(false);
    expect(result.reason).toBe("PDF_STORAGE_FAILED");
    expect(mocks.attestationCreate).not.toHaveBeenCalled();
  });

  it("identité non vérifiée → IDENTITY_NOT_VERIFIED (refus métier)", async () => {
    mocks.sessionFindUnique.mockResolvedValue(session("PENDING"));

    const opts = options();
    const result = await issueExamAttestation("session-1", opts);

    expect(result.created).toBe(false);
    expect(result.reason).toBe("IDENTITY_NOT_VERIFIED");
    expect(opts.storage.put).not.toHaveBeenCalled();
    expect(mocks.attestationCreate).not.toHaveBeenCalled();
  });
});
