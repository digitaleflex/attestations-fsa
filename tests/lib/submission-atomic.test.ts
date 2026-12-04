// #474 — Tests unitaires de l'outil d'atomicité de la soumission.
// Le faux client `$transaction` simule un rollback : après une exception dans
// la callback, aucune écriture n'est considérée comme committée.
import { vi, describe, it, expect, beforeEach } from "vitest";

const db = vi.hoisted(() => ({
  updateMany: vi.fn(),
  findFirst: vi.fn(),
  audit: vi.fn(),
  deleteDraft: vi.fn(),
  transaction: vi.fn(),
}));

vi.mock("@/lib/prisma", () => ({
  prisma: {
    $transaction: (fn: (tx: unknown) => Promise<unknown>) => db.transaction(fn),
    examSession: { findFirst: db.findFirst },
  },
}));

vi.mock("@/lib/audit", () => ({ createAuditLog: db.audit }));

vi.mock("@/lib/exam-draft", () => ({ deleteDraft: db.deleteDraft }));

import {
  commitSubmission,
  deliverSubmissionAuditWithRetry,
  deleteDraftAfterCommit,
  isReplayableSubmittedStatus,
  loadSubmittedSubmission,
  type CommitSubmissionInput,
} from "@/lib/exams/submission-atomic";

const input: CommitSubmissionInput = {
  sessionId: "session-1",
  examId: "exam-1",
  userId: "user-1",
  status: "GRADED",
  submittedAt: new Date("2026-12-04T10:00:00Z"),
  gradedAt: new Date("2026-12-04T10:00:00Z"),
  answers: { q1: "o1" } as never,
  scores: { scorePart1: 20, score: 20, totalScore: 20, finalScore: 100 },
  audit: { newValue: { status: "GRADED" }, ipAddress: "127.0.0.1" },
};

/** Client factice : toute erreur dans la callback annule l'écriture. */
function fakeClient() {
  let aborted = false;
  const tx = {
    examSession: {
      updateMany: async (args: unknown) => {
        if (aborted) throw new Error("transaction aborted");
        return db.updateMany(args);
      },
    },
    auditLog: { create: vi.fn() },
  };
  db.transaction.mockImplementation(async (fn: (tx: unknown) => Promise<unknown>) => {
    try {
      return await fn(tx);
    } catch (error) {
      aborted = true;
      throw error;
    }
  });
  return tx;
}

beforeEach(() => {
  vi.resetAllMocks();
  db.updateMany.mockResolvedValue({ count: 1 });
  db.audit.mockResolvedValue({ id: "audit-1" });
  db.deleteDraft.mockResolvedValue(true);
});

describe("commitSubmission (#474)", () => {
  it("exécute updateMany ET l'audit dans une seule transaction", async () => {
    const tx = fakeClient();
    const result = await commitSubmission(input);

    expect(db.transaction).toHaveBeenCalledTimes(1);
    expect(result.committed).toBe(true);
    expect(db.updateMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: {
          id: "session-1",
          status: { in: ["IN_PROGRESS", "PENDING"] },
          submittedAt: null,
        },
      }),
    );
    // Le journal est strict : une panne ne peut pas être avalée.
    expect(db.audit).toHaveBeenCalledWith(
      expect.objectContaining({ action: "EXAM_SUBMITTED", resource: "EXAM" }),
      tx,
      { strict: true },
    );
  });

  it("une panne d'audit fait lever (rollback) : jamais de session soumise sans trace", async () => {
    fakeClient();
    db.audit.mockRejectedValueOnce(new Error("audit DB down"));

    await expect(commitSubmission(input)).rejects.toThrow("audit DB down");
    expect(db.transaction).toHaveBeenCalledTimes(1);
  });

  it("concurrence perdue (count 0) : aucune écriture d'audit", async () => {
    fakeClient();
    db.updateMany.mockResolvedValue({ count: 0 });

    const result = await commitSubmission(input);

    expect(result).toEqual({
      committed: false,
      session: null,
      auditDeliveryFailed: false,
    });
    expect(db.audit).not.toHaveBeenCalled();
  });

  it("un audit externe est livré APRÈS la transaction, avec retry borné", async () => {
    fakeClient();
    const deliver = vi.fn().mockResolvedValue(undefined);

    await commitSubmission(input, { auditDelivery: { deliver }, auditDeliveryAttempts: 2 });

    expect(db.transaction).toHaveBeenCalledTimes(1);
    expect(deliver).toHaveBeenCalledTimes(1);
    expect(deliver).toHaveBeenCalledWith(
      expect.objectContaining({ sessionId: "session-1", action: "EXAM_SUBMITTED" }),
    );
  });
});

