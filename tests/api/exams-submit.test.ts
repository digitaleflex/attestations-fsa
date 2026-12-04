import { vi, describe, it, expect, beforeEach } from "vitest";

const db = vi.hoisted(() => ({
  sessionFindFirst: vi.fn(),
  sessionUpdateMany: vi.fn(),
  examPartFindFirst: vi.fn(),
  examPartFindMany: vi.fn(),
  examFindUnique: vi.fn(),
  enrollmentFindUnique: vi.fn(),
  userFindUnique: vi.fn(),
}));

vi.mock("@/lib/prisma", () => ({
  prisma: {
    // #474 — la soumission est atomique : le faux client rejoue la callback
    // de transaction sur les mocks partagés (audit est mocké à part).
    $transaction: (fn: (tx: unknown) => Promise<unknown>) =>
      fn({
        examSession: {
          updateMany: (...args: unknown[]) => db.sessionUpdateMany(...args),
          findFirst: (...args: unknown[]) => db.sessionFindFirst(...args),
        },
        auditLog: { create: vi.fn() },
      }),
    examSession: {
      findFirst: db.sessionFindFirst,
      updateMany: db.sessionUpdateMany,
    },
    examPart: {
      findFirst: db.examPartFindFirst,
      findMany: db.examPartFindMany,
    },
    exam: { findUnique: db.examFindUnique },
    examEnrollment: { findUnique: db.enrollmentFindUnique },
    user: { findUnique: db.userFindUnique },
  },
}));

const deps = vi.hoisted(() => ({
  getCurrentUser: vi.fn(),
  getAdminUser: vi.fn(),
  applyRateLimitByUser: vi.fn(),
  createAuditLog: vi.fn(),
  issueExamAttestation: vi.fn(),
  deleteDraft: vi.fn(),
}));

vi.mock("@/lib/auth", () => ({
  getCurrentUser: deps.getCurrentUser,
  getAdminUser: deps.getAdminUser,
}));
vi.mock("@/lib/rate-limit", () => ({
  applyRateLimitByUser: deps.applyRateLimitByUser,
}));
vi.mock("@/lib/audit", () => ({ createAuditLog: deps.createAuditLog }));
vi.mock("@/lib/attestations/issue", () => ({
  issueExamAttestation: deps.issueExamAttestation,
}));
vi.mock("@/lib/exam-draft", () => ({
  deleteDraft: deps.deleteDraft,
}));

import { POST } from "../../app/api/exams/[id]/submit/route";

function callSubmit(answers: unknown) {
  const request = new Request("http://localhost/api/exams/exam-1/submit", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ answers }),
  });
  return POST(request, { params: Promise.resolve({ id: "exam-1" }) });
}

function stubAuthorized() {
  deps.getCurrentUser.mockResolvedValue({
    id: "user-1",
    name: "Alice",
  } as never);
  deps.applyRateLimitByUser.mockResolvedValue({ allowed: true } as never);
  deps.getAdminUser.mockResolvedValue(null as never);
  db.enrollmentFindUnique.mockResolvedValue({ id: "enrollment-1", status: "ACTIVE" } as never);
  // Identité vérifiée par défaut : ces tests couvrent l'inscription et la
  // soumission, pas la vérification d'identité.
  db.userFindUnique.mockResolvedValue({ identityStatus: "VERIFIED" } as never);
}

beforeEach(() => {
  // `vi.clearAllMocks()` n'efface PAS les files `mockResolvedValueOnce` non
  // consommées (une route sortie plus tôt en laisse une) : elles fuient alors
  // sur le test suivant. `mockReset` remet chaque mock à zéro, et les
  // implémentations sont re-posées ci-dessous / par `stubAuthorized()`.
  vi.resetAllMocks();
  // Ces mocks morts (`@/lib/anti-cheat`, `@/lib/pusher`) ont été retirés :
  // `app/api/exams/[id]/submit/route.ts` n'importe ni l'un ni l'autre. Les
  // garder faisait croire à une couverture anti-triche / temps réel absente.
  deps.createAuditLog.mockResolvedValue(undefined as never);
  deps.issueExamAttestation.mockResolvedValue({ created: true } as never);
});

