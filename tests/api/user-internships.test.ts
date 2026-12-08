import { vi, describe, it, expect, beforeEach } from "vitest";

const db = vi.hoisted(() => ({
  internshipFindMany: vi.fn(),
  internshipCreate: vi.fn(),
  userFindUnique: vi.fn(),
  queryRaw: vi.fn(async () => []),
}));

vi.mock("@/lib/prisma", () => ({
  prisma: {
    internshipRequest: {
      findMany: db.internshipFindMany,
      create: db.internshipCreate,
    },
    user: { findUnique: db.userFindUnique },
    $queryRaw: db.queryRaw,
  },
}));

const deps = vi.hoisted(() => ({
  getCurrentUser: vi.fn(),
  applyRateLimit: vi.fn(),
}));

vi.mock("@/lib/auth", () => ({ getCurrentUser: deps.getCurrentUser }));
vi.mock("@/lib/rate-limit", () => ({
  applyRateLimit: deps.applyRateLimit,
}));

import { GET, POST } from "../../app/api/user/internships/route";

function callGet() {
  return GET(new Request("http://localhost/api/user/internships"));
}

function callPost(body: unknown) {
  return POST(
    new Request("http://localhost/api/user/internships", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
    }),
  );
}

beforeEach(() => {
  vi.clearAllMocks();
  deps.getCurrentUser.mockResolvedValue({ id: "user-1" } as never);
  deps.applyRateLimit.mockResolvedValue({ allowed: true } as never);
});

describe("GET /api/user/internships (#138)", () => {
  it("401 si non authentifié", async () => {
    deps.getCurrentUser.mockResolvedValue(null as never);
    const res = await callGet();
    expect(res.status).toBe(401);
  });

  it("retourne les candidatures + stats par statut", async () => {
    db.internshipFindMany.mockResolvedValue([
      { id: "i1", status: "PENDING" },
      { id: "i2", status: "PENDING" },
      { id: "i3", status: "ACCEPTED" },
      { id: "i4", status: "REJECTED" },
    ] as never);
    // Compteurs globaux SQL (#489) : une ligne par statut présent.
    db.queryRaw.mockResolvedValue([
      { status: "PENDING", count: 2 },
      { status: "ACCEPTED", count: 1 },
      { status: "REJECTED", count: 1 },
    ] as never);
    const res = await callGet();
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.applications).toHaveLength(4);
    expect(body.stats).toEqual({
      total: 4,
      pending: 2,
      inReview: 0,
      accepted: 1,
      rejected: 1,
    });
    expect(db.internshipFindMany).toHaveBeenCalledWith({
      where: { userId: "user-1" },
      select: {
        id: true,
        position: true,
        university: true,
        level: true,
        status: true,
        createdAt: true,
      },
      orderBy: [{ createdAt: "desc" }, { id: "desc" }],
      take: 25,
    });
    expect(res.headers.get("Cache-Control")).toContain("no-store");
  });

  it("POST valide → 201 + no-store", async () => {
    db.userFindUnique.mockResolvedValue({
      name: "Awa",
      email: "awa@example.test",
      phone: null,
    } as never);
    db.internshipCreate.mockResolvedValue({ id: "i-new", status: "PENDING" } as never);
    const res = await callPost({
      position: "Stagiaire comptable",
      university: "UAC",
      level: "Licence 3",
      message: "Motivation de plus de dix caractères.",
    });
    expect(res.status).toBe(201);
    expect(res.headers.get("Cache-Control")).toContain("no-store");
  });

  it("liste vide → stats à zéro", async () => {
    db.internshipFindMany.mockResolvedValue([] as never);
    db.queryRaw.mockResolvedValue([] as never);
    const res = await callGet();
    const body = await res.json();
    expect(body.stats.total).toBe(0);
  });
});