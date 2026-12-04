import { vi, describe, it, expect, beforeEach } from "vitest";

const db = vi.hoisted(() => ({
  findUnique: vi.fn(),
  updateMany: vi.fn(),
}));
const deps = vi.hoisted(() => ({
  getAdminUser: vi.fn(),
  createNotification: vi.fn(),
  createAuditLog: vi.fn(),
  sendExamResults: vi.fn(),
}));

vi.mock("@/lib/prisma", () => ({
  prisma: {
    examSession: { findUnique: db.findUnique, updateMany: db.updateMany },
  },
}));
vi.mock("@/lib/auth", () => ({ getAdminUser: deps.getAdminUser }));
vi.mock("@/lib/notifications", () => ({ createNotification: deps.createNotification }));
vi.mock("@/lib/audit", () => ({ createAuditLog: deps.createAuditLog }));
vi.mock("@/lib/email", () => ({
  emailService: { sendExamResults: deps.sendExamResults },
}));

import { POST } from "../../app/api/admin/submissions/[id]/publish-notes/route";

function call() {
  return POST(new Request("http://localhost/api/admin/submissions/s1/publish-notes", { method: "POST" }), {
    params: Promise.resolve({ id: "s1" }),
  });
}

const correctedSubmission = {
  id: "s1",
  userId: "u1",
  status: "GRADED",
  finalScore: 85,
  resultsPublishedAt: null,
  exam: { title: "Blanc n°1", name: "Blanc n°1", type: "MOCK", passingScore: 70 },
  candidate: { id: "u1", name: "Candidat", email: "candidat@example.test" },
};

beforeEach(() => {
  vi.clearAllMocks();
  deps.getAdminUser.mockResolvedValue({ id: "admin-1" });
  deps.sendExamResults.mockResolvedValue(undefined);
  deps.createNotification.mockResolvedValue({ id: "n1" });
  deps.createAuditLog.mockResolvedValue(undefined);
  db.findUnique.mockResolvedValue(correctedSubmission);
  db.updateMany.mockResolvedValue({ count: 1 });
});

describe("POST /api/admin/submissions/[id]/publish-notes", () => {
  it("publie une copie corrigée sans modifier l'examen", async () => {
    const res = await call();
    expect(res.status).toBe(200);
    expect(db.updateMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({ id: "s1", resultsPublishedAt: null }),
        data: expect.objectContaining({ resultsPublishedAt: expect.any(Date) }),
      }),
    );
    expect(deps.createAuditLog).toHaveBeenCalledWith(
      expect.objectContaining({ action: "PUBLISH_RESULTS", resourceId: "s1" }),
    );
    expect(deps.createNotification).toHaveBeenCalledWith(
      expect.objectContaining({ userId: "u1", link: "/results" }),
    );
    expect(deps.sendExamResults).toHaveBeenCalledWith(
      "candidat@example.test",
      "Candidat",
      "Blanc n°1",
      85,
      true,
      "MOCK",
      false,
    );
  });

  it("refuse une copie non corrigée", async () => {
    db.findUnique.mockResolvedValue({ ...correctedSubmission, status: "PENDING_REVIEW" });
    const res = await call();
    expect(res.status).toBe(409);
    expect(db.updateMany).not.toHaveBeenCalled();
  });

  it("refuse une copie déjà publiée (pas de double notification)", async () => {
    db.findUnique.mockResolvedValue({
      ...correctedSubmission,
      resultsPublishedAt: new Date("2026-12-03T10:00:00Z"),
    });
    const res = await call();
    expect(res.status).toBe(409);
    expect(db.updateMany).not.toHaveBeenCalled();
    expect(deps.createNotification).not.toHaveBeenCalled();
  });
});
