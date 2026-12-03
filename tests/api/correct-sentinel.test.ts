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

  it.each(["ARCHIVED", "EXPIRED", "IN_PROGRESS", "PENDING"] as const)(
    "refuse une correction d'une session %s (matrice partagée, vague 2 — 2.2)",
    async (status) => {
      db.sessionFindUnique.mockResolvedValue(
        makeSubmission({ status, submittedAt: new Date() }),
      );

      const res = await callCorrect({ part1Score: 60, part2Score: 20, part3Score: 20 });

      expect(res.status).toBe(409);
      expect(db.sessionUpdateMany).not.toHaveBeenCalled();
      expect(deps.issueExamAttestation).not.toHaveBeenCalled();
      expect(deps.sendExamResults).not.toHaveBeenCalled();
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
    // 2.5 — l'e-mail ne promet un téléchargement que si l'attestation a
    // réellement été créée (7e argument de `sendExamResults`).
    expect(deps.sendExamResults).toHaveBeenCalledWith(
      "alice@example.com",
      "Alice",
      "Examen FSA",
      100,
      true,
      "OFFICIAL",
      true,
    );
    expect(deps.createNotification).toHaveBeenCalledWith(
      expect.objectContaining({
        message: expect.stringContaining("Votre attestation est prête."),
      }),
    );
  });

  it("une simple mise à jour d'attestation ne promet pas de téléchargement", async () => {
    db.sessionFindUnique.mockResolvedValue(makeSubmission());
    deps.issueExamAttestation.mockResolvedValue({ created: false, updated: true } as never);

    const res = await callCorrect({
      part1Score: 60,
      part2Score: 20,
      part3Score: 20,
    });

    expect(res.status).toBe(200);
    const json = await res.json();
    expect(json.attestationGenerated).toBe(false);
    expect(deps.sendExamResults).toHaveBeenCalledWith(
      "alice@example.com",
      "Alice",
      "Examen FSA",
      100,
      true,
      "OFFICIAL",
      false,
    );
    expect(deps.createNotification.mock.calls[0][0].message).not.toContain(
      "Votre attestation est prête.",
    );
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

  it("persiste les observations de correction (lisibles après rechargement)", async () => {
    db.sessionFindUnique.mockResolvedValue(makeSubmission());

    const res = await callCorrect({
      part1Score: 60,
      part2Score: 20,
      part3Score: 20,
      observations: "Copie relue — calcul IC à vérifier",
    });
    expect(res.status).toBe(200);
    expect(db.sessionUpdateMany).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          observations: "Copie relue — calcul IC à vérifier",
        }),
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

describe("POST /api/admin/submissions/[id]/correct — parties désactivées corrigeables", () => {
  // Examen BLANC sans QCM ni étude de cas : la config désactive P1/P3, mais
  // l'admin doit pouvoir donner une note à chaque partie de l'épreuve.
  const sansQcm = {
    id: "exam-blanc",
    title: "Blanc piscicole",
    type: "MOCK",
    part1Enabled: false,
    part1AutoGrade: true,
    part2Enabled: true,
    part3Enabled: false,
    internshipEnabled: false,
    part1Points: 0,
    part2Points: 20,
    part3Points: 0,
    passingScore: 70,
  };
  const submission = () =>
    makeSubmission({
      exam: sansQcm,
      scorePart1: 0,
      scorePart2: null,
      scorePart3: null,
      answers: {
        _customBareme: {
          version: 1,
          maxPart1: 0,
          maxPart2: 20,
          maxPart3: 0,
          totalMax: 20,
        },
      },
    });

  it("enregistre les notes des trois parties même désactivées (observations null accepté)", async () => {
    db.sessionFindUnique.mockResolvedValue(submission());

    const res = await callCorrect({
      part1Score: 5,
      part2Score: 20,
      part3Score: 3,
      observations: null,
    });
    const json = await res.json();

    expect(res.status).toBe(200);
    expect(db.sessionUpdateMany).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          scorePart1: 5,
          scorePart2: 20,
          scorePart3: 3,
          totalScore: 28,
          finalScore: 100,
        }),
      }),
    );
    // Le barème reste 20 : les points hors barème ne le gonflent pas.
    expect(json.submission.maxScore).toBe(20);
  });

  it("laisse les parties sans barème facultatives (seule P2 est exigée)", async () => {
    db.sessionFindUnique.mockResolvedValue(submission());

    const res = await callCorrect({ part2Score: 15 });
    expect(res.status).toBe(200);
    expect(db.sessionUpdateMany).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({ scorePart1: 0, scorePart3: 0 }),
      }),
    );
  });
});

