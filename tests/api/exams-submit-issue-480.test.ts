import { vi, describe, it, expect, beforeEach } from "vitest";

const db = vi.hoisted(() => ({
  examFindUnique: vi.fn(),
  enrollmentFindUnique: vi.fn(),
  userFindUnique: vi.fn(),
  sessionFindFirst: vi.fn(),
  sessionUpdateMany: vi.fn(),
  partFindFirst: vi.fn(),
  partFindMany: vi.fn(),
}));

vi.mock("@/lib/prisma", () => {
  // #474 — la persistance passe par une transaction Prisma ; le mock doit
  // offrir $transaction pour reproduire l'écriture atomique session + audit.
  const prismaMock: any = {
    exam: { findUnique: db.examFindUnique },
    examEnrollment: { findUnique: db.enrollmentFindUnique },
    user: { findUnique: db.userFindUnique },
    examSession: {
      findFirst: db.sessionFindFirst,
      updateMany: db.sessionUpdateMany,
    },
    examPart: {
      findFirst: db.partFindFirst,
      findMany: db.partFindMany,
    },
  };
  prismaMock.$transaction = vi.fn(async (fn: (tx: any) => unknown) =>
    fn(prismaMock),
  );
  return { prisma: prismaMock };
});

const deps = vi.hoisted(() => ({
  getCurrentUser: vi.fn(),
  getAdminUser: vi.fn(),
  applyRateLimitByUser: vi.fn(),
  createAuditLog: vi.fn(),
  deleteDraft: vi.fn(),
  issueExamAttestation: vi.fn(),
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

import { POST } from "../../app/api/exams/[id]/submit/route";
import { makeRequest } from "../helpers/request";

const EXAM_ID = "exam-480";
const OPEN_Q = "open-q-1";
const OPEN_OPTIONAL_Q = "open-q-2";

function callSubmit(body: unknown) {
  return POST(makeRequest(body), {
    params: Promise.resolve({ id: EXAM_ID }),
  });
}

function openText(length: number): string {
  return "a".repeat(length);
}

function examConfig(overrides: Record<string, unknown> = {}) {
  return {
    id: EXAM_ID,
    title: "Examen de samedi",
    type: "OFFICIAL",
    status: "PUBLISHED",
    scheduledAt: new Date(Date.now() - 3_600_000),
    opensOn: new Date(Date.now() - 3_600_000),
    duration: 3600,
    part1Points: 20,
    part2Points: 0,
    part3Points: 0,
    totalPoints: 20,
    part1Enabled: true,
    part2Enabled: false,
    part3Enabled: false,
    passingScore: 65,
    showResults: true,
    formationId: null,
    ...overrides,
  };
}

function inProgressSession() {
  return {
    id: "session-480",
    startedAt: new Date(Date.now() - 600_000),
    status: "IN_PROGRESS",
    submittedAt: null,
    expiresAt: null,
  };
}

/** Partie 1 OPEN, avec une question obligatoire et une facultative. */
function openPart1() {
  return {
    id: "part-open-1",
    order: 1,
    type: "OPEN",
    points: 20,
    title: "Partie 1 — questions ouvertes",
    questions: [
      {
        id: OPEN_Q,
        type: "OPEN",
        isRequired: true,
        points: 20,
        options: [{ id: "corrige-secret", isCorrect: true }],
      },
      {
        id: OPEN_OPTIONAL_Q,
        type: "OPEN",
        isRequired: false,
        points: 0,
        options: [],
      },
    ],
  };
}

beforeEach(() => {
  vi.resetAllMocks();
  deps.getCurrentUser.mockResolvedValue({ id: "user-480" } as never);
  deps.getAdminUser.mockResolvedValue(null as never);
  deps.applyRateLimitByUser.mockResolvedValue({ allowed: true } as never);
  deps.createAuditLog.mockResolvedValue(undefined as never);
  deps.deleteDraft.mockResolvedValue(true as never);
  deps.issueExamAttestation.mockResolvedValue({ created: true } as never);
  db.examFindUnique.mockResolvedValue(examConfig() as never);
  db.enrollmentFindUnique.mockResolvedValue({
    id: "enrollment-480",
    status: "ACTIVE",
  } as never);
  db.userFindUnique.mockResolvedValue({ identityStatus: "VERIFIED" } as never);
  db.sessionFindFirst.mockResolvedValue(inProgressSession() as never);
  db.sessionUpdateMany.mockResolvedValue({ count: 1 } as never);
  db.partFindFirst.mockResolvedValue(null as never);
  db.partFindMany.mockResolvedValue([openPart1()] as never);
});

describe("#480 — soumission OPEN sans notation automatique", () => {
  it("201 PENDING_REVIEW : aucune note automatique, réponse intégralement conservée", async () => {
    const answer = "Analyse détaillée de la situation présentée.".repeat(12);
    const res = await callSubmit({ answers: { [OPEN_Q]: answer } });

    expect(res.status).toBe(201);
    const body = await res.json();
    expect(body.status).toBe("PENDING_REVIEW");
    expect(body.scorePart1).toBeNull();
    expect(body.totalScore).toBeNull();
    expect(body.finalScore).toBeNull();
    expect(deps.issueExamAttestation).not.toHaveBeenCalled();

    const update = db.sessionUpdateMany.mock.calls[0][0];
    expect(update.data.status).toBe("PENDING_REVIEW");
    expect(update.data.gradedAt).toBeNull();
    expect(update.data.scorePart1).toBe(0);
    expect(update.data.answers[OPEN_Q]).toBe(answer);
    expect(
      deps.createAuditLog.mock.calls.filter(
        (call: any[]) => call[0]?.action === "EXAM_SUBMITTED",
      ),
    ).toHaveLength(1);
    expect(deps.createAuditLog.mock.calls[0][0].newValue).toMatchObject({
      gradingMode: "MANUAL",
      manualReview: true,
      status: "PENDING_REVIEW",
    });
  });

  it("partie 1 OPEN reste manuelle même avec part1AutoGrade: true", async () => {
    db.examFindUnique.mockResolvedValue(
      examConfig({ part1AutoGrade: true }) as never,
    );
    const res = await callSubmit({ answers: { [OPEN_Q]: "réponse" } });

    expect(res.status).toBe(201);
    expect((await res.json()).status).toBe("PENDING_REVIEW");
    expect(db.sessionUpdateMany.mock.calls[0][0].data.scorePart1).toBe(0);
  });

  it("ignore tout indicateur de correction envoyé par le navigateur", async () => {
    const res = await callSubmit({
      answers: { [OPEN_Q]: "réponse" },
      gradingMode: "AUTO",
      autoGrade: true,
      part1AutoGrade: true,
      manualGrading: false,
      scorePart1: 20,
    });

    expect(res.status).toBe(201);
    const body = await res.json();
    expect(body.status).toBe("PENDING_REVIEW");
    expect(body.scorePart1).toBeNull();
    expect(db.sessionUpdateMany.mock.calls[0][0].data.scorePart1).toBe(0);
  });

  it("422 si la question obligatoire ouverte est vide", async () => {
    const res = await callSubmit({ answers: { [OPEN_Q]: "   " } });

    expect(res.status).toBe(422);
    const body = await res.json();
    expect(body.code).toBe("INCOMPLETE_REQUIRED");
    expect(body.missing[0]).toMatchObject({ questionId: OPEN_Q, number: 1 });
    expect(db.sessionUpdateMany).not.toHaveBeenCalled();
  });

  it("201 avec une question facultative vide, conservée telle quelle", async () => {
    const res = await callSubmit({
      answers: { [OPEN_Q]: "réponse", [OPEN_OPTIONAL_Q]: "" },
    });

    expect(res.status).toBe(201);
    const update = db.sessionUpdateMany.mock.calls[0][0];
    expect(update.data.answers[OPEN_OPTIONAL_Q]).toBe("");
  });

  it("400 UNKNOWN_ANSWER_KEY pour une clé appartenant à un autre examen", async () => {
    const res = await callSubmit({
      answers: { [OPEN_Q]: "réponse", "question-autre-examen": "x" },
    });

    expect(res.status).toBe(400);
    expect((await res.json()).code).toBe("UNKNOWN_ANSWER_KEY");
    expect(db.sessionUpdateMany).not.toHaveBeenCalled();
  });

  it("400 pour un indicateur de correction glissé dans answers", async () => {
    const res = await callSubmit({
      answers: { [OPEN_Q]: "réponse", part1AutoGrade: false },
    });

    expect(res.status).toBe(400);
    expect((await res.json()).code).toBe("UNKNOWN_ANSWER_KEY");
  });

  it("400 ANSWER_TOO_LONG au-delà de 20 000 caractères, sans troncature", async () => {
    const res = await callSubmit({
      answers: { [OPEN_Q]: openText(20_001) },
    });

    expect(res.status).toBe(400);
    const body = await res.json();
    expect(body.code).toBe("ANSWER_TOO_LONG");
    expect(body.message).toContain("Aucune troncature");
    expect(db.sessionUpdateMany).not.toHaveBeenCalled();
  });

  it("201 et conservation exacte à la limite de 20 000 caractères", async () => {
    const answer = openText(20_000);
    const res = await callSubmit({ answers: { [OPEN_Q]: answer } });

    expect(res.status).toBe(201);
    expect(db.sessionUpdateMany.mock.calls[0][0].data.answers[OPEN_Q]).toBe(
      answer,
    );
  });

  it("400 ANSWERS_TOO_LARGE au-delà de 1 Mo global", async () => {
    const res = await callSubmit({
      answers: { [OPEN_Q]: openText(1_000_001) },
    });

    expect(res.status).toBe(400);
    const body = await res.json();
    expect(body.code).toBe("ANSWERS_TOO_LARGE");
    expect(body.message).toContain("tronquée");
    expect(db.sessionUpdateMany).not.toHaveBeenCalled();
  });

  it("snapshot figé sans corrigé ni note, réponse candidat sans corrigé", async () => {
    const res = await callSubmit({ answers: { [OPEN_Q]: "réponse" } });
    expect(res.status).toBe(201);

    const persisted = db.sessionUpdateMany.mock.calls[0][0].data.answers;
    const serialized = JSON.stringify(persisted);
    expect(persisted._customBareme).toMatchObject({ version: 1, maxPart2: 20 });
    expect(serialized).not.toContain("isCorrect");
    expect(serialized).not.toContain("corrige-secret");
    expect(serialized).not.toContain("modelAnswer");
    expect(serialized).not.toContain("gradingNotes");

    const body = await res.json();
    expect(JSON.stringify(body)).not.toContain("corrige-secret");
    expect(body).not.toHaveProperty("_customBareme");
  });
});

describe("#480 — verrouillage après soumission et idempotence", () => {
  it("retry après soumission : rejeu idempotent 200, aucun nouvel effet métier (#474)", async () => {
    db.sessionFindFirst.mockResolvedValue({
      ...inProgressSession(),
      status: "PENDING_REVIEW",
      submittedAt: new Date(),
    } as never);

    const res = await callSubmit({ answers: { [OPEN_Q]: "réponse" } });

    expect(res.status).toBe(200);
    expect(res.headers.get("X-Submission-Replayed")).toBe("true");
    expect((await res.json()).replayed).toBe(true);
    expect(db.sessionUpdateMany).not.toHaveBeenCalled();
    expect(deps.deleteDraft).not.toHaveBeenCalled();
    expect(deps.createAuditLog).not.toHaveBeenCalled();
  });

  it("double clic : une seule écriture, modification ultérieure refusée", async () => {
    // La route lit la session avant ET après l'écriture : on simule une copie
    // verrouillée dès que l'update conditionnel a réussi.
    let submitted = false;
    db.sessionFindFirst.mockImplementation(() =>
      Promise.resolve(
        submitted
          ? {
              ...inProgressSession(),
              status: "PENDING_REVIEW",
              submittedAt: new Date(),
            }
          : inProgressSession(),
      ),
    );
    db.sessionUpdateMany.mockImplementation(async () => {
      submitted = true;
      return { count: 1 };
    });

    const first = await callSubmit({ answers: { [OPEN_Q]: "première copie" } });
    expect(first.status).toBe(201);
    expect(db.sessionUpdateMany.mock.calls[0][0].data.answers[OPEN_Q]).toBe(
      "première copie",
    );

    const second = await callSubmit({ answers: { [OPEN_Q]: "modification" } });
    // #474 — la copie verrouillée est récupérée (200 + `replayed`) sans
    // réécriture : le candidat ne peut pas modifier sa copie.
    expect(second.status).toBe(200);
    expect((await second.json()).replayed).toBe(true);
    expect(db.sessionUpdateMany).toHaveBeenCalledTimes(1);
    expect(
      deps.createAuditLog.mock.calls.filter(
        (call: any[]) => call[0]?.action === "EXAM_SUBMITTED",
      ),
    ).toHaveLength(1);
    expect(deps.deleteDraft).toHaveBeenCalledTimes(1);
  });

  it("409 si la garde conditionnelle perd la course (updateMany count 0)", async () => {
    db.sessionUpdateMany.mockResolvedValue({ count: 0 } as never);
    const res = await callSubmit({ answers: { [OPEN_Q]: "réponse" } });

    expect(res.status).toBe(409);
    expect((await res.json()).code).toBe("ALREADY_SUBMITTED");
    expect(deps.deleteDraft).not.toHaveBeenCalled();
    expect(deps.createAuditLog).not.toHaveBeenCalled();
  });
});
