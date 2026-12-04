// #474 — Tests de panne de bout en bout sur POST /api/exams/[id]/submit.
//  - échec du journal d'audit avant commit → erreur technique, AUCUNE soumission ;
//  - échec du brouillon Redis après commit → 201 quand même, avec retry ;
//  - réponse perdue après commit → le re-POST retrouve la soumission (idempotent).
import { vi, describe, it, expect, beforeEach } from "vitest";

const db = vi.hoisted(() => ({
  examFindUnique: vi.fn(),
  examPartFindFirst: vi.fn(),
  examPartFindMany: vi.fn(),
  sessionFindFirst: vi.fn(),
  sessionUpdateMany: vi.fn(),
  enrollmentFindUnique: vi.fn(),
  userFindUnique: vi.fn(),
  auditLogCreate: vi.fn(),
}));

vi.mock("@/lib/prisma", () => ({
  prisma: {
    // Simulation de transaction : la callback rejoue sur les mêmes mocks.
    $transaction: (fn: (tx: unknown) => Promise<unknown>) =>
      fn({
        examSession: {
          updateMany: (...args: unknown[]) => db.sessionUpdateMany(...args),
          findFirst: (...args: unknown[]) => db.sessionFindFirst(...args),
        },
        auditLog: { create: (...args: unknown[]) => db.auditLogCreate(...args) },
      }),
    exam: { findUnique: db.examFindUnique },
    examPart: {
      findFirst: db.examPartFindFirst,
      findMany: db.examPartFindMany,
    },
    examSession: {
      findFirst: db.sessionFindFirst,
      updateMany: db.sessionUpdateMany,
    },
    examEnrollment: { findUnique: db.enrollmentFindUnique },
    user: { findUnique: db.userFindUnique },
  },
}));

const deps = vi.hoisted(() => ({
  getCurrentUser: vi.fn(),
  getAdminUser: vi.fn(),
  applyRateLimitByUser: vi.fn(),
  createAuditLog: vi.fn(),
  deleteDraft: vi.fn(),
  issueExamAttestation: vi.fn(),
  createNotification: vi.fn(),
  notifyAllAdmins: vi.fn(),
}));

vi.mock("@/lib/auth", () => ({
  getCurrentUser: deps.getCurrentUser,
  getAdminUser: deps.getAdminUser,
}));
vi.mock("@/lib/rate-limit", () => ({
  applyRateLimitByUser: deps.applyRateLimitByUser,
}));
vi.mock("@/lib/audit", () => ({ createAuditLog: deps.createAuditLog }));
vi.mock("@/lib/exam-draft", () => ({ deleteDraft: deps.deleteDraft }));
vi.mock("@/lib/attestations/issue", () => ({
  issueExamAttestation: deps.issueExamAttestation,
}));
vi.mock("@/lib/notifications", () => ({
  createNotification: deps.createNotification,
  notifyAllAdmins: deps.notifyAllAdmins,
}));

import { POST } from "../../app/api/exams/[id]/submit/route";

function callSubmit() {
  return POST(
    new Request("http://localhost/api/exams/exam-1/submit", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ answers: { q1: "o1" } }),
    }),
    { params: Promise.resolve({ id: "exam-1" }) },
  );
}

function openSession() {
  return {
    id: "session-1",
    startedAt: new Date(Date.now() - 60_000),
    status: "IN_PROGRESS",
    submittedAt: null,
    expiresAt: new Date(Date.now() + 1_800_000),
  };
}

function submittedSession() {
  return {
    id: "session-1",
    status: "GRADED",
    scorePart1: 20,
    totalScore: 20,
    finalScore: 100,
    submittedAt: new Date(),
  };
}

/**
 * État mémoire simulé. L'écriture est seulement « pending » jusqu'à ce que
 * l'audit réussisse : on reproduit ainsi le rollback de la transaction.
 */
const state = vi.hoisted(() => ({
  stored: null as Record<string, unknown> | null,
  pending: null as Record<string, unknown> | null,
}));

