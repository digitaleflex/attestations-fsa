import { vi, describe, it, expect, beforeEach, afterEach } from "vitest";

const NOW = new Date("2026-12-03T12:00:00.000Z");

const db = vi.hoisted(() => ({
  findUnique: vi.fn(),
  updateMany: vi.fn(),
}));

vi.mock("@/lib/prisma", () => ({
  prisma: {
    examSession: { findUnique: db.findUnique, updateMany: db.updateMany },
  },
}));

const deps = vi.hoisted(() => ({
  getAdminUser: vi.fn(),
  createAuditLog: vi.fn(),
  createNotification: vi.fn(),
}));

vi.mock("@/lib/auth", () => ({ getAdminUser: deps.getAdminUser }));
vi.mock("@/lib/audit", () => ({ createAuditLog: deps.createAuditLog }));
vi.mock("@/lib/notifications", () => ({ createNotification: deps.createNotification }));

import { POST } from "../../app/api/admin/exam-sessions/[id]/extend-time/route";

function callExtend(body: unknown) {
  const request = new Request(
    "http://localhost/api/admin/exam-sessions/session-1/extend-time",
    {
      method: "POST",
      headers: { "content-type": "application/json", "x-forwarded-for": "10.0.0.1" },
      body: JSON.stringify(body),
    },
  );
  return POST(request, { params: Promise.resolve({ id: "session-1" }) });
}

function session(overrides: Record<string, unknown> = {}) {
  return {
    id: "session-1",
    userId: "user-1",
    status: "IN_PROGRESS",
    submittedAt: null,
    archivedAt: null,
    expiresAt: new Date("2026-12-03T12:30:00.000Z"),
    startedAt: new Date("2026-12-03T11:00:00.000Z"),
    candidate: { id: "user-1", name: "Alice" },
    ...overrides,
  } as never;
}

const validBody = { additionalMinutes: 15, reason: "Incident réseau pendant l'épreuve" };

beforeEach(() => {
  vi.useFakeTimers();
  vi.setSystemTime(NOW);
  vi.clearAllMocks();
  deps.getAdminUser.mockResolvedValue({ id: "admin-1" } as never);
  deps.createAuditLog.mockResolvedValue(undefined as never);
  deps.createNotification.mockResolvedValue(undefined as never);
  db.findUnique.mockResolvedValue(session());
  db.updateMany.mockResolvedValue({ count: 1 } as never);
});

afterEach(() => {
  vi.useRealTimers();
});

describe("POST /api/admin/exam-sessions/[id]/extend-time", () => {
  it("refuse un non-admin sans aucune écriture", async () => {
    deps.getAdminUser.mockResolvedValue(null as never);
    const res = await callExtend(validBody);
    expect(res.status).toBe(401);
    expect(db.findUnique).not.toHaveBeenCalled();
    expect(db.updateMany).not.toHaveBeenCalled();
  });

  it.each([
    { additionalMinutes: 0, reason: validBody.reason },
    { additionalMinutes: 121, reason: validBody.reason },
    { additionalMinutes: 1.5, reason: validBody.reason },
    { additionalMinutes: 15, reason: "bref" },
    {},
  ])("refuse un corps invalide : %j", async (body) => {
    const res = await callExtend(body);
    expect(res.status).toBe(400);
    expect(db.updateMany).not.toHaveBeenCalled();
    expect(deps.createAuditLog).not.toHaveBeenCalled();
  });

  it("404 pour une session inconnue", async () => {
    db.findUnique.mockResolvedValue(null as never);
    const res = await callExtend(validBody);
    expect(res.status).toBe(404);
  });

  it.each([
    ["soumise", { submittedAt: NOW }],
    ["archivée", { archivedAt: NOW }],
    ["terminée", { status: "GRADED" }],
    ["en attente de correction", { status: "PENDING_REVIEW" }],
    ["annulée", { status: "ARCHIVED" }],
  ])("refuse une session %s", async (_label, overrides) => {
    db.findUnique.mockResolvedValue(session(overrides as Record<string, unknown>));
    const res = await callExtend(validBody);
    expect(res.status).toBe(409);
    expect(db.updateMany).not.toHaveBeenCalled();
  });

  it("prolonge une session IN_PROGRESS depuis son échéance, journalise et notifie", async () => {
    const res = await callExtend(validBody);
    expect(res.status).toBe(200);
    expect(await res.json()).toMatchObject({
      sessionId: "session-1",
      status: "IN_PROGRESS",
      expiresAt: "2026-12-03T12:45:00.000Z",
      additionalMinutes: 15,
      reopened: false,
    });

    expect(db.updateMany).toHaveBeenCalledWith({
      where: { id: "session-1", status: "IN_PROGRESS", submittedAt: null, archivedAt: null },
      data: { status: "IN_PROGRESS", expiresAt: new Date("2026-12-03T12:45:00.000Z") },
    });

    const audit = deps.createAuditLog.mock.calls[0][0];
    expect(audit).toMatchObject({
      userId: "admin-1",
      action: "EXAM_SESSION_TIME_EXTENDED",
      resource: "EXAM_SESSION",
      resourceId: "session-1",
      ipAddress: "10.0.0.1",
    });
    expect(audit.newValue).toMatchObject({ additionalMinutes: 15, reopened: false });
    expect(audit.newValue.reason).toBe(validBody.reason);
    expect(deps.createNotification).toHaveBeenCalledWith(
      expect.objectContaining({ userId: "user-1", link: "/exams" }),
    );
  });

  it("réouvre une session EXPIRED avec une échéance ancrée sur maintenant", async () => {
    db.findUnique.mockResolvedValue(
      session({ status: "EXPIRED", expiresAt: new Date("2026-12-03T11:00:00.000Z") }),
    );
    const res = await callExtend({ additionalMinutes: 10, reason: "Panne électrique au centre" });
    expect(res.status).toBe(200);
    expect(await res.json()).toMatchObject({
      status: "IN_PROGRESS",
      expiresAt: "2026-12-03T12:10:00.000Z",
      reopened: true,
    });
    expect(db.updateMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({ status: "EXPIRED" }),
        data: expect.objectContaining({ status: "IN_PROGRESS" }),
      }),
    );
  });

  it("accepte une session historique sans expiresAt", async () => {
    db.findUnique.mockResolvedValue(session({ expiresAt: null }));
    const res = await callExtend({ additionalMinutes: 5, reason: "Session historique sans échéance" });
    expect(res.status).toBe(200);
    expect((await res.json()).expiresAt).toBe("2026-12-03T12:05:00.000Z");
  });

  it("accepte la limite maximale de 120 minutes", async () => {
    const res = await callExtend({ additionalMinutes: 120, reason: "Incident majeur prolongé" });
    expect(res.status).toBe(200);
    expect((await res.json()).additionalMinutes).toBe(120);
  });

  it("409 sur modification concurrente, sans audit ni notification", async () => {
    db.updateMany.mockResolvedValue({ count: 0 } as never);
    const res = await callExtend(validBody);
    expect(res.status).toBe(409);
    expect(deps.createAuditLog).not.toHaveBeenCalled();
    expect(deps.createNotification).not.toHaveBeenCalled();
  });

  it("ne réécrit ni les réponses ni le score", async () => {
    await callExtend(validBody);
    const data = db.updateMany.mock.calls[0][0].data;
    expect(Object.keys(data).sort()).toEqual(["expiresAt", "status"]);
  });
});
