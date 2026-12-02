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
  pusherTrigger: vi.fn(),
  issueExamAttestation: vi.fn(),
  sendExamResults: vi.fn(),
}));

vi.mock("@/lib/auth", () => ({ getAdminUser: deps.getAdminUser }));
vi.mock("@/lib/audit", () => ({ createAuditLog: deps.createAuditLog }));
vi.mock("@/lib/notifications", () => ({
  createNotification: deps.createNotification,
}));
vi.mock("@/lib/pusher", () => ({
  pusherServer: { trigger: deps.pusherTrigger },
}));
vi.mock("@/lib/attestations/issue", () => ({
  issueExamAttestation: deps.issueExamAttestation,
}));
vi.mock("@/lib/email", () => ({
  emailService: { sendExamResults: deps.sendExamResults },
}));

import { POST } from "../../app/api/admin/submissions/[id]/correct/route";

// Examen : p1=60/p2=20/p3=20, seuil 50 (scénario de l'issue #117)
function makeSubmission(overrides: Record<string, unknown> = {}) {
  return {
    id: "sub-1",
    examId: "exam-1",
    userId: "user-1",
    status: "PENDING_REVIEW",
    submittedAt: new Date("2026-09-01T10:00:00Z"),
    scorePart1: 60,
    scorePart2: null,
    scorePart3: null,
    score: 60,
    totalScore: 60,
    internshipScore: 0,
    finalScore: 60,
    answers: {},
    exam: {
      id: "exam-1",
      title: "Examen FSA",
      type: "OFFICIAL",
      part1Enabled: true,
      part2Enabled: true,
      part3Enabled: true,
      internshipEnabled: true,
      part1Points: 60,
      part2Points: 20,
      part3Points: 20,
      passingScore: 50,
    },
    candidate: {
      id: "user-1",
      name: "Alice",
      email: "alice@example.com",
    },
    ...overrides,
  } as never;
}

function callCorrect(body: unknown) {
  const request = new Request(
    "http://localhost/api/admin/submissions/sub-1/correct",
    {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(body),
    },
  );
  return POST(request, { params: Promise.resolve({ id: "sub-1" }) });
}

beforeEach(() => {
  vi.clearAllMocks();
  deps.getAdminUser.mockResolvedValue({ id: "admin-1" } as never);
  deps.createAuditLog.mockResolvedValue(undefined as never);
  deps.createNotification.mockResolvedValue(undefined as never);
  deps.pusherTrigger.mockResolvedValue(undefined as never);
  deps.issueExamAttestation.mockResolvedValue({ created: true } as never);
  deps.sendExamResults.mockResolvedValue(undefined as never);
  db.sessionUpdateMany.mockResolvedValue({ count: 1 } as never);
});

