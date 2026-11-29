import { vi, describe, it, expect, beforeEach } from "vitest";

const db = vi.hoisted(() => ({
  findMany: vi.fn(),
  updateMany: vi.fn(),
  sendCode: vi.fn(),
  sendReminder: vi.fn(),
}));

vi.mock("@/lib/prisma", () => ({
  prisma: { user: { findMany: db.findMany, updateMany: db.updateMany } },
}));
vi.mock("@/lib/email", () => ({
  emailService: { sendFsaCode: db.sendCode, sendFsaCodeReminder: db.sendReminder },
}));

import { runFsaCodeReminders, MAX_REMINDERS, MIN_GAP_HOURS } from "@/lib/accounts/fsa-code-reminders";

const now = new Date("2026-11-29T09:00:00Z");
const row = (over: Record<string, unknown> = {}) => ({
  id: "u1", name: "Alice", email: "alice@example.com", fsaCode: "FSA-2026-M11-00001-abcde", fsaCodeRemindersSent: 0, ...over,
});

beforeEach(() => {
  vi.clearAllMocks();
  db.findMany.mockResolvedValue([]);
  db.updateMany.mockResolvedValue({ count: 1 });
  db.sendCode.mockResolvedValue({ success: true });
  db.sendReminder.mockResolvedValue({ success: true });
});

describe("filtres d'éligibilité", () => {
  it("exclut admins, comptes bloqués/bannis, non vérifiés, déjà confirmés ou ayant une attestation", async () => {
    await runFsaCodeReminders({ now });
    const where = db.findMany.mock.calls[0][0].where;
    expect(where).toMatchObject({
      fsaCode: { not: null },
      emailVerified: { not: null },
      status: "ACTIVE",
      role: { not: "admin" },
      NOT: { banned: true },
      fsaCodeConfirmedAt: null,
      attestations: { none: {} },
      fsaCodeSentAt: null,
    });
  });

  it("n'appelle les rappels que sous le plafond et après l'écart minimal", async () => {
    await runFsaCodeReminders({ now });
    const where = db.findMany.mock.calls[1][0].where;
    expect(where.fsaCodeRemindersSent).toEqual({ lt: MAX_REMINDERS });
    const cutoff = new Date(now.getTime() - MIN_GAP_HOURS * 3_600_000);
    expect(where.OR).toEqual([
      { fsaCodeLastReminderAt: { lte: cutoff } },
      { fsaCodeLastReminderAt: null, fsaCodeSentAt: { lte: cutoff } },
    ]);
  });

  it("deux rappels par semaine : 70 h < 72 h (mardi→vendredi) et plafond de 6", () => {
    expect(MIN_GAP_HOURS).toBeLessThan(72);
    expect(MIN_GAP_HOURS).toBeGreaterThan(48);
    expect(MAX_REMINDERS).toBe(6);
  });
});

describe("simulation (dryRun)", () => {
  it("compte sans rien envoyer ni écrire", async () => {
    db.findMany.mockResolvedValueOnce([row()]).mockResolvedValueOnce([row({ id: "u2" }), row({ id: "u3" })]);
    const res = await runFsaCodeReminders({ now, dryRun: true });
    expect(res).toMatchObject({ dryRun: true, initial: 1, reminders: 2, failed: 0 });
    expect(db.sendCode).not.toHaveBeenCalled();
    expect(db.sendReminder).not.toHaveBeenCalled();
    expect(db.updateMany).not.toHaveBeenCalled();
  });
});

describe("envoi", () => {
  it("envoie le code initial après réservation conditionnelle", async () => {
    db.findMany.mockResolvedValueOnce([row()]).mockResolvedValueOnce([]);
    const res = await runFsaCodeReminders({ now });
    expect(db.updateMany).toHaveBeenCalledWith({ where: { id: "u1", fsaCodeSentAt: null }, data: { fsaCodeSentAt: now } });
    expect(db.sendCode).toHaveBeenCalledWith("alice@example.com", "Alice", "FSA-2026-M11-00001-abcde");
    expect(res.initial).toBe(1);
  });

  it("n'envoie rien si une autre exécution a déjà réservé", async () => {
    db.findMany.mockResolvedValueOnce([row()]).mockResolvedValueOnce([row({ fsaCodeRemindersSent: 2 })]);
    db.updateMany.mockResolvedValue({ count: 0 });
    const res = await runFsaCodeReminders({ now });
    expect(db.sendCode).not.toHaveBeenCalled();
    expect(db.sendReminder).not.toHaveBeenCalled();
    expect(res).toMatchObject({ initial: 0, reminders: 0, failed: 0 });
  });

  it("incrémente le compteur et numérote le rappel", async () => {
    db.findMany.mockResolvedValueOnce([]).mockResolvedValueOnce([row({ fsaCodeRemindersSent: 2 })]);
    const res = await runFsaCodeReminders({ now });
    expect(db.updateMany).toHaveBeenCalledWith({
      where: { id: "u1", fsaCodeRemindersSent: 2 },
      data: { fsaCodeRemindersSent: 3, fsaCodeLastReminderAt: now },
    });
    expect(db.sendReminder).toHaveBeenCalledWith("alice@example.com", "Alice", "FSA-2026-M11-00001-abcde", 3, MAX_REMINDERS);
    expect(res.reminders).toBe(1);
  });

  it("annule la réservation si l'envoi échoue (retenté au prochain passage) sans bloquer les suivants", async () => {
    db.findMany.mockResolvedValueOnce([]).mockResolvedValueOnce([row({ id: "u1" }), row({ id: "u2" })]);
    db.sendReminder.mockResolvedValueOnce({ success: false }).mockResolvedValueOnce({ success: true });
    const res = await runFsaCodeReminders({ now });
    expect(res).toMatchObject({ reminders: 1, failed: 1 });
    expect(db.updateMany).toHaveBeenCalledWith({
      where: { id: "u1", fsaCodeRemindersSent: 1 },
      data: { fsaCodeRemindersSent: 0 },
    });
  });

  it("annule fsaCodeSentAt si l'envoi initial échoue", async () => {
    db.findMany.mockResolvedValueOnce([row()]).mockResolvedValueOnce([]);
    db.sendCode.mockResolvedValue({ success: false });
    const res = await runFsaCodeReminders({ now });
    expect(res.failed).toBe(1);
    expect(db.updateMany).toHaveBeenCalledWith({ where: { id: "u1", fsaCodeSentAt: now }, data: { fsaCodeSentAt: null } });
  });

  it("borne le lot à 200 destinataires", async () => {
    await runFsaCodeReminders({ now, limit: 10_000 });
    expect(db.findMany.mock.calls[0][0].take).toBe(200);
  });
});
