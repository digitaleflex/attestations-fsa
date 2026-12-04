import { vi, describe, it, expect, beforeEach } from "vitest";

const db = vi.hoisted(() => ({
  userFindUnique: vi.fn(),
  examFindMany: vi.fn(),
  enrollmentFindMany: vi.fn(),
  sessionFindMany: vi.fn(),
  // Compteurs globaux SQL (#489) : ligne générique, les stats ne sont pas
  // assertées ici ; le barème ciblé est vide dans ces scénarios.
  queryRaw: vi.fn(async (sql: unknown) => {
    const text = String(
      (sql as { strings?: string[] })?.strings?.join(" ") ?? sql,
    );
    if (text.includes("available")) {
      return [
        { sessions: 1, completed: 1, inProgress: 0, passed: 1, available: 0 },
      ];
    }
    return [];
  }),
}));

vi.mock("@/lib/prisma", () => ({
  prisma: {
    user: { findUnique: db.userFindUnique },
    exam: { findMany: db.examFindMany },
    examEnrollment: { findMany: db.enrollmentFindMany },
    examSession: { findMany: db.sessionFindMany },
    $queryRaw: db.queryRaw,
  },
}));

const deps = vi.hoisted(() => ({
  getCurrentUser: vi.fn(),
  applyRateLimitByUser: vi.fn(),
}));

vi.mock("@/lib/auth", () => ({ getCurrentUser: deps.getCurrentUser }));
vi.mock("@/lib/rate-limit", () => ({ applyRateLimitByUser: deps.applyRateLimitByUser }));

import { GET } from "../../app/api/user/exams/route";

function callExams() {
  return GET(new Request("http://localhost/api/user/exams"));
}

const exam = (showResults: boolean) => ({
  id: "exam-1",
  title: "Blanc piscicole",
  name: "Blanc piscicole",
  description: "Énoncé",
  totalPoints: 20,
  passingScore: 70,
  duration: 2400,
  part1Points: 0,
  part2Points: 20,
  part3Points: 0,
  part1Enabled: false,
  part2Enabled: true,
  part3Enabled: false,
  part1Questions: 0,
  part2Questions: 9,
  showResults,
  type: "MOCK",
  status: "PUBLISHED",
  scheduledAt: new Date("2026-01-01T15:30:00Z"),
  opensOn: new Date("2025-12-31T23:00:00Z"),
});

function stub(showResults: boolean) {
  db.userFindUnique.mockResolvedValue({ id: "user-1", identityStatus: "VERIFIED" } as never);
  db.examFindMany.mockResolvedValue([] as never);
  db.enrollmentFindMany.mockResolvedValue([] as never);
  db.sessionFindMany.mockResolvedValue([
    {
      id: "session-1",
      examId: "exam-1",
      totalScore: 18,
      finalScore: 90,
      submittedAt: new Date("2026-01-01T16:00:00Z"),
      status: "GRADED",
      answers: null,
      exam: exam(showResults),
    },
  ] as never);
}

beforeEach(() => {
  vi.clearAllMocks();
  deps.getCurrentUser.mockResolvedValue({ id: "user-1" } as never);
  deps.applyRateLimitByUser.mockResolvedValue({ allowed: true } as never);
});

describe("GET /api/user/exams — masquage showResults", () => {
  it("showResults=true expose la note et la réussite", async () => {
    stub(true);
    const res = await callExams();
    const body = await res.json();
    expect(res.status).toBe(200);
    const completed = body.exams.find((e: { id: string }) => e.id === "exam-1");
    expect(completed).toBeDefined();
    expect(completed.score).toBe(18);
    expect(completed.finalScore).toBe(90);
    expect(completed.passed).toBe(true);
  });

  it("showResults=false masque note, pourcentage et réussite", async () => {
    stub(false);
    const res = await callExams();
    const body = await res.json();
    const completed = body.exams.find((e: { id: string }) => e.id === "exam-1");
    expect(completed.status).toBe("COMPLETED");
    expect(completed.score).toBeNull();
    expect(completed.finalScore).toBeNull();
    expect(completed.passed).toBeNull();
  });
});