describe("POST /api/exams/[id]/submit", () => {
  it("401 si non authentifié", async () => {
    deps.getCurrentUser.mockResolvedValue(null as never);
    const res = await callSubmit({ q1: "o1" });
    expect(res.status).toBe(401);
  });

  it("400 si les réponses sont absentes", async () => {
    stubAuthorized();
    const res = await callSubmit(undefined);
    expect(res.status).toBe(400);
  });

  it("400 rejette une réponse dont l'ID ne correspond à aucune question", async () => {
    stubAuthorized();
    db.sessionFindFirst.mockResolvedValue({
      id: "session-1",
      startedAt: new Date(),
      status: "IN_PROGRESS",
      submittedAt: null,
    } as never);
    db.examPartFindFirst.mockResolvedValue({
      points: 20,
      questions: [{
        id: "q1",
        type: "SINGLE_CHOICE",
        options: [{ id: "o1", isCorrect: true }],
      }],
    } as never);
    db.examPartFindMany.mockResolvedValue([{ order: 1, type: "QCM", points: 20 }] as never);
    db.examFindUnique.mockResolvedValue({
      // #256 m9 — jour J atteint : la soumission n'est acceptée que si
      // l'examen est ouvert.
      status: "PUBLISHED",
      scheduledAt: new Date(Date.now() - 60_000),
      id: "exam-1",
      part1Points: 20,
      totalPoints: 20,
      type: "MOCK",
      duration: 3600,
    } as never);

    const res = await callSubmit({ "question-inconnue": "o1" });

    expect(res.status).toBe(400);
    expect(db.sessionUpdateMany).not.toHaveBeenCalled();
  });

  it("409 si la session est déjà soumise", async () => {
    stubAuthorized();
    db.examFindUnique.mockResolvedValue({
      // #256 m9 — jour J atteint : la soumission n'est acceptée que si
      // l'examen est ouvert.
      status: "PUBLISHED",
      scheduledAt: new Date(Date.now() - 60_000),
      id: "exam-1",
      part1Points: 20,
      totalPoints: 20,
      type: "MOCK",
      duration: 3600,
    } as never);
    db.sessionFindFirst.mockResolvedValueOnce({
      id: "session-1",
      startedAt: new Date(Date.now() - 600_000),
      status: "COMPLETED",
      submittedAt: new Date(),
    } as never);

    const res = await callSubmit({ q1: "o1" });
    expect(res.status).toBe(409);
    expect(db.sessionUpdateMany).not.toHaveBeenCalled();
  });

  it("409 si aucune session d'examen n'a été démarrée", async () => {
    stubAuthorized();
    db.examFindUnique.mockResolvedValue({
      // #256 m9 — jour J atteint : la soumission n'est acceptée que si
      // l'examen est ouvert.
      status: "PUBLISHED",
      scheduledAt: new Date(Date.now() - 60_000),
      id: "exam-1",
      part1Points: 20,
      part2Points: 0,
      part3Points: 0,
      part1Enabled: true,
      part2Enabled: false,
      part3Enabled: false,
      totalPoints: 20,
      type: "OFFICIAL",
      duration: 3600,
    } as never);
    db.sessionFindFirst.mockResolvedValueOnce(null as never);

    const res = await callSubmit({ q1: "o1" });
    expect(res.status).toBe(409);
    expect(db.sessionUpdateMany).not.toHaveBeenCalled();
  });

  // #256 — l'éligibilité passe AVANT la lecture de session : un candidat non
  // inscrit reçoit 403 sans que la route ne révèle l'existence d'une session.
  it("403 avant toute lecture de session quand l'éligibilité échoue", async () => {
    stubAuthorized();
    db.examFindUnique.mockResolvedValue({
      // #256 m9 — jour J atteint : la soumission n'est acceptée que si
      // l'examen est ouvert.
      status: "PUBLISHED",
      scheduledAt: new Date(Date.now() - 60_000),
      id: "exam-1",
      part1Points: 20,
      totalPoints: 20,
      type: "OFFICIAL",
      duration: 3600,
    } as never);
    db.enrollmentFindUnique.mockResolvedValue(null as never);

    const res = await callSubmit({ q1: "o1" });

    expect(res.status).toBe(403);
    expect((await res.json()).code).toBe("EXAM_NOT_ENROLLED");
    expect(db.sessionFindFirst).not.toHaveBeenCalled();
  });

  it("404 si l'examen n'existe pas", async () => {
    stubAuthorized();
    // Aucune valeur de session n'est préparée : la route doit s'arrêter sur le
    // 404 sans jamais lire la session (`vi.clearAllMocks` ne vide pas les
    // files `mockResolvedValueOnce` non consommées — les préparer ici les
    // ferait fuir sur le test suivant).
    db.examFindUnique.mockResolvedValue(null as never);
    db.examPartFindMany.mockResolvedValue([] as never);

    const res = await callSubmit({ q1: "o1" });
    expect(res.status).toBe(404);
    // L'examen est résolu avant la session : aucune session n'est lue.
    expect(db.sessionFindFirst).not.toHaveBeenCalled();
  });

  it("403 pour soumettre un OFFICIAL sans enrollment", async () => {
    stubAuthorized();
    db.sessionFindFirst.mockResolvedValue({
      startedAt: new Date(),
      id: "session-1",
      status: "IN_PROGRESS",
      submittedAt: null,
    } as never);
    db.examPartFindFirst.mockResolvedValue(null as never);
    db.examFindUnique.mockResolvedValue({
      // #256 m9 — jour J atteint : la soumission n'est acceptée que si
      // l'examen est ouvert.
      status: "PUBLISHED",
      scheduledAt: new Date(Date.now() - 60_000),
      id: "exam-1",
      type: "OFFICIAL",
      duration: 3600,
    } as never);
    db.enrollmentFindUnique.mockResolvedValue(null as never);

    const res = await callSubmit({ q1: "o1" });

    expect(res.status).toBe(403);
    expect((await res.json()).code).toBe("EXAM_NOT_ENROLLED");
    expect(db.sessionUpdateMany).not.toHaveBeenCalled();
  });

  it("201 — QCM corrigé, score + attestation (examen OFFICIEL réussi)", async () => {
    stubAuthorized();
    const startedAt = new Date(Date.now() - 600_000);
    db.sessionFindFirst
      .mockResolvedValueOnce({
        id: "session-1",
        startedAt,
        status: "IN_PROGRESS",
        submittedAt: null,
      } as never)
      .mockResolvedValueOnce({
        id: "session-1",
        status: "GRADED",
        scorePart1: 20,
        totalScore: 20,
        finalScore: 100,
      } as never);

    db.examPartFindFirst.mockResolvedValue({
      questions: [
        {
          id: "q1",
          options: [
            { id: "o1", isCorrect: true },
            { id: "o2", isCorrect: false },
          ],
        },
        {
          id: "q2",
          options: [
            { id: "o3", isCorrect: false },
            { id: "o4", isCorrect: true },
          ],
        },
      ],
    } as never);

    db.examFindUnique.mockResolvedValue({
      // #256 m9 — jour J atteint : la soumission n'est acceptée que si
      // l'examen est ouvert.
      status: "PUBLISHED",
      scheduledAt: new Date(Date.now() - 60_000),
      id: "exam-1",
      part1Points: 20,
      part2Points: 0,
      part3Points: 0,
      part1Enabled: true,
      part2Enabled: false,
      part3Enabled: false,
      totalPoints: 20,
      type: "OFFICIAL",
      passingScore: 65,
      showResults: true,
      formationId: "formation-1",
    } as never);

    db.examPartFindMany.mockResolvedValue([{ order: 1, type: "QCM" }] as never);
    db.sessionUpdateMany.mockResolvedValue({ count: 1 } as never);

    const res = await callSubmit({ q1: "o1", q2: "o4" });
    expect(res.status).toBe(201);

    const body = await res.json();
    expect(body.status).toBe("GRADED");
    expect(body.finalScore).toBe(100);
    expect(body.scorePart1).toBe(20);
    expect(body.maxScore).toBe(20);

    expect(db.sessionUpdateMany).toHaveBeenCalledTimes(1);
    expect(db.sessionUpdateMany).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          status: "GRADED",
          gradedAt: expect.any(Date),
        }),
      }),
    );
    expect(
      deps.createAuditLog.mock.calls.filter(
        (call: any[]) => call[0]?.action === "EXAM_SUBMITTED",
      ),
    ).toHaveLength(1);
    expect(deps.issueExamAttestation).toHaveBeenCalledWith("session-1");
  });

  it("PENDING_REVIEW — présence d'une partie à correction manuelle", async () => {
    stubAuthorized();
    db.sessionFindFirst
      .mockResolvedValueOnce({
        startedAt: new Date(Date.now() - 600_000),
        id: "session-1",
      status: "IN_PROGRESS",
      submittedAt: null,
      } as never)
      .mockResolvedValueOnce({
        id: "session-1",
        status: "PENDING_REVIEW",
        scorePart1: 10,
        totalScore: 10,
        finalScore: 0,
      } as never);

    db.examPartFindFirst.mockResolvedValue({
      questions: [{ id: "q1", options: [{ id: "o1", isCorrect: true }] }],
    } as never);
    db.examFindUnique.mockResolvedValue({
      // #256 m9 — jour J atteint : la soumission n'est acceptée que si
      // l'examen est ouvert.
      status: "PUBLISHED",
      scheduledAt: new Date(Date.now() - 60_000),
      id: "exam-1",
      part1Points: 20,
      part2Points: 0,
      part3Points: 0,
      part1Enabled: true,
      part2Enabled: false,
      part3Enabled: false,
      totalPoints: 20,
      type: "OFFICIAL",
      passingScore: 65,
      showResults: true,
      formationId: "formation-1",
    } as never);
    db.examPartFindMany.mockResolvedValue([
      { order: 1, type: "QCM" },
      { order: 2, type: "OPEN" },
    ] as never);
    db.sessionUpdateMany.mockResolvedValue({ count: 1 } as never);

    const res = await callSubmit({ q1: "o1" });
    expect(res.status).toBe(201);

    const body = await res.json();
    expect(body.status).toBe("PENDING_REVIEW");
    // Aucune note exposée au candidat tant que la correction n'est pas
    // terminée (isGradesVisible exige isCorrected(status)).
    expect(body.finalScore).toBeNull();
    // Pas d'attestation pour un examen en attente de correction
    expect(deps.issueExamAttestation).not.toHaveBeenCalled();
  });

  it("parties multiples — max dérivé des ExamPart réels (2 QCM + OPEN)", async () => {
    stubAuthorized();
    db.sessionFindFirst
      .mockResolvedValueOnce({
        startedAt: new Date(Date.now() - 600_000),
        id: "session-1",
      status: "IN_PROGRESS",
      submittedAt: null,
      } as never)
      .mockResolvedValueOnce({
        id: "session-1",
        status: "PENDING_REVIEW",
        scorePart1: 20,
        totalScore: 20,
        finalScore: 0,
      } as never);

    // Première partie QCM (order 1) : 20 pts — c'est elle qui est notée
    db.examPartFindFirst.mockResolvedValue({
      points: 20,
      questions: [{ id: "q1", options: [{ id: "o1", isCorrect: true }] }],
    } as never);
    db.examFindUnique.mockResolvedValue({
      // #256 m9 — jour J atteint : la soumission n'est acceptée que si
      // l'examen est ouvert.
      status: "PUBLISHED",
      scheduledAt: new Date(Date.now() - 60_000),
      id: "exam-1",
      part1Points: 20, // legacy : première QCM seulement
      part2Points: 50, // legacy : première OPEN seulement
      part3Points: 0,
      part1Enabled: true,
      part2Enabled: true,
      part3Enabled: false,
      totalPoints: 100,
      type: "OFFICIAL",
      passingScore: 65,
      showResults: true,
      formationId: "formation-1",
    } as never);
    // 2 parties QCM (20+30) + 1 OPEN (50) → max réel = 100
    db.examPartFindMany.mockResolvedValue([
      { order: 1, type: "QCM", points: 20 },
      { order: 2, type: "QCM", points: 30 },
      { order: 3, type: "OPEN", points: 50 },
    ] as never);
    db.sessionUpdateMany.mockResolvedValue({ count: 1 } as never);

    const res = await callSubmit({ q1: "o1" });
    expect(res.status).toBe(201);

    const body = await res.json();
    expect(body.status).toBe("PENDING_REVIEW");
    // maxScore = 100 (somme des ExamPart réels), pas 70 (legacy 20+50)
    expect(body.maxScore).toBe(100);
    // Le barème figé est public, pas la note partielle avant correction.
    expect(body.scorePart1).toBeNull();
  });

  it("119 — rejette une soumission après expiration de la durée", async () => {
    stubAuthorized();
    // Session démarrée il y a duration + tolérance + 1s → délai dépassé
    db.sessionFindFirst.mockResolvedValueOnce({
      startedAt: new Date(Date.now() - (3600 + 60 + 1) * 1000),
      id: "session-1",
      status: "IN_PROGRESS",
      submittedAt: null,
    } as never);
    db.examPartFindFirst.mockResolvedValue({
      points: 20,
      questions: [{ id: "q1", options: [{ id: "o1", isCorrect: true }] }],
    } as never);
    db.examFindUnique.mockResolvedValue({
      // #256 m9 — jour J atteint : la soumission n'est acceptée que si
      // l'examen est ouvert.
      status: "PUBLISHED",
      scheduledAt: new Date(Date.now() - 60_000),
      id: "exam-1",
      part1Points: 20,
      part2Points: 0,
      part3Points: 0,
      part1Enabled: true,
      part2Enabled: false,
      part3Enabled: false,
      totalPoints: 20,
      type: "OFFICIAL",
      passingScore: 65,
      showResults: true,
      formationId: "formation-1",
      duration: 3600,
    } as never);
    db.examPartFindMany.mockResolvedValue([
      { order: 1, type: "QCM", points: 20 },
    ] as never);

    const res = await callSubmit({ q1: "o1" });
    expect(res.status).toBe(400);
    const body = await res.json();
    expect(body.error).toContain("Temps écoulé");
    expect(db.sessionUpdateMany).not.toHaveBeenCalled();
  });

  it("128 — la réponse partie 3 est stockée sous answers.part3 (visible admin)", async () => {
    stubAuthorized();
    db.sessionFindFirst
      .mockResolvedValueOnce({
        startedAt: new Date(Date.now() - 600_000),
        id: "session-1",
      status: "IN_PROGRESS",
      submittedAt: null,
      } as never)
      .mockResolvedValueOnce({
        id: "session-1",
        status: "PENDING_REVIEW",
        scorePart1: 0,
        totalScore: 0,
        finalScore: 0,
      } as never);
    db.examPartFindFirst.mockResolvedValue({
      points: 20,
      questions: [{ id: "q1", options: [{ id: "o1", isCorrect: true }] }],
    } as never);
    db.examFindUnique.mockResolvedValue({
      // #256 m9 — jour J atteint : la soumission n'est acceptée que si
      // l'examen est ouvert.
      status: "PUBLISHED",
      scheduledAt: new Date(Date.now() - 60_000),
      id: "exam-1",
      part1Points: 20,
      part2Points: 0,
      part3Points: 40,
      part1Enabled: true,
      part2Enabled: false,
      part3Enabled: true,
      totalPoints: 60,
      type: "OFFICIAL",
      passingScore: 65,
      showResults: true,
      formationId: "formation-1",
    } as never);
    // Partie 3 (CASE_STUDY) présente → PENDING_REVIEW
    db.examPartFindMany.mockResolvedValue([
      { order: 1, type: "QCM", points: 20 },
      { order: 3, type: "CASE_STUDY", points: 40 },
    ] as never);
    db.sessionUpdateMany.mockResolvedValue({ count: 1 } as never);

    const composition = "Analyse du cas : le candidat propose...";
    const res = await callSubmit({ q1: "o1", part3: composition });
    expect(res.status).toBe(201);
    const body = await res.json();
    expect(body.status).toBe("PENDING_REVIEW");
    // La composition est bien persistée sous answers.part3
    const updateCall = db.sessionUpdateMany.mock.calls[0][0];
    expect(updateCall.data.answers.part3).toBe(composition);
  });
  // #257 — transitions concurrentes : le garde-fou est le `updateMany`
  // conditionné (statut + submittedAt IS NULL), pas une lecture applicative.
  // Deux soumissions simultanées ne peuvent donc pas toutes deux écrire.
  it("refuse une soumission concurrente perdue (updateMany count 0)", async () => {
    stubAuthorized();
    db.sessionFindFirst
      .mockResolvedValueOnce({
        id: "session-1",
        startedAt: new Date(Date.now() - 600_000),
        status: "IN_PROGRESS",
        submittedAt: null,
      } as never)
      .mockResolvedValueOnce({
        id: "session-1",
        status: "GRADED",
        scorePart1: 20,
        totalScore: 20,
        finalScore: 100,
      } as never);
    db.examFindUnique.mockResolvedValue({
      // #256 m9 — jour J atteint : la soumission n'est acceptée que si
      // l'examen est ouvert.
      status: "PUBLISHED",
      scheduledAt: new Date(Date.now() - 60_000),
      id: "exam-1",
      part1Points: 20,
      part2Points: 0,
      part3Points: 0,
      part1Enabled: true,
      part2Enabled: false,
      part3Enabled: false,
      totalPoints: 20,
      type: "OFFICIAL",
      passingScore: 65,
      showResults: true,
      formationId: "formation-1",
    } as never);
    db.examPartFindFirst.mockResolvedValue({
      points: 20,
      questions: [
        {
          id: "q1",
          type: "SINGLE_CHOICE",
          options: [
            { id: "o1", isCorrect: true },
            { id: "o2", isCorrect: false },
          ],
        },
      ],
    } as never);
    db.examPartFindMany.mockResolvedValue([
      { order: 1, type: "QCM", points: 20 },
    ] as never);
    // La session a été soumise entre-temps par la requête concurrente.
    db.sessionUpdateMany.mockResolvedValue({ count: 0 } as never);

    const res = await callSubmit({ q1: "o1" });

    expect(res.status).toBe(409);
    expect(deps.issueExamAttestation).not.toHaveBeenCalled();
    expect(deps.createAuditLog).not.toHaveBeenCalled();
    expect(deps.deleteDraft).not.toHaveBeenCalled();
  });

  it("deux soumissions simultanées : une seule écriture, une seule attestation", async () => {
    stubAuthorized();
    db.sessionFindFirst.mockResolvedValue({
      id: "session-1",
      startedAt: new Date(Date.now() - 600_000),
      status: "IN_PROGRESS",
      submittedAt: null,
    } as never);
    db.examFindUnique.mockResolvedValue({
      // #256 m9 — jour J atteint : la soumission n'est acceptée que si
      // l'examen est ouvert.
      status: "PUBLISHED",
      scheduledAt: new Date(Date.now() - 60_000),
      id: "exam-1",
      part1Points: 20,
      part2Points: 0,
      part3Points: 0,
      part1Enabled: true,
      part2Enabled: false,
      part3Enabled: false,
      totalPoints: 20,
      type: "OFFICIAL",
      passingScore: 65,
      showResults: true,
      formationId: "formation-1",
    } as never);
    db.examPartFindFirst.mockResolvedValue({
      points: 20,
      questions: [
        {
          id: "q1",
          type: "SINGLE_CHOICE",
          options: [
            { id: "o1", isCorrect: true },
            { id: "o2", isCorrect: false },
          ],
        },
      ],
    } as never);
    db.examPartFindMany.mockResolvedValue([
      { order: 1, type: "QCM", points: 20 },
    ] as never);
    // La première écriture gagne, la seconde est rejetée par le garde-fou.
    db.sessionUpdateMany
      .mockResolvedValueOnce({ count: 1 } as never)
      .mockResolvedValueOnce({ count: 0 } as never);

    const [first, second] = await Promise.all([
      callSubmit({ q1: "o1" }),
      callSubmit({ q1: "o1" }),
    ]);

    const statuses = [first.status, second.status].sort();
    expect(statuses).toEqual([201, 409]);
    expect(deps.issueExamAttestation).toHaveBeenCalledTimes(1);
    expect(
      deps.createAuditLog.mock.calls.filter(
        (call: any[]) => call[0]?.action === "EXAM_SUBMITTED",
      ),
    ).toHaveLength(1);
  });

  it("écrit le snapshot de barème sous une garde conditionnelle (statut + submittedAt)", async () => {
    stubAuthorized();
    db.sessionFindFirst.mockResolvedValue({
      id: "session-1",
      startedAt: new Date(Date.now() - 600_000),
      status: "IN_PROGRESS",
      submittedAt: null,
    } as never);
    db.examFindUnique.mockResolvedValue({
      // #256 m9 — jour J atteint : la soumission n'est acceptée que si
      // l'examen est ouvert.
      status: "PUBLISHED",
      scheduledAt: new Date(Date.now() - 60_000),
      id: "exam-1",
      part1Points: 20,
      totalPoints: 20,
      type: "MOCK",
      duration: 3600,
    } as never);
    db.examPartFindFirst.mockResolvedValue({
      points: 20,
      questions: [
        {
          id: "q1",
          type: "SINGLE_CHOICE",
          options: [
            { id: "o1", isCorrect: true },
            { id: "o2", isCorrect: false },
          ],
        },
      ],
    } as never);
    db.examPartFindMany.mockResolvedValue([
      { order: 1, type: "QCM", points: 20 },
    ] as never);
    db.sessionUpdateMany.mockResolvedValue({ count: 1 } as never);

    const res = await callSubmit({ q1: "o1" });

    expect(res.status).toBe(201);
    const write = db.sessionUpdateMany.mock.calls[0][0];
    // La garde est dans la requête : une session déjà soumise ne peut pas être
    // réécrite, même si la lecture applicative l'avait encore vue IN_PROGRESS.
    expect(write.where).toMatchObject({
      id: "session-1",
      status: { in: ["IN_PROGRESS", "PENDING"] },
      submittedAt: null,
    });
    // Snapshot versionné persisté de façon additive, à l'intérieur de `answers`
    // (aucune colonne ajoutée, aucun barème historique réécrit).
    expect(write.data.answers._customBareme).toMatchObject({
      version: 1,
      totalMax: 20,
    });
  });

  it("showResults=false ne renvoie ni note ni pourcentage même en QCM auto-corrigé", async () => {
    stubAuthorized();
    const startedAt = new Date(Date.now() - 600_000);
    db.sessionFindFirst
      .mockResolvedValueOnce({
        id: "session-1",
        startedAt,
        status: "IN_PROGRESS",
        submittedAt: null,
      } as never)
      .mockResolvedValueOnce({
        id: "session-1",
        status: "GRADED",
        scorePart1: 20,
        totalScore: 20,
        finalScore: 100,
      } as never);
    db.examPartFindFirst.mockResolvedValue({
      questions: [
        { id: "q1", options: [{ id: "o1", isCorrect: true }, { id: "o2", isCorrect: false }] },
        { id: "q2", options: [{ id: "o3", isCorrect: false }, { id: "o4", isCorrect: true }] },
      ],
    } as never);
    db.examFindUnique.mockResolvedValue({
      status: "PUBLISHED",
      scheduledAt: new Date(Date.now() - 60_000),
      id: "exam-1",
      part1Points: 20,
      part2Points: 0,
      part3Points: 0,
      part1Enabled: true,
      part2Enabled: false,
      part3Enabled: false,
      totalPoints: 20,
      type: "OFFICIAL",
      passingScore: 65,
      showResults: false,
      formationId: "formation-1",
    } as never);
    db.examPartFindMany.mockResolvedValue([{ order: 1, type: "QCM" }] as never);
    db.sessionUpdateMany.mockResolvedValue({ count: 1 } as never);

    const res = await callSubmit({ q1: "o1", q2: "o4" });
    expect(res.status).toBe(201);
    const body = await res.json();
    expect(body.status).toBe("GRADED");
    expect(body.scorePart1).toBeNull();
    expect(body.totalScore).toBeNull();
    expect(body.finalScore).toBeNull();
    expect(body.maxScore).toBe(20);
  });
});

