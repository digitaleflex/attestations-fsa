import { vi, describe, it, expect, beforeEach } from "vitest";

const db = vi.hoisted(() => ({
  queryRaw: vi.fn(),
  attFindUnique: vi.fn(),
  userFindUnique: vi.fn(),
  userUpdateMany: vi.fn(),
}));

vi.mock("@/lib/prisma", () => ({
  prisma: {
    $queryRaw: db.queryRaw,
    attestation: { findUnique: db.attFindUnique },
    user: { findUnique: db.userFindUnique, updateMany: db.userUpdateMany },
  },
}));

import { formatUserFsaCode, generateUserFsaCode, ensureUserFsaCode, maskUserFsaCode } from "@/lib/accounts/fsa-code";
import { isFsaCode } from "@/lib/attestations/code-guard";

const now = new Date(2026, 10, 29); // novembre 2026

beforeEach(() => {
  vi.clearAllMocks();
  db.queryRaw.mockResolvedValue([{ nextval: BigInt(42) }]);
  db.attFindUnique.mockResolvedValue(null);
});

describe("formatUserFsaCode", () => {
  it("respecte le format officiel FSA-AAAA-Mmm-NNNNN-xxxxx", () => {
    const code = formatUserFsaCode(42, now, "f0f9a");
    expect(code).toBe("FSA-2026-M11-00042-f0f9a");
    expect(isFsaCode(code)).toBe(true);
    expect(code).toHaveLength(24);
  });

  it("remplit le mois et le compteur sur la largeur officielle", () => {
    expect(formatUserFsaCode(7, new Date(2026, 0, 5), "abcde")).toBe("FSA-2026-M01-00007-abcde");
  });
});

describe("maskUserFsaCode", () => {
  it("ne garde que la queue du code et jamais la séquence", () => {
    const masked = maskUserFsaCode("FSA-2026-M11-00042-f0f9a");
    expect(masked).toBe("•••••f0f9a");
    expect(masked).not.toContain("00042");
    expect(masked).not.toContain("FSA-");
  });

  it("absent ou vide : null, pas un masque trompeur", () => {
    expect(maskUserFsaCode(null)).toBeNull();
    expect(maskUserFsaCode("")).toBeNull();
  });
});

describe("generateUserFsaCode", () => {
  it("produit un code conforme au motif officiel", async () => {
    db.userFindUnique.mockResolvedValue(null);
    const code = await generateUserFsaCode(now);
    expect(isFsaCode(code)).toBe(true);
    expect(code).toMatch(/^FSA-2026-M11-00042-[0-9a-f]{5}$/);
  });

  it("retente si le code existe déjà comme attestation", async () => {
    db.userFindUnique.mockResolvedValue(null);
    db.attFindUnique.mockResolvedValueOnce({ id: "a1" }).mockResolvedValue(null);
    db.queryRaw.mockResolvedValueOnce([{ nextval: BigInt(42) }]).mockResolvedValueOnce([{ nextval: BigInt(43) }]);
    const code = await generateUserFsaCode(now);
    expect(code).toContain("-00043-");
  });

  it("refuse un code hors motif officiel (séquence > 99 999)", async () => {
    db.userFindUnique.mockResolvedValue(null);
    db.queryRaw.mockResolvedValue([{ nextval: BigInt(100000) }]);
    await expect(generateUserFsaCode(now)).rejects.toThrow(/épuisée/);
  });

  it("abandonne après plusieurs collisions", async () => {
    db.attFindUnique.mockResolvedValue({ id: "a1" });
    db.userFindUnique.mockResolvedValue(null);
    await expect(generateUserFsaCode(now)).rejects.toThrow(/unique/);
  });
});

describe("ensureUserFsaCode", () => {
  it("renvoie null pour un utilisateur inconnu", async () => {
    db.userFindUnique.mockResolvedValue(null);
    expect(await ensureUserFsaCode("u1", now)).toBeNull();
    expect(db.userUpdateMany).not.toHaveBeenCalled();
  });

  it("ne remplace JAMAIS un code déjà attribué", async () => {
    db.userFindUnique.mockResolvedValue({ fsaCode: "FSA-2026-M01-00001-aaaaa" });
    expect(await ensureUserFsaCode("u1", now)).toBe("FSA-2026-M01-00001-aaaaa");
    expect(db.queryRaw).not.toHaveBeenCalled();
    expect(db.userUpdateMany).not.toHaveBeenCalled();
  });

  it("attribue un code, en écriture conditionnelle (fsaCode: null)", async () => {
    db.userFindUnique.mockResolvedValueOnce({ fsaCode: null }).mockResolvedValue(null);
    db.userUpdateMany.mockResolvedValue({ count: 1 });
    const code = await ensureUserFsaCode("u1", now);
    expect(isFsaCode(code)).toBe(true);
    expect(db.userUpdateMany).toHaveBeenCalledWith({
      where: { id: "u1", fsaCode: null },
      data: { fsaCode: code },
    });
  });

  it("course perdue : relit le code du gagnant", async () => {
    db.userFindUnique
      .mockResolvedValueOnce({ fsaCode: null }) // lecture initiale
      .mockResolvedValueOnce(null) // collision utilisateur (generate)
      .mockResolvedValueOnce({ fsaCode: "FSA-2026-M11-00099-bbbbb" }); // relecture
    db.userUpdateMany.mockResolvedValue({ count: 0 });
    expect(await ensureUserFsaCode("u1", now)).toBe("FSA-2026-M11-00099-bbbbb");
  });
});
