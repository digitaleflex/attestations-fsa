import { describe, it, expect, beforeEach, vi } from "vitest";

const db = vi.hoisted(() => ({
  examFindUnique: vi.fn(),
  enrollmentFindUnique: vi.fn(),
  userFindUnique: vi.fn(),
  sessionFindFirst: vi.fn(),
}));
const deps = vi.hoisted(() => ({
  getCurrentUser: vi.fn(),
  getAdminUser: vi.fn(),
  // Faux Redis indexé par la clé logique, pour prouver qu'un autre candidat
  // ne peut pas recevoir le brouillon du candidat A.
  drafts: new Map<string, unknown>(),
  loadDraftCalls: [] as Array<[string, string]>,
}));

vi.mock("@/lib/prisma", () => ({
  prisma: {
    exam: { findUnique: db.examFindUnique },
    examEnrollment: { findUnique: db.enrollmentFindUnique },
    user: { findUnique: db.userFindUnique },
    examSession: { findFirst: db.sessionFindFirst },
  },
}));
vi.mock("@/lib/auth", () => ({
  getCurrentUser: deps.getCurrentUser,
  getAdminUser: deps.getAdminUser,
}));
vi.mock("@/lib/rate-limit", () => ({
  applyRateLimitByUser: vi.fn().mockResolvedValue({ allowed: true }),
}));
vi.mock("@/lib/exam-draft", () => ({
  saveDraft: vi.fn(),
  deleteDraft: vi.fn(),
  isValidExamDraft: vi.fn().mockReturnValue(true),
  loadDraft: vi.fn(async (examId: string, userId: string) => {
    deps.loadDraftCalls.push([examId, userId]);
    return deps.drafts.get(`${examId}|${userId}`) ?? null;
  }),
}));

import { GET } from "@/app/api/exams/[id]/draft/route";

const params = { params: Promise.resolve({ id: "exam-1" }) };
const aliceDraft = {
  answers: { q1: "SECRET-ALICE" },
  timeRemaining: 100,
  currentPart: 1,
  lastSync: "2026-06-01T11:00:00.000Z",
};

function request(query = "") {
  return {
    headers: new Map(),
    url: `http://localhost/api/exams/exam-1/draft${query}`,
  } as unknown as Request;
}

beforeEach(() => {
  vi.clearAllMocks();
  deps.loadDraftCalls = [];
  deps.drafts.clear();
  deps.drafts.set("exam-1|candidate-a", aliceDraft);
  deps.getAdminUser.mockResolvedValue(null);
  db.examFindUnique.mockResolvedValue({
    id: "exam-1",
    type: "MOCK",
    status: "PUBLISHED",
    scheduledAt: new Date(Date.now() - 60_000),
  });
  db.enrollmentFindUnique.mockResolvedValue(null);
  db.sessionFindFirst.mockResolvedValue(null);
});

describe("isolation du brouillon candidat (#477)", () => {
  it("un autre candidat ne lit pas le brouillon du candidat A", async () => {
    deps.getCurrentUser.mockResolvedValue({ id: "candidate-b", role: "user" });
    const res = await GET(request(), params);
    expect(res.status).toBe(200);
    expect(await res.json()).toMatchObject({ draft: null, available: true });
    expect(deps.loadDraftCalls).toEqual([["exam-1", "candidate-b"]]);
  });

  it("le candidat A lit son propre brouillon", async () => {
    deps.getCurrentUser.mockResolvedValue({ id: "candidate-a", role: "user" });
    const res = await GET(request(), params);
    const body = await res.json();
    expect(body.draft.answers.q1).toBe("SECRET-ALICE");
    expect(deps.loadDraftCalls).toEqual([["exam-1", "candidate-a"]]);
  });

  it("aucun userId fourni par le client ne peut détourner la lecture", async () => {
    deps.getCurrentUser.mockResolvedValue({ id: "admin-1", role: "admin" });
    deps.getAdminUser.mockResolvedValue({ id: "admin-1", role: "admin" });
    const res = await GET(request("?userId=candidate-a"), params);
    expect(res.status).toBe(200);
    expect((await res.json()).draft).toBeNull();
    expect(deps.loadDraftCalls).toEqual([["exam-1", "admin-1"]]);
  });
});
