import { vi, describe, it, expect, beforeEach, afterEach } from "vitest";
import { verifyCertificateSeal } from "@/lib/crypto/seal";
import { attestationSealPayload } from "@/lib/attestations/proof";
import { officialPdfDownloadPath } from "@/lib/attestations/verification-url";

/**
 * Rescellement des mutations autorisées sur une attestation officielle (#258).
 *
 * Toute mutation de cycle de vie d'une attestation scellée en v2 — y compris
 * un STAGE sans session — doit produire un nouveau sceau v2. Le claim passe
 * par `applyProofMutation` et ne régénère pas le PDF. Les attestations
 * historiques v1 sans session restent hors de ce périmètre.
 */

const SEAL_SECRET = "reseal-test-secret-0123456789abcdef";
const CODE = "FSA-2026-M09-00007-abcde";

const db = vi.hoisted(() => ({
  attestationFindUnique: vi.fn(),
  attestationFindFirst: vi.fn(),
  attestationUpdate: vi.fn(),
  attestationUpdateMany: vi.fn(),
  formationFindFirst: vi.fn(),
  createNotification: vi.fn(),
  createAuditLog: vi.fn(),
  getAdminUser: vi.fn(),
  getCurrentUser: vi.fn(),
  generateOfficialPdf: vi.fn(),
  // Spirales "pass-through" : la vraie implémentation s'exécute, mais on peut
  // vérifier les arguments reçus par le point unique de mutation et le sceau.
  applyProofMutation: vi.fn(),
  sealCertificate: vi.fn(),
}));

vi.mock("@/lib/prisma", () => ({
  prisma: {
    attestation: {
      findUnique: db.attestationFindUnique,
      findFirst: db.attestationFindFirst,
      update: db.attestationUpdate,
      updateMany: db.attestationUpdateMany,
    },
    formation: { findFirst: db.formationFindFirst },
  },
}));

vi.mock("@/lib/auth", () => ({
  getCurrentUser: db.getCurrentUser,
  getAdminUser: db.getAdminUser,
}));
vi.mock("@/lib/notifications", () => ({ createNotification: db.createNotification }));
vi.mock("@/lib/audit", () => ({ createAuditLog: db.createAuditLog }));

// Le générateur et le stockage sont injectés : aucun bucket réel n'est touché.
vi.mock("@/lib/attestations/pdf", () => ({
  generateOfficialPdf: db.generateOfficialPdf,
  OfficialPdfUnavailableError: class OfficialPdfUnavailableError extends Error {},
}));

vi.mock("@/lib/crypto/seal", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/lib/crypto/seal")>();
  db.sealCertificate.mockImplementation(actual.sealCertificate);
  return { ...actual, sealCertificate: db.sealCertificate };
});

vi.mock("@/lib/attestations/proof-mutation", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/lib/attestations/proof-mutation")>();
  db.applyProofMutation.mockImplementation(actual.applyProofMutation);
  return { ...actual, applyProofMutation: db.applyProofMutation };
});

import { PATCH } from "../../app/api/attestations/[id]/route";
import { POST as claim } from "../../app/api/user/attestations/[id]/claim/route";
import { makeRequest } from "../helpers/request";

const proof = {
  pdfKey: `attestations/${CODE}/v2.pdf`,
  pdfHash: "b".repeat(64),
  pdfVersion: 2,
  pdfGeneratedAt: new Date("2026-09-25T12:00:00Z"),
};

const OLD_SEAL = "c".repeat(64);

