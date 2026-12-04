/**
 * API /api/exams/[id]/draft — intégrité du brouillon candidat (#479).
 * Le stockage est mocké : aucun Redis, aucune base réelle.
 */
import { beforeEach, describe, expect, it, vi } from "vitest";

const db = vi.hoisted(() => ({
  examFindUnique: vi.fn(),
  enrollmentFindUnique: vi.fn(),
  userFindUnique: vi.fn(),
  sessionFindFirst: vi.fn(),
}));

const deps = vi.hoisted(() => ({
  getCurrentUser: vi.fn(),
  getAdminUser: vi.fn(),
  saveDraft: vi.fn(),
  loadDraft: vi.fn(),
  deleteDraft: vi.fn(),
  loadDraftWithStatus: vi.fn(),
}));

vi.mock("@/lib/prisma", () => ({
  prisma: {
    exam: { findUnique: db.examFindUnique },
    examEnrollment: { findUnique: db.enrollmentFindUnique },
    user: { findUnique: db.userFindUnique },
    examSession: { findFirst: db.sessionFindFirst },
  },
}));
vi.mock("@/lib/auth", () => ({
  getCurrentUser: deps.getCurrentUser,
  getAdminUser: deps.getAdminUser,
}));
vi.mock("@/lib/rate-limit", () => ({
  applyRateLimitByUser: vi.fn().mockResolvedValue({ allowed: true }),
}));
vi.mock("@/lib/exam-draft", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/lib/exam-draft")>();
  return {
    ...actual,
    saveDraft: deps.saveDraft,
    loadDraft: deps.loadDraft,
    deleteDraft: deps.deleteDraft,
    loadDraftWithStatus: deps.loadDraftWithStatus,
  };
});

import { GET, POST, DELETE } from "@/app/api/exams/[id]/draft/route";

const params = { params: Promise.resolve({ id: "exam-1" }) };
const existing = {
  answers: { q1: "texte déjà validé" },
  timeRemaining: 900,
  currentPart: 1,
  lastSync: "2026-12-04T09:00:00.000Z",
  revision: 7,
};

const openExam = (parts?: unknown[]) => ({
  id: "exam-1",
  type: "MOCK",
  status: "PUBLISHED",
  title: "Examen",
  scheduledAt: new Date(Date.now() - 3_600_000),
  opensOn: new Date(Date.now() - 86_400_000),
  ...(parts ? { parts } : {}),
});

function post(body: unknown, extraHeaders: Record<string, string> = {}) {
  return new Request("http://localhost/api/exams/exam-1/draft", {
    method: "POST",
    headers: { "content-type": "application/json", ...extraHeaders },
    body: typeof body === "string" ? body : JSON.stringify(body),
  });
}

function get() {
  return new Request("http://localhost/api/exams/exam-1/draft", { method: "GET" });
}

beforeEach(() => {
  vi.clearAllMocks();
  // Le routeur appelle la variante « with status » ; on la fait déléguer au
  // mock historique pour conserver les assertions d'isolation existantes.
  deps.loadDraftWithStatus.mockImplementation(
    async (examId: string, userId: string) => ({
      draft: await deps.loadDraft(examId, userId),
      available: true,
    }),
  );
  deps.getCurrentUser.mockResolvedValue({ id: "user-1", role: "user" });
  deps.getAdminUser.mockResolvedValue(null);
  db.examFindUnique.mockResolvedValue(
    openExam([
      {
        id: "part-open",
        type: "OPEN",
        questions: [{ id: "q1" }, { id: "q2" }],
      },
      {
        id: "part-case",
        type: "CASE_STUDY",
        questions: [],
      },
    ]),
  );
  db.enrollmentFindUnique.mockResolvedValue(null);
  db.sessionFindFirst.mockResolvedValue(null);
  deps.saveDraft.mockResolvedValue({ saved: true, stale: false, draft: null });
  deps.loadDraft.mockResolvedValue(existing);
  deps.deleteDraft.mockResolvedValue(true);
});

describe("rattachement des réponses au bon examen", () => {
  it("accepte les questions de l'examen", async () => {
    const res = await POST(post({ answers: { q1: "A" }, revision: 8 }), params);
    expect(res.status).toBe(200);
    expect(deps.saveDraft).toHaveBeenCalledWith(
      "exam-1",
      "user-1",
      expect.objectContaining({ answers: { q1: "A" }, revision: 8 }),
    );
  });

  it("accepte la clé legacy part3 d'une étude de cas sans question", async () => {
    const res = await POST(post({ answers: { part3: "Composition" } }), params);
    expect(res.status).toBe(200);
  });

  it("refuse une clé appartenant à un autre examen sans rien écrire", async () => {
    const res = await POST(post({ answers: { "autre-examen-q1": "A" } }), params);
    expect(res.status).toBe(400);
    expect((await res.json()).code).toBe("DRAFT_INVALID");
    expect(deps.saveDraft).not.toHaveBeenCalled();
  });

  it("un examen sans catalogue dans le contexte reste compatible", async () => {
    db.examFindUnique.mockResolvedValue(openExam());
    const res = await POST(post({ answers: { q1: "A" } }), params);
    expect(res.status).toBe(200);
  });
});