describe("POST /api/exams/[id]/submit — Partie 1 manuelle (auto désactivée)", () => {
  function stubManualQcm() {
    stubAuthorized();
    db.sessionFindFirst
      .mockResolvedValueOnce({
        id: "session-1",
        startedAt: new Date(Date.now() - 600_000),
        status: "IN_PROGRESS",
        submittedAt: null,
      } as never)
      .mockResolvedValueOnce({
        id: "session-1",
        status: "PENDING_REVIEW",
        scorePart1: 0,
        totalScore: 0,
        finalScore: 0,
      } as never);
    db.examPartFindFirst.mockResolvedValue({
      points: 20,
      questions: [{ id: "q1", type: "SINGLE_CHOICE", options: [{ id: "o1", isCorrect: true }] }],
    } as never);
    db.examPartFindMany.mockResolvedValue([
      {
        id: "part-1",
        order: 1,
        type: "QCM",
        points: 20,
        questions: [{ id: "q1", type: "SINGLE_CHOICE", options: [{ id: "o1", isCorrect: true }] }],
      },
    ] as never);
    db.examFindUnique.mockResolvedValue({
      status: "PUBLISHED",
      scheduledAt: new Date(Date.now() - 60_000),
      id: "exam-1",
      part1Points: 20,
      part2Points: 0,
      part3Points: 0,
      totalPoints: 20,
      type: "MOCK",
      part1AutoGrade: false,
      duration: 3600,
    } as never);
    db.sessionUpdateMany.mockResolvedValue({ count: 1 } as never);
    deps.deleteDraft.mockResolvedValue(true as never);
  }

  it("201 PENDING_REVIEW : aucune note exposée avant correction définitive", async () => {
    stubManualQcm();
    const res = await callSubmit({ q1: "o1" });
    expect(res.status).toBe(201);
    const body = await res.json();
    expect(body.status).toBe("PENDING_REVIEW");
    // La note brute est bien stockée pour l'admin, mais la réponse candidat
    // ne révèle rien tant que la session n'est pas corrigée (isCorrected).
    expect(body.scorePart1).toBeNull();
    expect(body.totalScore).toBeNull();
    expect(body.finalScore).toBeNull();
    expect(db.sessionUpdateMany).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({ status: "PENDING_REVIEW", scorePart1: 0 }),
      }),
    );
  });
});