function official(overrides: Record<string, unknown> = {}) {
  return {
    id: "att-1",
    userId: "user-1",
    type: "CERTIFICATION",
    status: "VALIDATED",
    sessionId: "session-1",
    code: CODE,
    fullName: "Alice Dupont",
    email: "alice@example.test",
    gender: "F",
    birthDate: new Date("2000-05-05"),
    birthPlace: "Cotonou",
    formationId: "formation-1",
    formation: { name: "Pisciculture" },
    startDate: new Date("2026-09-01T00:00:00Z"),
    endDate: new Date("2026-09-20T00:00:00Z"),
    issuedAt: new Date("2026-09-20T00:00:00Z"),
    location: "En ligne (Plateforme FSA)",
    instructor: "Direction Technique FSA",
    issuingCompany: "FSA",
    certificationScore: 88,
    certificationMention: "TRES_BIEN",
    // #322 — une CERTIFICATION requiert score + mention + heures : sans ces
    // heures le PATCH répond 400 avant même le rescellement.
    certificationHours: 120,
    stageScore: 90,
    sealHash: OLD_SEAL,
    sealVersion: 2,
    pdfKey: `attestations/${CODE}/v1.pdf`,
    pdfHash: "a".repeat(64),
    pdfVersion: 1,
    pdfGeneratedAt: new Date("2026-09-20T01:00:00Z"),
    ...overrides,
  };
}

function callPatch(body: unknown) {
  return PATCH(makeRequest(body), { params: Promise.resolve({ id: "att-1" }) });
}

function callClaim() {
  return claim(makeRequest({}), { params: Promise.resolve({ id: "att-1" }) });
}

function lastWrite() {
  const call = db.attestationUpdateMany.mock.calls[0][0] as {
    where: Record<string, unknown>;
    data: Record<string, unknown>;
  };
  return call;
}

beforeEach(() => {
  vi.clearAllMocks();
  process.env.CERT_SEAL_SECRET = SEAL_SECRET;
  db.getAdminUser.mockResolvedValue({ id: "admin-1", name: "Admin" } as never);
  db.getCurrentUser.mockResolvedValue({ id: "user-1" } as never);
  db.createNotification.mockResolvedValue(undefined as never);
  db.createAuditLog.mockResolvedValue(undefined as never);
  db.attestationUpdate.mockResolvedValue({} as never);
  db.attestationUpdateMany.mockResolvedValue({ count: 1 } as never);
  db.attestationFindFirst.mockResolvedValue(official() as never);
  db.generateOfficialPdf.mockResolvedValue(proof);
});

afterEach(() => {
  delete process.env.CERT_SEAL_SECRET;
});

