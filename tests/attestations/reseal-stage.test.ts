import { vi, describe, it, expect, beforeEach, afterEach } from "vitest";

const db = vi.hoisted(() => ({
  findMany: vi.fn(),
  updateMany: vi.fn(),
  userFindFirst: vi.fn(),
  audit: vi.fn(),
}));

vi.mock("@/lib/prisma", () => ({
  prisma: {
    attestation: { findMany: db.findMany, updateMany: db.updateMany },
    user: { findFirst: db.userFindFirst },
  },
}));
vi.mock("@/lib/audit", () => ({ createAuditLog: db.audit }));

import { MAX_RESEAL_PER_CALL, ResealError, resealStageAttestations } from "@/lib/attestations/reseal-stage";
import { sealCertificate, verifyCertificateSeal } from "@/lib/crypto/seal";
import { attestationSealPayload } from "@/lib/attestations/proof";

const SECRET = "reseal-test-secret-0123456789abcdef";
const now = new Date("2026-11-29T10:00:00Z");

function baseRow(code: string, over: Record<string, unknown> = {}) {
  return {
    id: `id-${code}`,
    code,
    type: "STAGE",
    status: "VALIDATED",
    sessionId: null,
    userId: "u1",
    formationId: "f1",
    formation: { name: "Stage" },
    fullName: "A B",
    email: null,
    gender: null,
    birthDate: new Date("2000-01-01"),
    birthPlace: "Cotonou",
    startDate: new Date("2026-01-01"),
    endDate: new Date("2026-02-01"),
    issuedAt: new Date("2026-02-05T10:00:00Z"),
    location: "L",
    instructor: "I",
    issuingCompany: "C",
    stageScore: 15,
    stageObservations: null,
    sealVersion: 2,
    sealedAt: new Date("2026-02-05T10:00:00Z"),
    ...over,
  };
}

/** Ligne dont le sceau correspond aux données. */
function validRow(code: string) {
  const row = baseRow(code);
  const seal = sealCertificate({ ...attestationSealPayload(row), sealVersion: 2 }, SECRET)!;
  return { ...row, sealHash: seal.sealHash };
}

/** Ligne reproduisant le bug : sceau calculé avec un e-mail non enregistré. */
function buggyRow(code: string) {
  const row = baseRow(code);
  const seal = sealCertificate({ ...attestationSealPayload(row), email: "x@example.com", issuedAt: null, sealVersion: 2 }, SECRET)!;
  return { ...row, sealHash: seal.sealHash };
}

beforeEach(() => {
  vi.clearAllMocks();
  process.env.CERT_SEAL_SECRET = SECRET;
  delete process.env.CRON_AUDIT_USER_ID;
  db.updateMany.mockResolvedValue({ count: 1 });
  db.userFindFirst.mockResolvedValue({ id: "admin-1" });
  db.audit.mockResolvedValue(undefined);
});
afterEach(() => {
  delete process.env.CERT_SEAL_SECRET;
});

describe("resealStageAttestations — simulation", () => {
  it("liste uniquement les codes en écart, sans rien écrire", async () => {
    db.findMany.mockResolvedValue([validRow("FSA-2026-M01-00001-aaaaa"), buggyRow("FSA-2026-M01-00002-bbbbb")]);
    const report = await resealStageAttestations({ now });
    expect(report).toEqual({ dryRun: true, checked: 2, mismatching: ["FSA-2026-M01-00002-bbbbb"], resealed: [], skipped: [] });
    expect(db.updateMany).not.toHaveBeenCalled();
    expect(db.audit).not.toHaveBeenCalled();
  });

  it("ne renvoie ni nom ni e-mail", async () => {
    db.findMany.mockResolvedValue([buggyRow("FSA-2026-M01-00002-bbbbb")]);
    expect(JSON.stringify(await resealStageAttestations({ now }))).not.toMatch(/A B|@/);
  });

  it("n'examine que les attestations de stage valides, non supprimées et scellées", async () => {
    db.findMany.mockResolvedValue([]);
    await resealStageAttestations({ now });
    expect(db.findMany.mock.calls[0][0].where).toEqual({
      type: "STAGE",
      deletedAt: null,
      status: { in: ["VALIDATED", "CLAIMED"] },
      sealHash: { not: null },
    });
  });

  it("refuse sans clé de scellement", async () => {
    delete process.env.CERT_SEAL_SECRET;
    await expect(resealStageAttestations({ now })).rejects.toMatchObject({ code: "SEAL_KEY_MISSING" });
  });
});