describe("POST /api/admin/submissions/[id]/correct — transitions et barème (#257)", () => {
  it.each(["IN_PROGRESS", "PENDING"])(
    "refuse une correction d'une session %s non soumise",
    async (status) => {
      db.sessionFindUnique.mockResolvedValue(
        makeSubmission({ status, submittedAt: null }),
      );

      const res = await callCorrect({ part1Score: 60, part2Score: 20, part3Score: 20 });

      expect(res.status).toBe(409);
      expect(db.sessionUpdateMany).not.toHaveBeenCalled();
      expect(deps.issueExamAttestation).not.toHaveBeenCalled();
    },
  );

  it("refuse une correction quand submittedAt est absent même si le statut est PENDING_REVIEW", async () => {
    db.sessionFindUnique.mockResolvedValue(makeSubmission({ submittedAt: null }));

    const res = await callCorrect({ part1Score: 60, part2Score: 20, part3Score: 20 });

    expect(res.status).toBe(409);
    expect(db.sessionUpdateMany).not.toHaveBeenCalled();
  });

  it("refuse une correction concurrente perdue", async () => {
    db.sessionUpdateMany.mockResolvedValue({ count: 0 } as never);

    const res = await callCorrect({ part1Score: 60, part2Score: 20, part3Score: 20 });

    expect(res.status).toBe(409);
    expect(deps.issueExamAttestation).not.toHaveBeenCalled();
  });
  it("refuse GRADED si une partie activée n'est pas notée (première correction)", async () => {
    db.sessionFindUnique.mockResolvedValue(makeSubmission());

    const res = await callCorrect({ part1Score: 60 });
    const json = await res.json();

    expect(res.status).toBe(400);
    expect(json.error).toMatch(/Partie 2 non corrigée/);
    expect(db.sessionUpdateMany).not.toHaveBeenCalled();
    expect(deps.issueExamAttestation).not.toHaveBeenCalled();
  });

  it("refuse GRADED si part2 notée mais part3 non notée", async () => {
    db.sessionFindUnique.mockResolvedValue(makeSubmission());

    const res = await callCorrect({ part1Score: 60, part2Score: 20 });
    const json = await res.json();

    expect(res.status).toBe(400);
    expect(json.error).toMatch(/Partie 3 non corrigée/);
    expect(db.sessionUpdateMany).not.toHaveBeenCalled();
    expect(deps.issueExamAttestation).not.toHaveBeenCalled();
  });

  it("accepte la correction complète et émet l'attestation", async () => {
    db.sessionFindUnique.mockResolvedValue(makeSubmission());
    const res = await callCorrect({
      part1Score: 60,
      part2Score: 20,
      part3Score: 20,
    });
    const json = await res.json();

    expect(res.status).toBe(200);
    expect(json.passed).toBe(true);
    expect(json.attestationGenerated).toBe(true);
    expect(db.sessionUpdateMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({
          id: "sub-1",
          status: "PENDING_REVIEW",
        }),
        data: expect.objectContaining({
          status: "GRADED",
          scorePart2: 20,
          scorePart3: 20,
        }),
      }),
    );
    expect(deps.issueExamAttestation).toHaveBeenCalledWith("sub-1");
  });

  it("124 — internshipScore (note de stage) n'affecte PAS finalScore", async () => {
    // Décision produit documentée : internshipScore est un composant séparé
    // (stageScore de l'attestation), il n'entre pas dans le pourcentage examen.
    db.sessionFindUnique.mockResolvedValue(
      makeSubmission({ internshipScore: 18, finalScore: 60 }),
    );

    const res = await callCorrect({
      part1Score: 60,
      part2Score: 20,
      part3Score: 20,
      internshipScore: 18,
    });
    const json = await res.json();

    expect(res.status).toBe(200);
    // finalScore = 100/100 = 100 % (internshipScore ignoré dans le calcul)
    expect(json.submission.finalScore).toBe(100);
    // internshipScore reste stocké tel quel (préservé, pas modifié par la correction)
    expect(db.sessionUpdateMany).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          internshipScore: 18,
          finalScore: 100,
        }),
      }),
    );
  });

  it("note de stage désactivée : 0 forcé même si une note est envoyée", async () => {
    const noStage = makeSubmission() as unknown as Record<string, any>;
    noStage.exam = { ...(noStage.exam as Record<string, unknown>), internshipEnabled: false };
    db.sessionFindUnique.mockResolvedValue(noStage as never);
    const res = await callCorrect({
      part1Score: 60,
      part2Score: 20,
      part3Score: 20,
      internshipScore: 15,
    });
    expect(res.status).toBe(200);
    expect(db.sessionUpdateMany).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({ internshipScore: 0 }),
      }),
    );
  });

  it("note de stage plafonnée à 20", async () => {
    db.sessionFindUnique.mockResolvedValue(makeSubmission());
    const res = await callCorrect({
      part1Score: 60,
      part2Score: 20,
      part3Score: 20,
      internshipScore: 21,
    });
    expect(res.status).toBe(400);
    expect(db.sessionUpdateMany).not.toHaveBeenCalled();
  });

  it("note de stage /20 stockée quand l'examen l'attribue", async () => {
    db.sessionFindUnique.mockResolvedValue(makeSubmission());
    const res = await callCorrect({
      part1Score: 60,
      part2Score: 20,
      part3Score: 20,
      internshipScore: 15,
    });
    expect(res.status).toBe(200);
    expect(db.sessionUpdateMany).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({ internshipScore: 15 }),
      }),
    );
  });

  it("autorise la re-correction partielle d'une session déjà GRADED (sans null)", async () => {
    db.sessionFindUnique.mockResolvedValue(
      makeSubmission({
        status: "GRADED",
        scorePart2: 20,
        scorePart3: 20,
      }),
    );
    // Re-correction : on ne renvoie que part1 — les parties 2/3 gardent leur valeur stockée
    const res = await callCorrect({ part1Score: 55 });
    const json = await res.json();

    expect(res.status).toBe(200);
    expect(json.passed).toBe(true);
    expect(db.sessionUpdateMany).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          scorePart2: 20,
          scorePart3: 20,
        }),
      }),
    );
  });
});

describe("POST /api/admin/submissions/[id]/correct — Partie 1 manuelle (auto désactivée)", () => {
  const manualExam = {
    id: "exam-1",
    title: "Examen FSA",
    type: "OFFICIAL",
    part1Enabled: true,
    part1AutoGrade: false,
    part2Enabled: false,
    part3Enabled: false,
    internshipEnabled: false,
    part1Points: 20,
    part2Points: 0,
    part3Points: 0,
    passingScore: 50,
  };

  it("400 si la Partie 1 n'est pas notée en première correction", async () => {
    db.sessionFindUnique.mockResolvedValue(
      makeSubmission({ exam: manualExam }),
    );

    const res = await callCorrect({});
    const json = await res.json();

    expect(res.status).toBe(400);
    expect(json.error).toMatch(/Partie 1 non corrigée/);
    expect(db.sessionUpdateMany).not.toHaveBeenCalled();
    expect(deps.issueExamAttestation).not.toHaveBeenCalled();
  });

  it("200 avec une Partie 1 notée manuellement (barème respecté)", async () => {
    db.sessionFindUnique.mockResolvedValue(
      makeSubmission({ exam: manualExam }),
    );

    const res = await callCorrect({ part1Score: 15 });
    const json = await res.json();

    expect(res.status).toBe(200);
    expect(db.sessionUpdateMany).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({ status: "GRADED", scorePart1: 15 }),
      }),
    );
    expect(json.submission.scorePart1).toBe(15);
  });

  it("400 si la Partie 1 manuelle dépasse le barème", async () => {
    db.sessionFindUnique.mockResolvedValue(
      makeSubmission({ exam: manualExam }),
    );

    const res = await callCorrect({ part1Score: 999 });
    expect(res.status).toBe(400);
    expect(db.sessionUpdateMany).not.toHaveBeenCalled();
  });
});
