import { vi, describe, it, expect, beforeEach, afterEach } from "vitest";

const db = vi.hoisted(() => ({
  userCount: vi.fn(),
  userFindMany: vi.fn(),
  attFindMany: vi.fn(),
  codeRun: vi.fn(),
  verifyRun: vi.fn(),
}));

vi.mock("@/lib/prisma", () => ({
  prisma: {
    user: { count: db.userCount, findMany: db.userFindMany },
    attestation: { findMany: db.attFindMany },
  },
}));
vi.mock("@/lib/accounts/fsa-code-reminders", () => ({ MAX_REMINDERS: 6, runFsaCodeReminders: db.codeRun }));
vi.mock("@/lib/accounts/email-verification-reminders", () => ({ MAX_VERIFY_REMINDERS: 4, runEmailVerificationReminders: db.verifyRun }));

import { getFsaOverview, OVERVIEW_ROWS } from "@/lib/admin/fsa-overview";
import { sealCertificate } from "@/lib/crypto/seal";
import { attestationSealPayload } from "@/lib/attestations/proof";

const SECRET = "overview-test-secret-0123456789abcdef";
const now = new Date("2026-11-29T10:00:00Z");

function stageRow(code: string, valid: boolean) {
  const row = {
    id: code, code, type: "STAGE", status: "VALIDATED", sessionId: null, userId: "u1", formationId: "f1",
    formation: { name: "Stage" }, fullName: "A B", email: null, gender: null, birthDate: new Date("2000-01-01"),
    birthPlace: "X", startDate: new Date("2026-01-01"), endDate: new Date("2026-02-01"), issuedAt: new Date("2026-02-05"),
    location: "L", instructor: "I", issuingCompany: "C", stageScore: null, stageObservations: null, sealVersion: 2,
  };
  const payload = attestationSealPayload(row);
  const seal = sealCertificate(valid ? { ...payload, sealVersion: 2 } : { ...payload, email: "autre@x.y", sealVersion: 2 }, SECRET)!;
  return { ...row, sealHash: seal.sealHash };
}

beforeEach(() => {
  vi.clearAllMocks();
  process.env.CERT_SEAL_SECRET = SECRET;
  db.userCount.mockResolvedValue(7);
  db.userFindMany.mockResolvedValue([]);
  db.attFindMany.mockResolvedValue([]);
  db.codeRun.mockResolvedValue({ dryRun: true, initial: 3, reminders: 1, failed: 0, now: "x" });
  db.verifyRun.mockResolvedValue({ dryRun: true, sent: 2, failed: 0 });
});
afterEach(() => {
  delete process.env.CERT_SEAL_SECRET;
});

describe("getFsaOverview", () => {
  it("ne compte que les candidats (jamais les administrateurs)", async () => {
    await getFsaOverview(now);
    for (const [args] of db.userCount.mock.calls) expect(args.where.role).toEqual({ not: "admin" });
    for (const [args] of db.userFindMany.mock.calls) expect(args.where.role).toEqual({ not: "admin" });
  });

  it("le prochain envoi vient des MÊMES fonctions que le cron, en simulation", async () => {
    const data = await getFsaOverview(now);
    expect(db.codeRun).toHaveBeenCalledWith({ now, dryRun: true });
    expect(db.verifyRun).toHaveBeenCalledWith({ now, dryRun: true });
    expect(data.nextRun).toMatchObject({ firstCodes: 3, codeReminders: 1, verification: 2 });
    expect(data.nextRun.at.toISOString()).toBe("2026-11-30T08:00:00.000Z");
  });

  it("un comptage en échec devient null, sans faire échouer le reste", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    db.userCount.mockRejectedValueOnce(new Error("db")).mockResolvedValue(4);
    db.codeRun.mockRejectedValue(new Error("db"));
    const data = await getFsaOverview(now);
    expect(data.totals.candidates).toBeNull();
    expect(data.totals.verified).toBe(4);
    expect(data.nextRun.firstCodes).toBeNull();
    expect(data.nextRun.verification).toBe(2);
  });

  it("les tableaux sont bornés, sans données sensibles superflues", async () => {
    await getFsaOverview(now);
    const takes = db.userFindMany.mock.calls.map(([a]) => a.take);
    expect(takes).toEqual([OVERVIEW_ROWS, OVERVIEW_ROWS]);
    for (const [args] of db.userFindMany.mock.calls) {
      expect(Object.keys(args.select)).toContain("fsaCode");
      expect(Object.keys(args.select)).not.toContain("password");
    }
  });

  it("transforme les lignes en comptes à suivre", async () => {
    const created = new Date("2026-11-20T00:00:00Z");
    db.userFindMany
      .mockResolvedValueOnce([{ id: "u1", name: "Alice", email: "a@x.y", createdAt: created, emailVerifyRemindersSent: 2, emailVerifyLastReminderAt: created, fsaCode: null, fsaCodeSentAt: null, fsaCodeConfirmedAt: null }])
      .mockResolvedValueOnce([{ id: "u2", name: "Bob", email: "b@x.y", emailVerified: null, createdAt: created, fsaCode: "FSA-2026-M01-00001-aaaaa", fsaCodeSentAt: null, fsaCodeConfirmedAt: null, fsaCodeRemindersSent: 0, fsaCodeLastReminderAt: null }]);
    const data = await getFsaOverview(now);
    expect(data.attention.unverified?.[0]).toMatchObject({ id: "u1", since: created, remindersSent: 2, emailVerified: false, fsaCode: null });
    expect(data.attention.codes?.[0]).toMatchObject({ id: "u2", since: null, remindersSent: 0, emailVerified: false, fsaCode: "FSA-2026-M01-00001-aaaaa" });
  });

  it("sceaux : compte les documents valides et ceux en écart (dont les stages)", async () => {
    db.attFindMany.mockResolvedValue([stageRow("FSA-2026-M01-00001-aaaaa", true), stageRow("FSA-2026-M01-00002-bbbbb", false)]);
    const { seals } = await getFsaOverview(now);
    expect(seals).toEqual({ available: true, checked: 2, mismatching: 1, stageMismatching: 1 });
  });

  it("sceaux : indisponible sans clé, et la lecture n'est même pas tentée", async () => {
    delete process.env.CERT_SEAL_SECRET;
    const { seals } = await getFsaOverview(now);
    expect(seals.available).toBe(false);
    expect(db.attFindMany).not.toHaveBeenCalled();
  });

  it("sceaux : une lecture en échec est signalée indisponible, jamais « tout est valide »", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    db.attFindMany.mockRejectedValue(new Error("db"));
    expect((await getFsaOverview(now)).seals.available).toBe(false);
  });
});
