import { vi, describe, it, expect, beforeEach } from "vitest";

const deps = vi.hoisted(() => ({
  getAdminUser: vi.fn(),
  applyRateLimit: vi.fn(),
  getFsaOverview: vi.fn(),
  createAuditLog: vi.fn(),
  runFsaCodeReminders: vi.fn(),
  runEmailVerificationReminders: vi.fn(),
  userFindUnique: vi.fn(),
}));

vi.mock("@/lib/auth", () => ({ getAdminUser: deps.getAdminUser }));
vi.mock("@/lib/rate-limit", () => ({ applyRateLimit: deps.applyRateLimit }));
vi.mock("@/lib/admin/fsa-overview", () => ({ getFsaOverview: deps.getFsaOverview }));
vi.mock("@/lib/audit", () => ({ createAuditLog: deps.createAuditLog }));
vi.mock("@/lib/accounts/fsa-code-reminders", () => ({ runFsaCodeReminders: deps.runFsaCodeReminders }));
vi.mock("@/lib/accounts/email-verification-reminders", () => ({ runEmailVerificationReminders: deps.runEmailVerificationReminders }));
vi.mock("@/lib/prisma", () => ({ prisma: { user: { findUnique: deps.userFindUnique } } }));

import { GET, POST } from "../../app/api/admin/codes-fsa/route";

const overview = {
  generatedAt: new Date("2026-11-30T00:00:00Z"),
  totals: { candidates: 1, verified: 1, unverified: 0, withCode: 1, codeSent: 1, codeUsed: 0, withAttestation: 0 },
  codes: { awaitingFirstEmail: 0, inReminders: 1, exhausted: 0, maxReminders: 6 },
  verification: { inReminders: 0, exhausted: 0, neverReminded: 0, maxReminders: 4 },
  nextRun: { at: new Date("2026-11-30T08:00:00Z"), firstCodes: 0, codeReminders: 0, verification: 0 },
  attention: {
    unverified: [],
    codes: [{ id: "u1", name: "Bob", email: "b@x.y", since: null, remindersSent: 0, lastReminderAt: null, emailVerified: true, fsaCode: "FSA-2026-M01-00001-aaaaa", fsaCodeSentAt: null, fsaCodeConfirmedAt: null, createdAt: null }],
  },
  seals: { available: true, checked: 0, mismatching: 0, stageMismatching: 0 },
};

function req(body?: unknown) {
  return new Request("http://localhost/api/admin/codes-fsa", { method: body ? "POST" : "GET", headers: body ? { "content-type": "application/json" } : undefined, body: body ? JSON.stringify(body) : undefined });
}

beforeEach(() => {
  vi.clearAllMocks();
  deps.getAdminUser.mockResolvedValue({ id: "admin-1" });
  deps.applyRateLimit.mockResolvedValue({ allowed: true });
  deps.getFsaOverview.mockResolvedValue(overview);
  deps.createAuditLog.mockResolvedValue(undefined);
  deps.runFsaCodeReminders.mockResolvedValue({ dryRun: true, initial: 1, reminders: 0, failed: 0, now: "" });
  deps.runEmailVerificationReminders.mockResolvedValue({ dryRun: true, sent: 2, failed: 0 });
  deps.userFindUnique.mockResolvedValue({ id: "u1", fsaCode: "FSA-2026-M01-00001-aaaaa", email: "b@x.y" });
});

describe("/api/admin/codes-fsa", () => {
  it("GET refuse sans admin", async () => {
    deps.getAdminUser.mockResolvedValue(null);
    const res = await GET(req());
    expect(res.status).toBe(401);
  });

  it("GET masque les codes FSA", async () => {
    const res = await GET(req());
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.attention.codes[0].fsaCode).toBeNull();
    expect(body.attention.codes[0].fsaCodeMasked).toContain("•••••");
    expect(JSON.stringify(body)).not.toContain("FSA-2026-M01-00001-aaaaa");
  });

  it("POST refuse un envoi réel sans confirm", async () => {
    const res = await POST(req({ action: "send-verification", dryRun: false }));
    expect(res.status).toBe(400);
    expect(deps.runEmailVerificationReminders).not.toHaveBeenCalled();
  });

  it("POST dry-run ne demande pas confirm et audite", async () => {
    const res = await POST(req({ action: "dry-run" }));
    expect(res.status).toBe(200);
    expect(deps.createAuditLog).toHaveBeenCalledWith(expect.objectContaining({ action: "BULK_ACTION" }));
  });

  it("POST reveal retourne le code et audite", async () => {
    const res = await POST(req({ action: "reveal", userId: "u1", reason: "Support candidat" }));
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.fsaCode).toBe("FSA-2026-M01-00001-aaaaa");
    expect(deps.createAuditLog).toHaveBeenCalledWith(expect.objectContaining({
      action: "USER_MANAGEMENT",
      newValue: expect.objectContaining({ type: "FSA_CODE_REVEALED", reason: "Support candidat" }),
    }));
  });

  it("POST refuse une action invalide", async () => {
    const res = await POST(req({ action: "nope" }));
    expect(res.status).toBe(400);
  });
});
