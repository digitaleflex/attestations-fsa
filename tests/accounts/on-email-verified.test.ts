import { vi, describe, it, expect, beforeEach } from "vitest";

const db = vi.hoisted(() => ({
  userFindUnique: vi.fn(),
  userUpdateMany: vi.fn(),
  internshipUpdateMany: vi.fn(),
  ensure: vi.fn(),
  sendCode: vi.fn(),
}));

vi.mock("@/lib/prisma", () => ({
  prisma: {
    user: { findUnique: db.userFindUnique, updateMany: db.userUpdateMany },
    internshipRequest: { updateMany: db.internshipUpdateMany },
  },
}));
vi.mock("@/lib/accounts/fsa-code", () => ({ ensureUserFsaCode: db.ensure }));
vi.mock("@/lib/email", () => ({ emailService: { sendFsaCode: db.sendCode } }));

import { onEmailVerified } from "@/lib/accounts/on-email-verified";

const now = new Date("2026-11-29T09:00:00Z");
const user = (over: Record<string, unknown> = {}) => ({
  id: "u1", name: "Alice", email: "Alice@Example.com", emailVerified: new Date(), role: "user", fsaCodeSentAt: null, ...over,
});

beforeEach(() => {
  vi.clearAllMocks();
  db.userFindUnique.mockResolvedValue(user());
  db.ensure.mockResolvedValue("FSA-2026-M11-00001-abcde");
  db.userUpdateMany.mockResolvedValue({ count: 1 });
  db.internshipUpdateMany.mockResolvedValue({ count: 0 });
  db.sendCode.mockResolvedValue({ success: true });
});

describe("onEmailVerified", () => {
  it("génère le code, rattache les demandes de stage sans compte, envoie le code une fois", async () => {
    await onEmailVerified("u1", now);
    expect(db.ensure).toHaveBeenCalledWith("u1", now);
    expect(db.internshipUpdateMany).toHaveBeenCalledWith({
      where: { userId: null, email: { equals: "Alice@Example.com", mode: "insensitive" } },
      data: { userId: "u1" },
    });
    expect(db.sendCode).toHaveBeenCalledWith("Alice@Example.com", "Alice", "FSA-2026-M11-00001-abcde");
  });

  it("ne rattache QUE des demandes sans propriétaire (jamais celles d'un autre compte)", async () => {
    await onEmailVerified("u1", now);
    expect(db.internshipUpdateMany.mock.calls[0][0].where.userId).toBeNull();
  });

  it("ne fait rien si l'e-mail n'est pas vérifié", async () => {
    db.userFindUnique.mockResolvedValue(user({ emailVerified: null }));
    await onEmailVerified("u1", now);
    expect(db.ensure).not.toHaveBeenCalled();
    expect(db.internshipUpdateMany).not.toHaveBeenCalled();
    expect(db.sendCode).not.toHaveBeenCalled();
  });

  it("ne fait rien pour un administrateur", async () => {
    db.userFindUnique.mockResolvedValue(user({ role: "admin" }));
    await onEmailVerified("u1", now);
    expect(db.sendCode).not.toHaveBeenCalled();
  });

  it("n'envoie pas deux fois le code (déjà envoyé)", async () => {
    db.userFindUnique.mockResolvedValue(user({ fsaCodeSentAt: new Date() }));
    await onEmailVerified("u1", now);
    expect(db.sendCode).not.toHaveBeenCalled();
    expect(db.internshipUpdateMany).toHaveBeenCalled();
  });

  it("n'envoie rien si une exécution concurrente a déjà réservé l'envoi", async () => {
    db.userUpdateMany.mockResolvedValue({ count: 0 });
    await onEmailVerified("u1", now);
    expect(db.sendCode).not.toHaveBeenCalled();
  });

  it("annule la réservation si l'envoi échoue (le cron retentera)", async () => {
    db.sendCode.mockResolvedValue({ success: false });
    await onEmailVerified("u1", now);
    expect(db.userUpdateMany).toHaveBeenLastCalledWith({ where: { id: "u1", fsaCodeSentAt: now }, data: { fsaCodeSentAt: null } });
  });

  it("ne lève jamais, même si la base échoue", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    db.userFindUnique.mockRejectedValue(new Error("db down"));
    await expect(onEmailVerified("u1", now)).resolves.toBeUndefined();
  });
});