describe("PATCH /api/attestations/[id] — reseal d'une CERTIFICATION liée (#258)", () => {
  it("refuse toute mutation à un non-administrateur", async () => {
    db.getAdminUser.mockResolvedValue(null as never);
    const res = await callPatch({ status: "REJECTED" });
    expect(res.status).toBe(401);
    expect(db.attestationUpdateMany).not.toHaveBeenCalled();
  });

  it("régénère un PDF serveur versionné et rescelle en v2", async () => {
    db.attestationFindUnique.mockResolvedValue(official() as never);

    const res = await callPatch({ fullName: "Alice DUPONT" });
    expect(res.status).toBe(200);

    expect(db.generateOfficialPdf).toHaveBeenCalledWith(
      expect.objectContaining({ code: CODE, sealVersion: 2 }),
      1,
    );

    const write = lastWrite();
    expect(write.where).toEqual({ id: "att-1", deletedAt: null, sealHash: OLD_SEAL });
    expect(write.data.pdfKey).toBe(proof.pdfKey);
    expect(write.data.pdfHash).toBe(proof.pdfHash);
    expect(write.data.pdfVersion).toBe(2);
    expect(write.data.sealVersion).toBe(2);
    expect(write.data.sealHash).toMatch(/^[0-9a-f]{64}$/);
    expect(write.data.pdfUrl).toBeNull();
  });

  it("le sceau produit couvre la correction (et invalide l'ancien)", async () => {
    db.attestationFindUnique.mockResolvedValue(official() as never);

    await callPatch({ fullName: "Alice DUPONT" });

    const data = lastWrite().data;
    const payload = attestationSealPayload({
      ...official(),
      ...data,
      sealHash: data.sealHash as string,
    } as never);

    expect(verifyCertificateSeal(payload, SEAL_SECRET).valid).toBe(true);
    // L'empreinte d'origine ne vaut plus pour les données corrigées.
    expect(
      verifyCertificateSeal(
        attestationSealPayload({ ...official(), fullName: "Alice DUPONT" } as never),
        SEAL_SECRET,
      ).valid,
    ).toBe(false);
  });

  it("scelle la formation effectivement enregistrée lors d'un changement (#456)", async () => {
    db.attestationFindUnique.mockResolvedValue(official() as never);
    db.formationFindFirst.mockResolvedValue({
      id: "formation-2",
      name: "Aquaculture",
      category: "Elevage",
      description: "Elevage de tilapia",
    } as never);

    const res = await callPatch({ formation: "Aquaculture" });
    expect(res.status).toBe(200);

    const payload = db.generateOfficialPdf.mock.calls[0][0] as {
      formationId: string;
      formationName: string;
    };
    expect(payload.formationId).toBe("formation-2");
    expect(payload.formationName).toBe("Aquaculture");

    expect(lastWrite().data.formationId).toBe("formation-2");
  });

  it("un rejet ne republie pas de PDF : le statut et le sceau suffisent", async () => {
    db.attestationFindUnique.mockResolvedValue(official() as never);

    const res = await callPatch({ status: "REJECTED" });
    expect(res.status).toBe(200);
    expect(db.generateOfficialPdf).not.toHaveBeenCalled();

    const data = lastWrite().data;
    expect(data.status).toBe("REJECTED");
    expect(data.pdfKey).toBe(`attestations/${CODE}/v1.pdf`);
    expect(data.pdfVersion).toBe(1);
    expect(data.sealVersion).toBe(2);
  });

  it("503 et aucune écriture si le PDF serveur probant est indisponible", async () => {
    db.attestationFindUnique.mockResolvedValue(official() as never);
    const { OfficialPdfUnavailableError } = await import("@/lib/attestations/pdf");
    db.generateOfficialPdf.mockRejectedValue(
      new OfficialPdfUnavailableError("générateur absent"),
    );

    const res = await callPatch({ fullName: "Alice DUPONT" });
    expect(res.status).toBe(503);
    expect(db.attestationUpdateMany).not.toHaveBeenCalled();
  });

  it("ne touche pas aux attestations historiques sans session (les ~40)", async () => {
    db.attestationFindUnique.mockResolvedValue(
      official({ type: "CERTIFICATION", sessionId: null, sealVersion: 1, sealHash: "f".repeat(64) }) as never,
    );

    const res = await callPatch({ fullName: "Alice DUPONT" });
    expect(res.status).toBe(200);
    expect(db.generateOfficialPdf).not.toHaveBeenCalled();

    const data = lastWrite().data;
    // Le sceau historique (v1) n'est ni réécrit ni promu en v2.
    expect(data.sealHash).toBeUndefined();
    expect(data.sealVersion).toBeUndefined();
  });
});

