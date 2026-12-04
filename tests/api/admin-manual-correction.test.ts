import { vi, describe, it, expect, beforeEach } from "vitest";

const db = vi.hoisted(() => ({
  sessionFindUnique: vi.fn(),
  sessionUpdateMany: vi.fn(),
}));

vi.mock("@/lib/prisma", () => ({
  prisma: {
    examSession: {
      findUnique: db.sessionFindUnique,
      updateMany: db.sessionUpdateMany,
    },
  },
}));

const deps = vi.hoisted(() => ({
  getAdminUser: vi.fn(),
  createAuditLog: vi.fn(),
  createNotification: vi.fn(),
  issueExamAttestation: vi.fn(),
  sendExamResults: vi.fn(),
}));

vi.mock("@/lib/auth", () => ({ getAdminUser: deps.getAdminUser }));
vi.mock("@/lib/audit", () => ({ createAuditLog: deps.createAuditLog }));
vi.mock("@/lib/notifications", () => ({
  createNotification: deps.createNotification,
}));
vi.mock("@/lib/attestations/issue", () => ({
  issueExamAttestation: deps.issueExamAttestation,
}));
vi.mock("@/lib/email", () => ({
  emailService: { sendExamResults: deps.sendExamResults },
}));

import { POST } from "../../app/api/admin/submissions/[id]/correct/route";

// Épreuve à 4 parties OPEN (A–D) : c'est le cas de la correction manuelle #481.
const parts = [
  { id: "pA", order: 1, type: "OPEN", points: 6, title: "Partie A : État actuel" },
  { id: "pB", order: 2, type: "OPEN", points: 6, title: "Partie B : Planification" },
  { id: "pC", order: 3, type: "OPEN", points: 5, title: "Partie C : Bilan" },
  { id: "pD", order: 4, type: "OPEN", points: 3, title: "Partie D : Récolte" },
];

function makeSubmission(overrides: Record<string, unknown> = {}) {
  return {
    id: "sub-481",
    examId: "exam-481",
    userId: "user-481",
    status: "PENDING_REVIEW",
    submittedAt: new Date("2026-09-01T10:00:00Z"),
    scorePart1: 0,
    scorePart2: null,
    scorePart3: null,
    score: 0,
    totalScore: 0,
    internshipScore: 0,
    finalScore: 0,
    answers: {
      _customBareme: { version: 1, maxPart1: 0, maxPart2: 20, maxPart3: 0, totalMax: 20 },
    },
    exam: {
      id: "exam-481",
      title: "Gestion piscicole",
      type: "OFFICIAL",
      showResults: true,
      part1Enabled: false,
      part2Enabled: true,
      part3Enabled: false,
      internshipEnabled: false,
      part1Points: 0,
      part2Points: 20,
      part3Points: 0,
      parts,
      passingScore: 70,
    },
    candidate: {
      id: "user-481",
      name: "Alice",
      email: "alice@example.com",
    },
    ...overrides,
  } as never;
}

function callCorrect(body: unknown) {
  const request = new Request(
    "http://localhost/api/admin/submissions/sub-481/correct",
    {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(body),
    },
  );
  return POST(request, { params: Promise.resolve({ id: "sub-481" }) });
}

beforeEach(() => {
  vi.clearAllMocks();
  deps.getAdminUser.mockResolvedValue({ id: "admin-481" } as never);
  deps.createAuditLog.mockResolvedValue(undefined as never);
  deps.createNotification.mockResolvedValue(undefined as never);
  deps.issueExamAttestation.mockResolvedValue({ created: true } as never);
  deps.sendExamResults.mockResolvedValue(undefined as never);
  db.sessionUpdateMany.mockResolvedValue({ count: 1 } as never);
});

describe("#481 — bornes numériques des notes par partie", () => {
  it("accepte une note à 0 et une note égale au barème", async () => {
    db.sessionFindUnique.mockResolvedValue(makeSubmission());
    const res = await callCorrect({
      partScores: { "1": 0, "2": 6, "3": 5, "4": 3 },
      observations: "Copie relue",
    });
    const json = await res.json();

    expect(res.status).toBe(200);
    expect(json.submission.partScores).toEqual({ "1": 0, "2": 6, "3": 5, "4": 3 });
    expect(json.submission.totalScore).toBe(14);
    expect(db.sessionUpdateMany).toHaveBeenCalledTimes(1);
  });

  it("rejette une note supérieure au barème même en contournant le navigateur", async () => {
    db.sessionFindUnique.mockResolvedValue(makeSubmission());
    const res = await callCorrect({
      partScores: { "1": 7, "2": 6, "3": 5, "4": 3 },
    });
    const json = await res.json();

    expect(res.status).toBe(400);
    expect(json.error).toMatch(/ne peut pas dépasser 6/);
    expect(db.sessionUpdateMany).not.toHaveBeenCalled();
  });

  it("rejette une note non finie et une note négative", async () => {
    db.sessionFindUnique.mockResolvedValue(makeSubmission());
    const inf = await callCorrect({
      partScores: { "1": "Infinity", "2": 6, "3": 5, "4": 3 },
    });
    const negative = await callCorrect({
      partScores: { "1": -1, "2": 6, "3": 5, "4": 3 },
    });

    expect(inf.status).toBe(400);
    expect(negative.status).toBe(400);
    expect(db.sessionUpdateMany).not.toHaveBeenCalled();
  });

  it("ne transforme pas une note absente (null) en zéro", async () => {
    db.sessionFindUnique.mockResolvedValue(makeSubmission());
    const res = await callCorrect({
      partScores: { "1": null, "2": 6, "3": 5, "4": 3 },
    });
    const json = await res.json();

    expect(res.status).toBe(400);
    expect(json.error).toMatch(/doit être un nombre/);
    expect(db.sessionUpdateMany).not.toHaveBeenCalled();
  });
});

