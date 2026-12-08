import { vi, describe, it, expect, beforeEach } from "vitest";

const db = vi.hoisted(() => ({
  auditCount: vi.fn(),
  auditFindMany: vi.fn(),
}));

vi.mock("@/lib/prisma", () => ({
  prisma: {
    auditLog: { count: db.auditCount, findMany: db.auditFindMany },
  },
}));

const deps = vi.hoisted(() => ({ getAdminUser: vi.fn() }));
vi.mock("@/lib/auth", () => ({ getAdminUser: deps.getAdminUser }));

import { GET } from "../../app/api/admin/audit/route";

const callGet = (query = "") =>
  GET(new Request(`http://localhost/api/admin/audit${query}`));

const ROW = {
  id: "log-1",
  timestamp: new Date("2026-12-07T10:00:00Z"),
  action: "EXAM_SUBMITTED",
  resource: "EXAM_SESSION",
  resourceId: "session-1",
  oldValue: null,
  newValue: { status: "GRADED" },
  ipAddress: "1.2.3.4",
  user: { id: "u1", name: "Alice", email: "alice@example.com" },
};

beforeEach(() => {
  vi.clearAllMocks();
  deps.getAdminUser.mockResolvedValue({ id: "admin-1" } as never);
  db.auditCount.mockResolvedValue(1 as never);
  db.auditFindMany.mockResolvedValue([ROW] as never);
});

describe("GET /api/admin/audit", () => {
  it("401 si non admin, sans lire le journal", async () => {
    deps.getAdminUser.mockResolvedValue(null as never);
    const res = await callGet();
    expect(res.status).toBe(401);
    expect(db.auditCount).not.toHaveBeenCalled();
  });

  it("retourne la page demandée, tri antichronologique, sans cache", async () => {
    const res = await callGet("?page=2&pageSize=5");
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.total).toBe(1);
    expect(body.page).toBe(2);
    expect(body.logs).toHaveLength(1);
    expect(db.auditFindMany).toHaveBeenCalledWith(
      expect.objectContaining({
        orderBy: { timestamp: "desc" },
        skip: 5,
        take: 5,
      }),
    );
    expect(res.headers.get("Cache-Control")).toContain("no-store");
  });

  it("borne la taille de page à 100", async () => {
    await callGet("?pageSize=500");
    expect(db.auditFindMany).toHaveBeenCalledWith(
      expect.objectContaining({ take: 100 }),
    );
  });

  it("filtre par action et recherche acteur/ressource", async () => {
    await callGet("?action=EXAM_SUBMITTED&search=alice");
    expect(db.auditFindMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({ action: "EXAM_SUBMITTED" }),
      }),
    );
    const where = db.auditFindMany.mock.calls[0][0].where;
    expect(JSON.stringify(where.OR)).toContain("alice");
  });

  it("ignore les dates illisibles au lieu d'échouer", async () => {
    const res = await callGet("?from=nimporte-quoi&to=1999-13-45");
    expect(res.status).toBe(200);
    expect(db.auditFindMany).toHaveBeenCalledWith(
      expect.objectContaining({ where: {} }),
    );
  });
});
