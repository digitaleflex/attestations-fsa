import { describe, it, expect, vi } from "vitest";

const correctionCount = vi.fn().mockResolvedValue(3);
vi.mock("@/lib/prisma", () => ({
  prisma: {
    user: { count: vi.fn().mockResolvedValue(5) },
    attestation: { count: vi.fn().mockResolvedValue(5) },
    examSession: { count: vi.fn().mockResolvedValue(5) },
    correctionRequest: { count: correctionCount },
  },
}));

describe("dashboard admin", () => {
  it("ne compte que les corrections en attente", async () => {
    const mod = await import("@/app/admin/dashboard/page");
    await mod.default();
    expect(correctionCount).toHaveBeenCalledWith({ where: { status: "PENDING" } });
  });
});
