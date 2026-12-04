import { vi, describe, it, expect, beforeEach } from "vitest";

const db = vi.hoisted(() => ({
  sessionFindUnique: vi.fn(),
  userFindUnique: vi.fn(),
  attestationFindFirst: vi.fn(),
}));
const deps = vi.hoisted(() => ({ getCurrentUser: vi.fn() }));

vi.mock("@/lib/prisma", () => ({
  prisma: {
    examSession: { findUnique: db.sessionFindUnique },
    user: { findUnique: db.userFindUnique },
    attestation: { findFirst: db.attestationFindFirst },
  },
}));
vi.mock("@/lib/auth", () => ({ getCurrentUser: deps.getCurrentUser }));

import { NextRequest } from "next/server";
import { GET } from "../../app/api/user/results/[id]/route";

function call() {
  return GET(new NextRequest("http://localhost/api/user/results/s1"), {
    params: Promise.resolve({ id: "s1" }),
  });
}

function stub(overrides: Record<string, unknown> = {}) {
  db.userFindUnique.mockResolvedValue({ identityStatus: "VERIFIED" } as never);
  db.attestationFindFirst.mockResolvedValue(null as never);
  db.sessionFindUnique.mockResolvedValue({
    id: "s1",
    userId: "u1",
    status: "GRADED",
    totalScore: 18,
    finalScore: 90,
    score: 18,
    scorePart1: 0,
    scorePart2: 18,
    scorePart3: 0,
    internshipScore: 0,
    resultsPublishedAt: null,
    submittedAt: new Date("2026-12-02T15:30:00Z"),
    gradedAt: new Date("2026-12-03T10:00:00Z"),
    observations: "À ne jamais exposer",
    answers: {
      q1: "20,8 kg/j",
      _customBareme: { totalMax: 20 },
    },
    exam: {
      id: "exam-1",
      title: "Blanc n°1",
      name: "Blanc n°1",
      type: "MOCK",
      passingScore: 70,
      showResults: false,
      part1Points: 0,
      part2Points: 20,
      part3Points: 0,
      totalPoints: 20,
      parts: [
        {
          id: "part-1",
          order: 1,
          title: "Partie B",
          type: "OPEN",
          points: 20,
          questions: [
            {
              id: "q1",
              text: "Ration quotidienne ?",
              points: 2,
              order: 1,
              modelAnswer: "20,79 kg/j",
              gradingNotes: "1 pt formule + 1 pt calcul",
              options: [],
            },
          ],
        },
      ],
    },
    ...overrides,
  } as never);
}

beforeEach(() => {
  vi.clearAllMocks();
  deps.getCurrentUser.mockResolvedValue({ id: "u1" } as never);
});

describe("GET /api/user/results/[id] — publication par copie", () => {
  it("sans publication, rien de probant ne sort", async () => {
    stub();
    const body = await (await call()).json();
    expect(body.gradesVisible).toBe(false);
    expect(body.finalScore).toBeNull();
    expect(body.score).toBeNull();
    expect(body.correction).toEqual([]);
    expect(JSON.stringify(body)).not.toContain("À ne jamais exposer");
    expect(JSON.stringify(body)).not.toContain("20,79 kg/j");
  });

  it("après publication de la copie, note et corrigé détaillé sont exposés", async () => {
    stub({ resultsPublishedAt: new Date("2026-12-03T12:00:00Z") });
    const body = await (await call()).json();
    expect(body.gradesVisible).toBe(true);
    expect(body.showResults).toBe(false); // réglage global inchangé
    expect(body.finalScore).toBe(90);
    expect(body.correction).toHaveLength(1);
    expect(body.correction[0]).toMatchObject({
      expected: "20,79 kg/j",
      gradingNotes: "1 pt formule + 1 pt calcul",
      answer: ["20,8 kg/j"],
    });
    expect(body.observations).toBeNull();
    expect(JSON.stringify(body)).not.toContain("À ne jamais exposer");
  });

  it("une publication ne lève pas la délibération", async () => {
    stub({
      status: "PENDING_REVIEW",
      resultsPublishedAt: new Date("2026-12-03T12:00:00Z"),
    });
    const body = await (await call()).json();
    expect(body.gradesVisible).toBe(false);
    expect(body.finalScore).toBeNull();
    expect(body.correction).toEqual([]);
  });
});