describe("#481 — correction incomplète, brouillon et reprise", () => {
  it("refuse de passer GRADED sans note pour la partie ouverte", async () => {
    db.sessionFindUnique.mockResolvedValue(makeSubmission());
    const res = await callCorrect({ partScores: { "1": 5 } });
    const json = await res.json();

    expect(res.status).toBe(400);
    expect(json.error).toMatch(/Partie 2 non corrigée/);
    expect(db.sessionUpdateMany).not.toHaveBeenCalled();
    expect(deps.issueExamAttestation).not.toHaveBeenCalled();
  });

  it("conserve les notes d'un brouillon puis agrège une seule fois à la validation", async () => {
    db.sessionFindUnique.mockResolvedValue(makeSubmission());

    const draft = await callCorrect({
      partScores: { "1": 5, "2": 4 },
      observations: "À reprendre : parties C et D",
      finalize: false,
    });
    const draftJson = await draft.json();

    expect(draft.status).toBe(200);
    expect(draftJson.finalized).toBe(false);
    expect(draftJson.submission.status).toBe("PENDING_REVIEW");
    expect(deps.issueExamAttestation).not.toHaveBeenCalled();
    expect(deps.sendExamResults).not.toHaveBeenCalled();
    expect(db.sessionUpdateMany).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          observations: "À reprendre : parties C et D",
          answers: expect.objectContaining({
            _partScores: { "1": 5, "2": 4 },
          }),
        }),
      }),
    );
    expect(db.sessionUpdateMany.mock.calls[0][0].data.status).toBeUndefined();

    // Reprise : la copie revient avec les 2 notes déjà stockées.
    db.sessionFindUnique.mockResolvedValue(
      makeSubmission({
        answers: {
          _customBareme: { version: 1, maxPart1: 0, maxPart2: 20, maxPart3: 0, totalMax: 20 },
          _partScores: { "1": 5, "2": 4 },
        },
      }),
    );
    vi.clearAllMocks();
    deps.getAdminUser.mockResolvedValue({ id: "admin-481" } as never);
    deps.createAuditLog.mockResolvedValue(undefined as never);
    deps.createNotification.mockResolvedValue(undefined as never);
    deps.issueExamAttestation.mockResolvedValue({ created: true } as never);
    deps.sendExamResults.mockResolvedValue(undefined as never);
    db.sessionUpdateMany.mockResolvedValue({ count: 1 } as never);

    const final = await callCorrect({ partScores: { "3": 3, "4": 2 } });
    const finalJson = await final.json();

    expect(final.status).toBe(200);
    expect(finalJson.submission.status).toBe("GRADED");
    expect(finalJson.submission.scorePart2).toBe(14);
    expect(finalJson.submission.totalScore).toBe(14);
    expect(db.sessionUpdateMany).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          status: "GRADED",
          answers: expect.objectContaining({
            _partScores: { "1": 5, "2": 4, "3": 3, "4": 2 },
          }),
        }),
      }),
    );
    expect(deps.issueExamAttestation).toHaveBeenCalledTimes(1);
  });

  it("trace le correcteur et la validation finale dans le journal", async () => {
    db.sessionFindUnique.mockResolvedValue(makeSubmission());
    await callCorrect({
      partScores: { "1": 0, "2": 6, "3": 5, "4": 3 },
      observations: "Validation finale",
    });

    expect(deps.createAuditLog).toHaveBeenCalledWith(
      expect.objectContaining({
        userId: "admin-481",
        action: "GRADE_EXAM",
        newValue: expect.objectContaining({
          finalized: true,
          correctorId: "admin-481",
          observations: "Validation finale",
          partScores: { "1": 0, "2": 6, "3": 5, "4": 3 },
        }),
      }),
    );
  });
});

describe("#481 — autorisation et publication", () => {
  it("refuse un appel par un utilisateur non administrateur", async () => {
    deps.getAdminUser.mockResolvedValue(null as never);
    const res = await callCorrect({
      partScores: { "1": 6, "2": 6, "3": 5, "4": 3 },
    });

    expect(res.status).toBe(401);
    expect(db.sessionUpdateMany).not.toHaveBeenCalled();
    expect(deps.createAuditLog).not.toHaveBeenCalled();
  });

  it("masque notes et réussite quand showResults=false", async () => {
    const base = makeSubmission() as unknown as { exam: Record<string, unknown> };
    db.sessionFindUnique.mockResolvedValue(
      makeSubmission({
        exam: { ...base.exam, showResults: false },
      }),
    );
    const res = await callCorrect({
      partScores: { "1": 0, "2": 6, "3": 0, "4": 0 },
    });
    const json = await res.json();

    expect(res.status).toBe(200);
    expect(deps.sendExamResults).not.toHaveBeenCalled();
    expect(deps.createNotification).toHaveBeenCalledWith(
      expect.objectContaining({
        message: expect.not.stringContaining("30"),
      }),
    );
    expect(json.submission.finalScore).toBe(30); // visible pour l'admin uniquement
  });
});
