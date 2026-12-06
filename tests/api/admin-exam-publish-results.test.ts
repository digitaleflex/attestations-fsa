import { vi, describe, it, expect, beforeEach } from "vitest";

const db = vi.hoisted(() => ({
  examFindUnique: vi.fn(),
  sessionFindMany: vi.fn(),
  sessionUpdateMany: vi.fn(),
  userFindUnique: vi.fn(),
  auditLogCreate: vi.fn(),
  notificationCreate: vi.fn(),
}));

vi.mock("@/lib/prisma", () => ({
  prisma: {
    exam: { findUnique: db.examFindUnique },
    examSession: {
      findMany: db.sessionFindMany,
      updateMany: db.sessionUpdateMany,
    },
    user: { findUnique: db.userFindUnique },
    auditLog: { create: db.auditLogCreate },
    notification: { create: db.notificationCreate },
  },
}));

const deps = vi.hoisted(() => ({
  getAdminUser: vi.fn(),
  sendExamResults: vi.fn(),
  issueExamAttestation: vi.fn(),
  classifyIssueResult: vi.fn(),
  recordIssueState: vi.fn(),
}));

vi.mock("@/lib/auth", () => ({ getAdminUser: deps.getAdminUser }));
vi.mock("@/lib/email", () => ({
  emailService: { sendExamResults: deps.sendExamResults },
}));
vi.mock("@/lib/email-health", () => ({ isEmailConfigured: () => true }));
vi.mock("@/lib/attestations/issue", () => ({
  issueExamAttestation: deps.issueExamAttestation,
}));
vi.mock("@/lib/attestations/issue-state", () => ({
  classifyIssueResult: deps.classifyIssueResult,
  recordIssueState: deps.recordIssueState,
}));

import { POST } from "../../app/api/admin/exams/[id]/publish-results/route";

const callPublish = (id = "exam-1") =>
  POST(new Request("http://localhost/api/admin/exams/exam-1/publish-results", { method: "POST" }), {
    params: Promise.resolve({ id }),
  });

function stubExam() {
  db.examFindUnique.mockResolvedValue({
    id: "exam-1",
    title: "Épreuve X",
    name: "Épreuve X",
    type: "OFFICIAL",
    passingScore: 65,
  } as never);
}

beforeEach(() => {
  vi.clearAllMocks();
  deps.getAdminUser.mockResolvedValue({ id: "admin-1" } as never);
  deps.sendExamResults.mockResolvedValue(undefined as never);
  deps.issueExamAttestation.mockResolvedValue({ created: true } as never);
  deps.classifyIssueResult.mockReturnValue({ state: "ISSUED" } as never);
  deps.recordIssueState.mockResolvedValue(undefined as never);
  db.auditLogCreate.mockResolvedValue({ id: "log-1" } as never);
  db.notificationCreate.mockResolvedValue({ id: "notif-1" } as never);
  db.userFindUnique.mockResolvedValue({ identityStatus: "VERIFIED" } as never);
  stubExam();
});

describe("POST /api/admin/exams/[id]/publish-results", () => {
  it("401 si non admin, sans lire les copies", async () => {
    deps.getAdminUser.mockResolvedValue(null as never);
    const res = await callPublish();
    expect(res.status).toBe(401);
    expect(db.sessionFindMany).not.toHaveBeenCalled();
  });

  it("404 si l'examen n'existe pas", async () => {
    db.examFindUnique.mockResolvedValue(null as never);
    const res = await callPublish();
    expect(res.status).toBe(404);
  });

  it("publie toutes les copies corrigées non publiées, avec audit + notif + attestation", async () => {
    db.sessionFindMany.mockResolvedValue([
      {
        id: "s1",
        userId: "u1",
        status: "GRADED",
        finalScore: 80,
        candidate: { id: "u1", name: "A", email: "a@example.com" },
      },
      {
        id: "s2",
        userId: "u2",
        status: "COMPLETED",
        finalScore: 40,
        candidate: { id: "u2", name: "B", email: "b@example.com" },
      },
    ] as never);
    db.sessionUpdateMany.mockResolvedValue({ count: 1 } as never);

    const res = await callPublish();
    const body = await res.json();

    expect(res.status).toBe(200);
    expect(body.published).toBe(2);
    expect(body.ids).toEqual(["s1", "s2"]);
    expect(db.sessionFindMany).toHaveBeenCalledWith({
      where: { examId: "exam-1", status: { in: ["GRADED", "COMPLETED"] }, resultsPublishedAt: null },
      select: expect.anything(),
    });
    expect(db.auditLogCreate).toHaveBeenCalledTimes(2);
    expect(db.notificationCreate).toHaveBeenCalledTimes(2);
    // Admis vérifié → tentative d'émission ; échoué → pas d'émission.
    expect(deps.issueExamAttestation).toHaveBeenCalledTimes(1);
    expect(deps.issueExamAttestation).toHaveBeenCalledWith("s1");
    expect(deps.sendExamResults).toHaveBeenCalledTimes(2);
  });

  it("0 publié si aucune copie en attente", async () => {
    db.sessionFindMany.mockResolvedValue([]);
    const res = await callPublish();
    const body = await res.json();
    expect(res.status).toBe(200);
    expect(body.published).toBe(0);
    expect(db.sessionUpdateMany).not.toHaveBeenCalled();
  });

  it("ignore une copie modifiée entre-temps (concurrence), sans notifier", async () => {
    db.sessionFindMany.mockResolvedValue([
      {
        id: "s1",
        userId: "u1",
        status: "GRADED",
        finalScore: 80,
        candidate: { id: "u1", name: "A", email: "a@example.com" },
      },
    ] as never);
    db.sessionUpdateMany.mockResolvedValue({ count: 0 } as never);

    const res = await callPublish();
    expect((await res.json()).published).toBe(0);
    expect(db.auditLogCreate).not.toHaveBeenCalled();
    expect(db.notificationCreate).not.toHaveBeenCalled();
  });
});
