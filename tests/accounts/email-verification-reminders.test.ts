import { vi, describe, it, expect, beforeEach } from "vitest";

const db = vi.hoisted(() => ({
  findMany: vi.fn(),
  updateMany: vi.fn(),
  link: vi.fn(),
  send: vi.fn(),
}));

vi.mock("@/lib/prisma", () => ({ prisma: { user: { findMany: db.findMany, updateMany: db.updateMany } } }));
vi.mock("@/lib/accounts/email-verification-link", () => ({ issueEmailVerificationLink: db.link }));
vi.mock("@/lib/email", () => ({ emailService: { sendVerificationReminder: db.send } }));

import {
  MAX_VERIFY_REMINDERS,
  MIN_VERIFY_GAP_HOURS,
  VERIFY_BATCH_LIMIT,
  VERIFY_GRACE_HOURS,
  runEmailVerificationReminders,
} from "@/lib/accounts/email-verification-reminders";

const now = new Date("2026-11-30T09:00:00Z");
const row = (over: Record<string, unknown> = {}) => ({ id: "u1", name: "Alice", email: "alice@example.com", emailVerifyRemindersSent: 0, ...over });

beforeEach(() => {
  vi.clearAllMocks();
  db.findMany.mockResolvedValue([]);
  db.updateMany.mockResolvedValue({ count: 1 });
  db.link.mockResolvedValue("https://example.com/api/user/verify-email?token=t");
  db.send.mockResolvedValue({ success: true });
});

describe("périmètre", () => {
  it("ne cible que les comptes jamais confirmés, actifs, non admin, non bannis, hors délai de grâce", async () => {
    await runEmailVerificationReminders({ now });
    const where = db.findMany.mock.calls[0][0].where;
    expect(where).toMatchObject({
      emailVerified: null,
      email: { not: null },
      status: "ACTIVE",
      role: { not: "admin" },
      NOT: { banned: true },
      emailVerifyRemindersSent: { lt: MAX_VERIFY_REMINDERS },
    });
    expect(where.createdAt).toEqual({ lte: new Date(now.getTime() - VERIFY_GRACE_HOURS * 3_600_000) });
    const cutoff = new Date(now.getTime() - MIN_VERIFY_GAP_HOURS * 3_600_000);
    expect(where.OR).toEqual([{ emailVerifyLastReminderAt: null }, { emailVerifyLastReminderAt: { lte: cutoff } }]);
  });

  it("deux par semaine (70 h < 72 h), 4 au plus, 24 h de grâce après l'inscription", () => {
    expect(MIN_VERIFY_GAP_HOURS).toBeLessThan(72);
    expect(MIN_VERIFY_GAP_HOURS).toBeGreaterThan(48);
    expect(MAX_VERIFY_REMINDERS).toBe(4);
    expect(VERIFY_GRACE_HOURS).toBe(24);
  });

  it("borne le lot", async () => {
    await runEmailVerificationReminders({ now, limit: 100_000 });
    expect(db.findMany.mock.calls[0][0].take).toBe(VERIFY_BATCH_LIMIT);
  });
});

describe("simulation", () => {
  it("compte sans envoyer, ni écrire, ni créer de jeton", async () => {
    db.findMany.mockResolvedValue([row(), row({ id: "u2" })]);
    expect(await runEmailVerificationReminders({ now, dryRun: true })).toEqual({ dryRun: true, sent: 2, failed: 0 });
    expect(db.updateMany).not.toHaveBeenCalled();
    expect(db.link).not.toHaveBeenCalled();
    expect(db.send).not.toHaveBeenCalled();
  });
});

describe("envoi", () => {
  it("réserve (compteur conditionnel, uniquement si toujours non confirmé), crée le lien, envoie en numérotant", async () => {
    db.findMany.mockResolvedValue([row({ emailVerifyRemindersSent: 1 })]);
    const res = await runEmailVerificationReminders({ now });
    expect(db.updateMany).toHaveBeenCalledWith({
      where: { id: "u1", emailVerified: null, emailVerifyRemindersSent: 1 },
      data: { emailVerifyRemindersSent: 2, emailVerifyLastReminderAt: now },
    });
    expect(db.link).toHaveBeenCalledWith("u1", now);
    expect(db.send).toHaveBeenCalledWith("alice@example.com", "Alice", "https://example.com/api/user/verify-email?token=t", 2, MAX_VERIFY_REMINDERS);
    expect(res).toEqual({ dryRun: false, sent: 1, failed: 0 });
  });

  it("n'envoie rien si une autre exécution a déjà réservé ou si le compte vient d'être confirmé", async () => {
    db.findMany.mockResolvedValue([row()]);
    db.updateMany.mockResolvedValue({ count: 0 });
    const res = await runEmailVerificationReminders({ now });
    expect(db.link).not.toHaveBeenCalled();
    expect(db.send).not.toHaveBeenCalled();
    expect(res).toEqual({ dryRun: false, sent: 0, failed: 0 });
  });

  it("annule la réservation si l'envoi échoue, sans bloquer les autres comptes", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    db.findMany.mockResolvedValue([row({ id: "u1" }), row({ id: "u2" })]);
    db.send.mockResolvedValueOnce({ success: false }).mockResolvedValueOnce({ success: true });
    const res = await runEmailVerificationReminders({ now });
    expect(res).toEqual({ dryRun: false, sent: 1, failed: 1 });
    expect(db.updateMany).toHaveBeenCalledWith({
      where: { id: "u1", emailVerifyRemindersSent: 1 },
      data: { emailVerifyRemindersSent: 0, emailVerifyLastReminderAt: null },
    });
  });

  it("annule aussi si la création du lien échoue", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    db.findMany.mockResolvedValue([row()]);
    db.link.mockRejectedValue(new Error("db"));
    expect((await runEmailVerificationReminders({ now })).failed).toBe(1);
    expect(db.send).not.toHaveBeenCalled();
  });
});