describe("POST /api/user/attestations/[id]/claim — reseal du téléchargement (#258)", () => {
  it("rescelle en v2 le passage VALIDATED → CLAIMED d'une certification liée", async () => {
    db.attestationFindUnique.mockResolvedValue(official() as never);
    db.attestationFindFirst.mockResolvedValue(official() as never);

    const res = await callClaim();
    expect(res.status).toBe(200);

    // Le claim délègue au point unique, sans régénérer le PDF.
    expect(db.applyProofMutation).toHaveBeenCalledWith({
      attestationId: "att-1",
      patch: { status: "CLAIMED" },
      regeneratePdf: false,
    });
    expect(db.generateOfficialPdf).not.toHaveBeenCalled();
    expect(db.attestationFindFirst).toHaveBeenCalledWith(
      expect.objectContaining({ where: { id: "att-1", deletedAt: null } }),
    );

    const write = lastWrite();
    expect(write.where).toEqual({ id: "att-1", deletedAt: null, sealHash: OLD_SEAL });
    expect(write.data.status).toBe("CLAIMED");
    expect(write.data.sealVersion).toBe(2);
    expect(write.data.sealHash).toMatch(/^[0-9a-f]{64}$/);

    // Le statut CLAIMED fait partie de la charge HMAC recalculée.
    expect(db.sealCertificate.mock.calls[0][0]).toMatchObject({
      status: "CLAIMED",
      sealVersion: 2,
    });
    const payload = attestationSealPayload({
      ...official(),
      ...write.data,
      sealHash: write.data.sealHash as string,
    } as never);
    expect(verifyCertificateSeal(payload, SEAL_SECRET).valid).toBe(true);
  });

  it("rescelle le STAGE v2 au claim (regeneratePdf: false)", async () => {
    const stage = official({
      type: "STAGE",
      sessionId: null,
      sealVersion: 2,
      stageHours: 120,
      stageScore: 90,
    });
    db.attestationFindUnique.mockResolvedValue(stage as never);
    db.attestationFindFirst.mockResolvedValue(stage as never);

    const res = await callClaim();
    expect(res.status).toBe(200);
    expect(db.applyProofMutation).toHaveBeenCalledWith({
      attestationId: "att-1",
      patch: { status: "CLAIMED" },
      regeneratePdf: false,
    });
    expect(db.generateOfficialPdf).not.toHaveBeenCalled();

    const write = lastWrite();
    expect(write.data.status).toBe("CLAIMED");
    expect(write.data.sealVersion).toBe(2);
    expect(write.data.sealHash).toMatch(/^[0-9a-f]{64}$/);
    // Sans régénération, aucun champ PDF n'est réécrit : le document imprimé
    // reste le même, seul le sceau v2 suit le nouveau statut.
    expect(write.data).not.toHaveProperty("pdfKey");
    expect(write.data).not.toHaveProperty("pdfVersion");
    expect(db.sealCertificate.mock.calls[0][0]).toMatchObject({
      status: "CLAIMED",
      type: "STAGE",
      sessionId: null,
      sealVersion: 2,
    });

    const payload = attestationSealPayload({
      ...stage,
      ...write.data,
      sealHash: write.data.sealHash as string,
    } as never);
    expect(verifyCertificateSeal(payload, SEAL_SECRET).valid).toBe(true);
    // L'ancien sceau du document VALIDATED ne couvre pas le statut CLAIMED.
    expect(verifyCertificateSeal(attestationSealPayload(stage as never), SEAL_SECRET).valid).toBe(false);
  });

  it("ne rescelle pas un document historique v1 sans session", async () => {
    db.attestationFindUnique.mockResolvedValue(
      official({ sessionId: null, sealVersion: 1, sealHash: "f".repeat(64) }) as never,
    );

    const res = await callClaim();
    expect(res.status).toBe(200);
    expect(db.applyProofMutation).not.toHaveBeenCalled();
    expect(db.attestationUpdate).toHaveBeenCalledWith({
      where: { id: "att-1" },
      data: { status: "CLAIMED" },
    });
    expect(db.attestationUpdateMany).not.toHaveBeenCalled();
    expect(db.sealCertificate).not.toHaveBeenCalled();
  });

  it("409 si une révocation concurrente a fait échouer l'écriture conditionnelle", async () => {
    db.attestationFindUnique.mockResolvedValue(official() as never);
    db.attestationUpdateMany.mockResolvedValue({ count: 0 } as never);

    const res = await callClaim();
    expect(res.status).toBe(409);
    expect(db.applyProofMutation).toHaveBeenCalledWith({
      attestationId: "att-1",
      patch: { status: "CLAIMED" },
      regeneratePdf: false,
    });
  });

  it("le document reste téléchargeable par le lien public après réclamation", async () => {
    db.attestationFindUnique.mockResolvedValue(official() as never);
    await callClaim();
    expect(lastWrite().data.status).toBe("CLAIMED");
    expect(officialPdfDownloadPath(CODE)).toBe(`/api/verifier/pdf?code=${encodeURIComponent(CODE)}`);
  });
});