beforeEach(() => {
  vi.resetAllMocks();
  state.stored = null;
  state.pending = null;
  deps.getCurrentUser.mockResolvedValue({ id: "user-1" });
  deps.getAdminUser.mockResolvedValue(null);
  deps.applyRateLimitByUser.mockResolvedValue({ allowed: true });
  // Commit simulé : l'écriture de session ne devient visible que si l'audit
  // réussit (exactement le comportement de la transaction Prisma).
  deps.createAuditLog.mockImplementation(async () => {
    if (state.pending) {
      state.stored = state.pending;
      state.pending = null;
    }
    return { id: "audit-1" };
  });
  deps.deleteDraft.mockResolvedValue(true);
  deps.issueExamAttestation.mockResolvedValue({ created: true });
  deps.createNotification.mockResolvedValue({ id: "notif-1" });
  deps.notifyAllAdmins.mockResolvedValue([]);
  db.enrollmentFindUnique.mockResolvedValue({ id: "enr-1", status: "ACTIVE" });
  db.userFindUnique.mockResolvedValue({ identityStatus: "VERIFIED" });
  db.examFindUnique.mockResolvedValue({
    id: "exam-1",
    status: "PUBLISHED",
    scheduledAt: new Date(Date.now() - 60_000),
    type: "OFFICIAL",
    duration: 3600,
    part1Points: 20,
    totalPoints: 20,
    passingScore: 65,
    showResults: true,
    formationId: "formation-1",
  });
  db.examPartFindFirst.mockResolvedValue({
    points: 20,
    questions: [{ id: "q1", type: "SINGLE_CHOICE", options: [{ id: "o1", isCorrect: true }] }],
  });
  db.examPartFindMany.mockResolvedValue([{ order: 1, type: "QCM", points: 20 }]);
  db.sessionFindFirst.mockImplementation(async () => state.stored ?? openSession());
  db.sessionUpdateMany.mockImplementation(async () => {
    if (state.stored) return { count: 0 };
    state.pending = submittedSession();
    return { count: 1 };
  });
});

describe("#474 — pannes de soumission", () => {
  it("échec du journal d'audit : erreur technique, aucune soumission committed", async () => {
    deps.createAuditLog.mockRejectedValueOnce(new Error("audit DB down"));

    const res = await callSubmit();

    expect(res.status).toBe(500);
    expect(state.stored).toBeNull();
    expect(deps.deleteDraft).not.toHaveBeenCalled();
    expect(deps.issueExamAttestation).not.toHaveBeenCalled();
  });

  it("échec Redis transitoire : la soumission reste 201 et la suppression est retentée", async () => {
    deps.deleteDraft
      .mockRejectedValueOnce(new Error("redis down"))
      .mockResolvedValueOnce(true);

    const res = await callSubmit();

    expect(res.status).toBe(201);
    expect((await res.json()).submissionId).toBe("session-1");
    expect(deps.deleteDraft).toHaveBeenCalledTimes(2);
  });

  it("échec Redis définitif : 201 quand même (brouillon inerte via canDraft)", async () => {
    deps.deleteDraft.mockRejectedValue(new Error("redis down"));

    const res = await callSubmit();

    expect(res.status).toBe(201);
    expect(deps.deleteDraft).toHaveBeenCalledTimes(2);
  });

  it("notification post-commit en panne : 201, pas de 500", async () => {
    deps.issueExamAttestation.mockResolvedValueOnce({ created: false, error: "PDF_GENERATION" });
    deps.createNotification.mockRejectedValue(new Error("notification down"));

    const res = await callSubmit();

    expect(res.status).toBe(201);
    expect((await res.json()).attestationPending).toBe(true);
  });

  it("réponse perdue après commit : le re-POST retrouve la soumission sans réécrire", async () => {
    const first = await callSubmit();
    expect(first.status).toBe(201);
    const firstBody = (await first.json()) as { submissionId: string; finalScore: number };

    // Le client n'a jamais reçu la réponse : il réessaie exactement la même
    // requête. Aucune écriture, aucun audit, aucune attestation supplémentaire.
    const second = await callSubmit();
    expect(second.status).toBe(200);
    expect(second.headers.get("x-submission-replayed")).toBe("true");
    const secondBody = (await second.json()) as {
      replayed: boolean;
      submissionId: string;
      finalScore: number;
    };
    expect(secondBody.replayed).toBe(true);
    expect(secondBody.submissionId).toBe(firstBody.submissionId);
    expect(secondBody.finalScore).toBe(firstBody.finalScore);

    expect(db.sessionUpdateMany).toHaveBeenCalledTimes(1);
    expect(
      deps.createAuditLog.mock.calls.filter(
        (call: any[]) => call[0]?.action === "EXAM_SUBMITTED",
      ),
    ).toHaveLength(1);
    expect(deps.issueExamAttestation).toHaveBeenCalledTimes(1);
    expect(deps.deleteDraft).toHaveBeenCalledTimes(1);
  });
});