describe("resealStageAttestations — application", () => {
  it("exige une liste explicite de codes", async () => {
    db.findMany.mockResolvedValue([buggyRow("FSA-2026-M01-00002-bbbbb")]);
    await expect(resealStageAttestations({ apply: true, now })).rejects.toMatchObject({ code: "CODES_REQUIRED" });
    await expect(resealStageAttestations({ apply: true, codes: ["  "], now })).rejects.toBeInstanceOf(ResealError);
    expect(db.updateMany).not.toHaveBeenCalled();
  });

  it(`refuse plus de ${MAX_RESEAL_PER_CALL} codes`, async () => {
    db.findMany.mockResolvedValue([]);
    const codes = Array.from({ length: MAX_RESEAL_PER_CALL + 1 }, (_, i) => `FSA-2026-M01-${String(i + 1).padStart(5, "0")}-aaaaa`);
    await expect(resealStageAttestations({ apply: true, codes, now })).rejects.toMatchObject({ code: "TOO_MANY_CODES" });
  });

  it("refuse sans auteur d'audit", async () => {
    db.findMany.mockResolvedValue([buggyRow("FSA-2026-M01-00002-bbbbb")]);
    db.userFindFirst.mockResolvedValue(null);
    await expect(resealStageAttestations({ apply: true, codes: ["FSA-2026-M01-00002-bbbbb"], now })).rejects.toMatchObject({ code: "NO_AUDIT_ACTOR" });
    expect(db.updateMany).not.toHaveBeenCalled();
  });

  it("rescelle le code listé : le vérificateur le déclare ensuite valide, et l'audit est écrit", async () => {
    const row = buggyRow("FSA-2026-M01-00002-bbbbb");
    db.findMany.mockResolvedValue([row]);
    const report = await resealStageAttestations({ apply: true, codes: ["FSA-2026-M01-00002-bbbbb"], now });
    expect(report.resealed).toEqual(["FSA-2026-M01-00002-bbbbb"]);

    const call = db.updateMany.mock.calls[0][0];
    expect(call.where).toEqual({ id: row.id, type: "STAGE", sealHash: row.sealHash });
    expect(Object.keys(call.data).sort()).toEqual(["sealHash", "sealVersion", "sealedAt"]);

    const after = { ...row, ...call.data };
    expect(verifyCertificateSeal(attestationSealPayload(after), SECRET).valid).toBe(true);

    expect(db.audit).toHaveBeenCalledWith(
      expect.objectContaining({ userId: "admin-1", action: "ATTESTATION_RESEALED", resource: "ATTESTATION", resourceId: row.id }),
    );
  });

  it("n'utilise CRON_AUDIT_USER_ID que s'il est défini, sinon le premier admin", async () => {
    process.env.CRON_AUDIT_USER_ID = "svc-9";
    db.findMany.mockResolvedValue([buggyRow("FSA-2026-M01-00002-bbbbb")]);
    await resealStageAttestations({ apply: true, codes: ["FSA-2026-M01-00002-bbbbb"], now });
    expect(db.audit).toHaveBeenCalledWith(expect.objectContaining({ userId: "svc-9" }));
    expect(db.userFindFirst).not.toHaveBeenCalled();
  });

  it("refuse un code déjà valide ou inconnu : jamais de rescellement hors des documents en écart", async () => {
    db.findMany.mockResolvedValue([validRow("FSA-2026-M01-00001-aaaaa"), buggyRow("FSA-2026-M01-00002-bbbbb")]);
    const report = await resealStageAttestations({
      apply: true,
      codes: ["FSA-2026-M01-00001-aaaaa", "FSA-2026-M01-00999-zzzzz"],
      now,
    });
    expect(report.resealed).toEqual([]);
    expect(report.skipped.map((s) => s.code)).toEqual(["FSA-2026-M01-00001-aaaaa", "FSA-2026-M01-00999-zzzzz"]);
    expect(db.updateMany).not.toHaveBeenCalled();
  });

  it("ignore un code dont la ligne a changé entre-temps (écriture conditionnelle)", async () => {
    db.findMany.mockResolvedValue([buggyRow("FSA-2026-M01-00002-bbbbb")]);
    db.updateMany.mockResolvedValue({ count: 0 });
    const report = await resealStageAttestations({ apply: true, codes: ["FSA-2026-M01-00002-bbbbb"], now });
    expect(report.resealed).toEqual([]);
    expect(report.skipped[0].reason).toMatch(/modifié/);
    expect(db.audit).not.toHaveBeenCalled();
  });

  it("dédoublonne les codes", async () => {
    db.findMany.mockResolvedValue([buggyRow("FSA-2026-M01-00002-bbbbb")]);
    await resealStageAttestations({ apply: true, codes: ["FSA-2026-M01-00002-bbbbb", " FSA-2026-M01-00002-bbbbb "], now });
    expect(db.updateMany).toHaveBeenCalledTimes(1);
  });
});
