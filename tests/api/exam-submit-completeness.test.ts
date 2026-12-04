import { vi, describe, it, expect, beforeEach } from "vitest";

const db = vi.hoisted(() => ({
  examFindUnique: vi.fn(),
  enrollmentFindUnique: vi.fn(),
  existingSession: vi.fn(),
  updatedSession: vi.fn(),
  partFindFirst: vi.fn(),
  partFindMany: vi.fn(),
  sessionUpdateMany: vi.fn(),
  userFindUnique: vi.fn(),
}));

vi.mock("@/lib/prisma", () => ({
  prisma: {
    // #474 — callback de transaction rejouée sur les mocks partagés.
    $transaction: (fn: (tx: unknown) => Promise<unknown>) =>
      fn({
        examSession: {
          updateMany: (...args: unknown[]) => db.sessionUpdateMany(...args),
          findFirst: (...args: unknown[]) => db.existingSession(...args),
        },
        auditLog: { create: vi.fn() },
      }),
    exam: { findUnique: db.examFindUnique },
    examEnrollment: { findUnique: db.enrollmentFindUnique },
    examSession: {
      // 1er appel : session existante ; 2e : relecture après update.
      findFirst: vi
        .fn()
        .mockImplementation((...args: unknown[]) => db.existingSession(...(args as [])))
        .mockImplementationOnce((...args: unknown[]) => db.existingSession(...(args as [])))
        .mockImplementationOnce((...args: unknown[]) => db.updatedSession(...(args as []))),
      updateMany: db.sessionUpdateMany,
    },
    examPart: {
      findFirst: db.partFindFirst,
      findMany: db.partFindMany,
    },
    user: { findUnique: db.userFindUnique },
  },
}));

const deps = vi.hoisted(() => ({
  getCurrentUser: vi.fn(),
  getAdminUser: vi.fn(),
  createAuditLog: vi.fn(),
  deleteDraft: vi.fn(),
}));

vi.mock("@/lib/auth", () => ({
  getCurrentUser: deps.getCurrentUser,
  getAdminUser: deps.getAdminUser,
}));
vi.mock("@/lib/audit", () => ({ createAuditLog: deps.createAuditLog }));
vi.mock("@/lib/exam-draft", () => ({ deleteDraft: deps.deleteDraft }));
vi.mock("@/lib/rate-limit", () => ({
  applyRateLimitByUser: vi.fn(async () => ({ allowed: true, response: null })),
}));

import { POST } from "../../app/api/exams/[id]/submit/route";
import { makeRequest } from "../helpers/request";

const EXAM_ID = "exam-1";
const Q1 = "q-required-1";
const Q2 = "q-optional-2";
const Q3 = "q-required-3";

function qcmPart() {
  return {
    id: "part-1",
    type: "QCM",
    points: 20,
    questions: [
      { id: Q1, type: "SINGLE_CHOICE", isRequired: true, options: [{ id: "o1a", isCorrect: true }] },
      { id: Q2, type: "SINGLE_CHOICE", isRequired: false, options: [{ id: "o2a", isCorrect: true }] },
      { id: Q3, type: "SINGLE_CHOICE", isRequired: true, options: [{ id: "o3a", isCorrect: true }] },
    ],
  };
}

function callSubmit(answers: Record<string, string>) {
  return POST(makeRequest({ answers }), {
    params: Promise.resolve({ id: EXAM_ID }),
  });
}

beforeEach(() => {
  vi.clearAllMocks();
  deps.getCurrentUser.mockResolvedValue({ id: "user-1" } as never);
  deps.getAdminUser.mockResolvedValue(null as never);
  deps.createAuditLog.mockResolvedValue(undefined as never);
  deps.deleteDraft.mockResolvedValue(undefined as never);
  db.examFindUnique.mockResolvedValue({
    id: EXAM_ID,
    type: "OFFICIAL",
    passingScore: 65,
    formationId: "formation-1",
    duration: 3600,
    status: "PUBLISHED",
    scheduledAt: new Date(Date.now() - 3600_000),
    opensOn: new Date(Date.now() - 3600_000),
    part1Points: 20,
    part2Points: 0,
    part3Points: 0,
    part1Enabled: true,
    part2Enabled: false,
    part3Enabled: false,
    totalPoints: 20,
  } as never);
  db.enrollmentFindUnique.mockResolvedValue({ id: "enr-1", status: "ACTIVE" } as never);
  db.existingSession.mockResolvedValue({
    id: "session-1",
    startedAt: new Date(),
    status: "IN_PROGRESS",
    submittedAt: null,
  } as never);
  // Relecture après update : session corrigée, score nul (mauvaises réponses
  // volontaires → pas d'émission d'attestation dans ces tests).
  db.updatedSession.mockResolvedValue({
    id: "session-1",
    status: "GRADED",
    scorePart1: 0,
    totalScore: 0,
    finalScore: 0,
  } as never);
  db.partFindFirst.mockResolvedValue(qcmPart() as never);
  db.partFindMany.mockResolvedValue([qcmPart()] as never);
  db.sessionUpdateMany.mockResolvedValue({ count: 1 } as never);
  db.userFindUnique.mockResolvedValue({ identityStatus: "VERIFIED" } as never);
});

describe("POST /api/exams/[id]/submit — complétude", () => {
  it("201 quand toutes les réponses sont renseignées", async () => {
    const res = await callSubmit({ [Q1]: "o1a", [Q2]: "o2a", [Q3]: "o3a" });
    expect(res.status).toBe(201);
  });

  it("201 quand seule une facultative manque (notée 0)", async () => {
    const res = await callSubmit({ [Q1]: "o1a", [Q3]: "o3a" });
    expect(res.status).toBe(201);
    const body = (await res.json()) as { status: string };
    expect(body.status).toBe("GRADED");
  });

  it("422 avec une obligatoire manquante (contournement API direct impossible)", async () => {
    const res = await callSubmit({ [Q1]: "o1a", [Q2]: "o2a" });
    expect(res.status).toBe(422);
    const body = (await res.json()) as {
      code: string;
      missing: Array<{ questionId: string; partId: string; number: number }>;
    };
    expect(body.code).toBe("INCOMPLETE_REQUIRED");
    expect(body.missing).toEqual([{ questionId: Q3, partId: "part-1", number: 3 }]);
  });

  it("422 avec plusieurs obligatoires manquantes, dans l'ordre", async () => {
    const res = await callSubmit({});
    expect(res.status).toBe(422);
    const body = (await res.json()) as {
      missing: Array<{ questionId: string; number: number }>;
    };
    expect(body.missing.map((m) => m.questionId)).toEqual([Q1, Q3]);
  });

  it("409 à la seconde soumission (garde anti double traitement)", async () => {
    const first = await callSubmit({ [Q1]: "o1a", [Q2]: "o2a", [Q3]: "o3a" });
    expect(first.status).toBe(201);
    db.sessionUpdateMany.mockResolvedValue({ count: 0 } as never);
    const second = await callSubmit({ [Q1]: "o1a", [Q2]: "o2a", [Q3]: "o3a" });
    expect(second.status).toBe(409);
  });
});