describe("préservation du texte et des révisions", () => {
  it("transmet accents, Unicode, paragraphes et la date de frappe intacts", async () => {
    const text = "Éléphant 🦁\n\nDeuxième paragraphe, accents éàç.\r\nTroisième ligne";
    const res = await POST(
      post({
        answers: { q1: text },
        timeRemaining: 42,
        currentPart: 2,
        revision: 123,
        updatedAt: "2026-12-04T11:22:33.000Z",
      }),
      params,
    );
    expect(res.status).toBe(200);
    expect(deps.saveDraft).toHaveBeenCalledWith("exam-1", "user-1", {
      answers: { q1: text },
      timeRemaining: 42,
      currentPart: 2,
      lastSync: "2026-12-04T11:22:33.000Z",
      revision: 123,
      updatedAt: "2026-12-04T11:22:33.000Z",
    });
  });

  it("un payload invalide ne détruit pas le dernier brouillon valide", async () => {
    const invalidPayloads: unknown[] = [
      { answers: { q1: "x".repeat(20_001) }, revision: 99 },
      { answers: { q1: "A" }, revision: -1 },
      { answers: { q1: "A" }, revision: 1.5 },
      { answers: { q1: "A" }, revision: Number.MAX_SAFE_INTEGER },
      { answers: { q1: "A" }, timeRemaining: -5 },
      { answers: { q1: "A" }, currentPart: 0 },
      { answers: { q1: "A" }, lastSync: 42 },
      { answers: "pas-un-objet" },
    ];
    for (const payload of invalidPayloads) {
      const res = await POST(post(payload), params);
      expect(res.status, JSON.stringify(payload).slice(0, 60)).toBe(400);
    }
    expect(deps.saveDraft).not.toHaveBeenCalled();
    expect(deps.deleteDraft).not.toHaveBeenCalled();
    const read = await GET(get(), params);
    expect((await read.json()).draft).toEqual(existing);
  });

  it("rejette un corps JSON malformé et un content-length abusif", async () => {
    expect((await POST(post("{broken"), params)).status).toBe(400);
    expect(
      (await POST(post({ answers: { q1: "A" } }, { "content-length": "600000" }), params))
        .status,
    ).toBe(413);
    expect(deps.saveDraft).not.toHaveBeenCalled();
  });
});

describe("état de synchronisation fidèle à l'API", () => {
  it("refuse de confirmer une écriture non sauvegardée", async () => {
    deps.saveDraft.mockResolvedValue({ saved: false, stale: false, draft: null });
    const res = await POST(post({ answers: { q1: "A" } }), params);
    expect(res.status).toBe(503);
    expect((await res.json()).code).toBe("DRAFT_STORAGE_UNAVAILABLE");
  });

  it("signale une révision plus récente côté serveur", async () => {
    deps.saveDraft.mockResolvedValue({ saved: false, stale: true, draft: existing });
    const res = await POST(post({ answers: { q1: "ancien" }, revision: 2 }), params);
    expect(res.status).toBe(409);
    expect((await res.json()).code).toBe("DRAFT_STALE");
  });

  it("un brouillon vide n'est pas confondu avec une erreur d'écriture", async () => {
    deps.loadDraft.mockResolvedValue(null);
    const res = await GET(get(), params);
    expect(res.status).toBe(200);
    expect((await res.json()).draft).toBeNull();
    // Côté écriture, l'indisponibilité est bien signalée au client.
    deps.saveDraft.mockResolvedValue({ saved: false, stale: false, draft: null });
    const write = await POST(post({ answers: { q1: "A" } }), params);
    expect(write.status).toBe(503);
  });

  it("distingue Redis indisponible (503) de brouillon vide", async () => {
    deps.loadDraftWithStatus.mockResolvedValue({ draft: null, available: false });
    const res = await GET(get(), params);
    expect(res.status).toBe(503);
    expect((await res.json()).code).toBe("DRAFT_STORAGE_UNAVAILABLE");
  });

  it("ne retourne jamais le brouillon d'un autre candidat", async () => {
    deps.getCurrentUser.mockResolvedValue({ id: "user-2", role: "user" });
    const res = await GET(get(), params);
    expect(res.status).toBe(200);
    expect(deps.loadDraft).toHaveBeenCalledWith("exam-1", "user-2");
    expect(deps.loadDraft).not.toHaveBeenCalledWith("exam-1", "user-1");
  });

  it("la suppression reste liée à l'utilisateur authentifié", async () => {
    const res = await DELETE(
      new Request("http://localhost/api/exams/exam-1/draft", { method: "DELETE" }),
      params,
    );
    expect(res.status).toBe(200);
    expect(deps.deleteDraft).toHaveBeenCalledWith("exam-1", "user-1");
  });
});
