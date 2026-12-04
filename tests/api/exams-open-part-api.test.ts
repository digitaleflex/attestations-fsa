import { vi, describe, it, expect, beforeEach } from "vitest";

/**
 * Issue #478 — la route de lecture candidat d'une partie OPEN ne publie
 * jamais le corrigé, même si la couche de données en fournit un (mock, ou
 * lecture historique). On vérifie le CORPS renvoyé, pas seulement la clause
 * `select` : c'est le seul contrat qui compte pour le navigateur.
 */
const db = vi.hoisted(() => ({
  examFindUnique: vi.fn(),
}));

vi.mock("@/lib/prisma", () => ({
  prisma: { exam: { findUnique: db.examFindUnique } },
}));

const deps = vi.hoisted(() => ({
  getCurrentUser: vi.fn(),
  getAdminUser: vi.fn(),
  applyRateLimit: vi.fn(),
  applyRateLimitByUser: vi.fn(),
}));

vi.mock("@/lib/auth", () => ({
  getCurrentUser: deps.getCurrentUser,
  getAdminUser: deps.getAdminUser,
}));
vi.mock("@/lib/rate-limit", () => ({
  applyRateLimit: deps.applyRateLimit,
  applyRateLimitByUser: deps.applyRateLimitByUser,
}));

import { NextRequest } from "next/server";
import { GET as getExam } from "@/app/api/exams/[id]/route";

const PAST = () => new Date(Date.now() - 24 * 3_600_000);

const SECRET_MODEL = "SECRET-MODELE-API-478";
const SECRET_NOTES = "SECRET-BAREME-API-478";
const SECRET_FEEDBACK = "SECRET-FEEDBACK-API-478";

function examMock() {
  return {
    id: "exam-open-478",
    title: "Épreuve de samedi",
    name: "Épreuve de samedi",
    description: "Énoncé public",
    status: "PUBLISHED",
    type: "MOCK", // aucun contrôle d'inscription dans ce test de forme
    totalPoints: 20,
    passingScore: 65,
    duration: 3600,
    part1AutoGrade: true,
    scheduledAt: PAST(),
    opensOn: PAST(),
    part1Enabled: true,
    part1Points: 6,
    part1Questions: 3,
    part2Enabled: true,
    part2Points: 14,
    part2Questions: 2,
    part3Enabled: false,
    part3Points: 0,
    part3Subject: null,
    randomizeQuestions: false,
    showResults: true,
    formationId: null,
    parts: [
      {
        id: "part-2",
        title: "Partie B",
        type: "OPEN",
        duration: 20,
        points: 14,
        order: 2,
        scenario: null,
        questions: [
          {
            id: "q-b",
            text: "Deuxième question",
            type: "OPEN",
            points: 7,
            order: 2,
            isRequired: false,
            modelAnswer: SECRET_MODEL,
            gradingNotes: SECRET_NOTES,
            options: [{ id: "o-ghost", text: "Option fantôme", isCorrect: true, feedback: SECRET_FEEDBACK }],
          },
        ],
      },
      {
        id: "part-1",
        title: "Partie A",
        type: "OPEN",
        duration: 20,
        points: 6,
        order: 1,
        scenario: "Contexte",
        questions: [
          {
            id: "q-z",
            text: "Question décalée",
            type: "OPEN",
            points: 2,
            order: 3,
            isRequired: true,
            modelAnswer: SECRET_MODEL,
            gradingNotes: SECRET_NOTES,
          },
          {
            id: "q-a",
            text: "Première question",
            type: "OPEN",
            points: 4,
            order: 1,
            isRequired: true,
          },
        ],
      },
    ],
  };
}

const params = { params: Promise.resolve({ id: "exam-open-478" }) };

beforeEach(() => {
  vi.clearAllMocks();
  deps.getCurrentUser.mockResolvedValue({ id: "user-1", name: "Alice" });
  deps.getAdminUser.mockResolvedValue(null);
  deps.applyRateLimitByUser.mockResolvedValue({ allowed: true });
  deps.applyRateLimit.mockResolvedValue({ allowed: true });
});

async function callGet() {
  return getExam(
    new NextRequest("http://localhost/api/exams/exam-open-478"),
    params,
  );
}

describe("GET /api/exams/[id] — partie OPEN", () => {
  it("200 et clause select sans champ de correction", async () => {
    db.examFindUnique.mockResolvedValue(examMock());
    const response = await callGet();
    expect(response.status).toBe(200);
    const select = JSON.stringify(db.examFindUnique.mock.calls[0][0]?.select);
    expect(select).not.toContain("modelAnswer");
    expect(select).not.toContain("gradingNotes");
    expect(select).not.toContain("isCorrect");
    expect(select).not.toContain("feedback");
  });

  it("aucun corrigé, feedback ou option QCM dans le corps renvoyé", async () => {
    db.examFindUnique.mockResolvedValue(examMock());
    const body = await (await callGet()).json();
    const serialized = JSON.stringify(body);
    for (const secret of [SECRET_MODEL, SECRET_NOTES, SECRET_FEEDBACK, "Option fantôme"]) {
      expect(serialized).not.toContain(secret);
    }
    expect(serialized).not.toContain("modelAnswer");
    expect(serialized).not.toContain("gradingNotes");
    expect(serialized).not.toContain("isCorrect");
    expect(serialized).not.toContain("feedback");
    for (const part of body.parts) {
      for (const question of part.questions) {
        expect(question.options).toBeUndefined();
      }
    }
  });

  it("parties et questions dans l'ordre configuré, identifiants conservés", async () => {
    db.examFindUnique.mockResolvedValue(examMock());
    const body = await (await callGet()).json();
    expect(body.parts.map((part: { id: string }) => part.id)).toEqual(["part-1", "part-2"]);
    expect(body.parts[0].questions.map((q: { id: string }) => q.id)).toEqual(["q-a", "q-z"]);
    expect(body.parts[0].questions.map((q: { isRequired: boolean }) => q.isRequired)).toEqual([true, true]);
    expect(body.parts[1].questions[0].isRequired).toBe(false);
  });
});
