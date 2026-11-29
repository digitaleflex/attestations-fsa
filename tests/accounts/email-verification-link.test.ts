import { vi, describe, it, expect, beforeEach, afterEach } from "vitest";

const db = vi.hoisted(() => ({ deleteMany: vi.fn(), create: vi.fn() }));
vi.mock("@/lib/prisma", () => ({ prisma: { verification: { deleteMany: db.deleteMany, create: db.create } } }));

import { VERIFICATION_LINK_TTL_MS, issueEmailVerificationLink } from "@/lib/accounts/email-verification-link";

const now = new Date("2026-11-30T09:00:00Z");

beforeEach(() => {
  vi.clearAllMocks();
  process.env.NEXT_PUBLIC_APP_URL = "https://exemple.test/";
  db.deleteMany.mockResolvedValue({ count: 1 });
  db.create.mockResolvedValue({});
});
afterEach(() => {
  delete process.env.NEXT_PUBLIC_APP_URL;
});

describe("issueEmailVerificationLink", () => {
  it("remplace les anciens jetons de CE compte uniquement, puis en crée un valable 24 h", async () => {
    const link = await issueEmailVerificationLink("u1", now);
    expect(db.deleteMany).toHaveBeenCalledWith({ where: { identifier: "email_verify:u1" } });
    const data = db.create.mock.calls[0][0].data;
    expect(data.identifier).toBe("email_verify:u1");
    expect(data.expiresAt).toEqual(new Date(now.getTime() + VERIFICATION_LINK_TTL_MS));
    expect(VERIFICATION_LINK_TTL_MS).toBe(24 * 3_600_000);
    expect(link).toBe(`https://exemple.test/api/user/verify-email?token=${data.value}`);
  });

  it("génère un jeton aléatoire de 64 caractères hexadécimaux, différent à chaque appel", async () => {
    await issueEmailVerificationLink("u1", now);
    await issueEmailVerificationLink("u1", now);
    const [a, b] = db.create.mock.calls.map((c) => c[0].data.value as string);
    expect(a).toMatch(/^[0-9a-f]{64}$/);
    expect(a).not.toBe(b);
  });

  it("n'écrit pas de double barre quand l'URL de l'application se termine par /", async () => {
    expect(await issueEmailVerificationLink("u1", now)).toContain("https://exemple.test/api/");
  });
});
