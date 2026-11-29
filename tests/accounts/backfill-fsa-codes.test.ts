import { vi, describe, it, expect, beforeEach } from "vitest";

const db = vi.hoisted(() => ({ count: vi.fn(), findMany: vi.fn(), ensure: vi.fn() }));
vi.mock("@/lib/prisma", () => ({ prisma: { user: { count: db.count, findMany: db.findMany } } }));
vi.mock("@/lib/accounts/fsa-code", () => ({ ensureUserFsaCode: db.ensure }));

import { backfillUserFsaCodes, BACKFILL_BATCH } from "@/lib/accounts/backfill-fsa-codes";

beforeEach(() => {
  vi.clearAllMocks();
  db.count.mockResolvedValue(3);
  db.findMany.mockResolvedValue([{ id: "a" }, { id: "b" }, { id: "c" }]);
  db.ensure.mockResolvedValue("FSA-2026-M11-00001-aaaaa");
});

describe("backfillUserFsaCodes", () => {
  it("simulation : compte sans rien attribuer", async () => {
    expect(await backfillUserFsaCodes()).toEqual({ dryRun: true, eligible: 3, assigned: 0, failed: 0 });
    expect(db.ensure).not.toHaveBeenCalled();
    expect(db.findMany).not.toHaveBeenCalled();
  });

  it("même périmètre que les rappels : actif, non admin, non banni, e-mail confirmé, sans code", async () => {
    await backfillUserFsaCodes();
    expect(db.count.mock.calls[0][0].where).toMatchObject({
      fsaCode: null,
      emailVerified: { not: null },
      status: "ACTIVE",
      role: { not: "admin" },
      NOT: { banned: true },
    });
  });

  it("exclut les comptes qui ont déjà une attestation (ils gardent leur code officiel)", async () => {
    await backfillUserFsaCodes();
    expect(db.count.mock.calls[0][0].where.attestations).toEqual({ none: {} });
    await backfillUserFsaCodes({ apply: true });
    expect(db.findMany.mock.calls[0][0].where.attestations).toEqual({ none: {} });
  });

  it("applique : attribue un code à chaque compte éligible", async () => {
    const report = await backfillUserFsaCodes({ apply: true });
    expect(report).toEqual({ dryRun: false, eligible: 3, assigned: 3, failed: 0 });
    expect(db.ensure).toHaveBeenCalledTimes(3);
  });

  it("un échec isolé ne bloque pas les autres", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    db.ensure.mockRejectedValueOnce(new Error("db")).mockResolvedValue("FSA-2026-M11-00002-bbbbb");
    expect(await backfillUserFsaCodes({ apply: true })).toMatchObject({ assigned: 2, failed: 1 });
  });

  it("rien à faire : aucune lecture inutile", async () => {
    db.count.mockResolvedValue(0);
    expect(await backfillUserFsaCodes({ apply: true })).toEqual({ dryRun: false, eligible: 0, assigned: 0, failed: 0 });
    expect(db.findMany).not.toHaveBeenCalled();
  });

  it("borne le lot", async () => {
    await backfillUserFsaCodes({ apply: true, limit: 1_000_000 });
    expect(db.findMany.mock.calls[0][0].take).toBe(BACKFILL_BATCH);
  });
});