describe("POST /api/admin/submissions/[id]/correct — notes par partie réelle (A–D)", () => {
  const parts = [
    { id: "pA", order: 1, type: "OPEN", points: 6, title: "Partie A : État actuel de l'étang" },
    { id: "pB", order: 2, type: "OPEN", points: 6, title: "Partie B : Planification" },
    { id: "pC", order: 3, type: "OPEN", points: 5, title: "Partie C : Bilan" },
    { id: "pD", order: 4, type: "OPEN", points: 3, title: "Partie D : Récolte" },
  ];
  const tilapiaExam = {
    id: "exam-tilapia",
    title: "Épreuve de gestion piscicole",
    type: "OFFICIAL",
    showResults: false,
    part1Enabled: false,
    part1AutoGrade: true,
    part2Enabled: true,
    part3Enabled: false,
    internshipEnabled: false,
    part1Points: 0,
    part2Points: 20,
    part3Points: 0,
    parts,
    passingScore: 70,
  };
  const tSubmission = (overrides: Record<string, unknown> = {}) =>
    makeSubmission({
      exam: tilapiaExam,
      scorePart1: 0,
      scorePart2: null,
      scorePart3: null,
      answers: {
        _customBareme: { version: 1, maxPart1: 0, maxPart2: 20, maxPart3: 0, totalMax: 20 },
      },
      ...overrides,
    });

  it("agrège A+B+C+D dans scorePart2, persiste les notes et calcule 14/20 = 70%", async () => {
    db.sessionFindUnique.mockResolvedValue(tSubmission());

    const res = await callCorrect({
      partScores: { "1": 5, "2": 4, "3": 3, "4": 2 },
    });
    const json = await res.json();

    expect(res.status).toBe(200);
    expect(db.sessionUpdateMany).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          scorePart1: 0,
          scorePart2: 14,
          scorePart3: 0,
          totalScore: 14,
          finalScore: 70,
          answers: expect.objectContaining({
            _partScores: { "1": 5, "2": 4, "3": 3, "4": 2 },
          }),
        }),
      }),
    );
    expect(json.submission.partScores).toEqual({ "1": 5, "2": 4, "3": 3, "4": 2 });
  });

  it("400 si une note dépasse le barème de sa partie (ex. 7/6 en B)", async () => {
    db.sessionFindUnique.mockResolvedValue(tSubmission());
    const res = await callCorrect({
      partScores: { "1": 5, "2": 7, "3": 3, "4": 2 },
    });
    expect(res.status).toBe(400);
    expect(db.sessionUpdateMany).not.toHaveBeenCalled();
  });

  it("400 en première correction si une partie porteuse de points n'est pas notée", async () => {
    db.sessionFindUnique.mockResolvedValue(tSubmission());
    const res = await callCorrect({ partScores: { "1": 5, "2": 4, "3": 3 } });
    const json = await res.json();
    expect(res.status).toBe(400);
    expect(json.error).toMatch(/Partie 4 non corrigée/);
  });

  it("re-correction partielle : les notes absentes sont reprises du stockage", async () => {
    db.sessionFindUnique.mockResolvedValue(
      tSubmission({
        status: "GRADED",
        scorePart2: 14,
        answers: {
          _customBareme: { version: 1, maxPart1: 0, maxPart2: 20, maxPart3: 0, totalMax: 20 },
          _partScores: { "1": 5, "2": 4, "3": 3, "4": 2 },
        },
      }),
    );
    const res = await callCorrect({ partScores: { "2": 6 } });
    expect(res.status).toBe(200);
    expect(db.sessionUpdateMany).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          scorePart2: 16, // 5 + 6 + 3 + 2
          answers: expect.objectContaining({
            _partScores: { "1": 5, "2": 6, "3": 3, "4": 2 },
          }),
        }),
      }),
    );
  });

  it("n'envoie ni e-mail ni note dans la notification quand showResults=false", async () => {
    db.sessionFindUnique.mockResolvedValue(tSubmission());
    const res = await callCorrect({
      partScores: { "1": 5, "2": 4, "3": 3, "4": 2 },
    });
    expect(res.status).toBe(200);
    expect(deps.sendExamResults).not.toHaveBeenCalled();
    expect(deps.createNotification).toHaveBeenCalledWith(
      expect.objectContaining({
        message: expect.not.stringContaining("70"),
      }),
    );
  });
});