describe("livraison d'audit externe et nettoyage du brouillon", () => {
  it("relivre jusqu'au succès puis s'arrête", async () => {
    const deliver = vi
      .fn()
      .mockRejectedValueOnce(new Error("down"))
      .mockRejectedValueOnce(new Error("down"))
      .mockResolvedValue(undefined);

    const ok = await deliverSubmissionAuditWithRetry(
      { deliver },
      {
        userId: "user-1",
        action: "EXAM_SUBMITTED",
        resource: "EXAM",
        resourceId: "exam-1",
        sessionId: "session-1",
        newValue: {},
        ipAddress: null,
      },
      3,
    );

    expect(ok).toBe(true);
    expect(deliver).toHaveBeenCalledTimes(3);
  });

  it("renvoie false après épuisement des tentatives (trace DB conservée)", async () => {
    const deliver = vi.fn().mockRejectedValue(new Error("down"));
    const ok = await deliverSubmissionAuditWithRetry(
      { deliver },
      {
        userId: "user-1",
        action: "EXAM_SUBMITTED",
        resource: "EXAM",
        resourceId: "exam-1",
        sessionId: "session-1",
        newValue: {},
        ipAddress: null,
      },
      2,
    );
    expect(ok).toBe(false);
    expect(deliver).toHaveBeenCalledTimes(2);
  });

  it("retente la suppression du brouillon après une panne Redis", async () => {
    const remove = vi
      .fn()
      .mockRejectedValueOnce(new Error("redis down"))
      .mockResolvedValue(true);

    const deleted = await deleteDraftAfterCommit("exam-1", "user-1", {
      deleteFn: remove,
    });

    expect(deleted).toBe(true);
    expect(remove).toHaveBeenCalledTimes(2);
  });

  it("ne lève jamais si Redis reste indisponible", async () => {
    const remove = vi.fn().mockResolvedValue(false);
    const deleted = await deleteDraftAfterCommit("exam-1", "user-1", {
      deleteFn: remove,
    });
    expect(deleted).toBe(false);
    expect(remove).toHaveBeenCalledTimes(2);
  });
});

describe("loadSubmittedSubmission — récupération idempotente", () => {
  it("ne rejoue que les statuts issus d'une soumission", () => {
    expect(isReplayableSubmittedStatus("GRADED")).toBe(true);
    expect(isReplayableSubmittedStatus("PENDING_REVIEW")).toBe(true);
    expect(isReplayableSubmittedStatus("COMPLETED")).toBe(false);
    expect(isReplayableSubmittedStatus("ARCHIVED")).toBe(false);
    expect(isReplayableSubmittedStatus(null)).toBe(false);
  });

  it("retourne la session soumise avec son filtre conditionnel", async () => {
    const saved = {
      id: "session-1",
      status: "GRADED",
      scorePart1: 20,
      totalScore: 20,
      finalScore: 100,
      submittedAt: new Date(),
    };
    db.findFirst.mockResolvedValue(saved);

    expect(await loadSubmittedSubmission("exam-1", "user-1")).toEqual(saved);
    expect(db.findFirst).toHaveBeenCalledWith({
      where: {
        examId: "exam-1",
        userId: "user-1",
        submittedAt: { not: null },
        status: { in: ["PENDING_REVIEW", "GRADED"] },
      },
      select: {
        id: true,
        status: true,
        scorePart1: true,
        totalScore: true,
        finalScore: true,
        submittedAt: true,
      },
    });
  });

  it("refuse une session encore ouverte même si le mock SQL la renvoie", async () => {
    db.findFirst.mockResolvedValue({
      id: "session-1",
      status: "IN_PROGRESS",
      submittedAt: null,
      scorePart1: 0,
      totalScore: 0,
      finalScore: 0,
    });
    expect(await loadSubmittedSubmission("exam-1", "user-1")).toBeNull();
  });
});
