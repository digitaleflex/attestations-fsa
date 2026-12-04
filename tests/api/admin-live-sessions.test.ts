import { describe, it, expect, beforeEach, vi } from "vitest";

const db = vi.hoisted(() => ({
  count: vi.fn(),
  findMany: vi.fn(),
  findUnique: vi.fn(),
}));
const deps = vi.hoisted(() => ({
  getAdminUser: vi.fn(),
  createAuditLog: vi.fn(),
  loadDraft: vi.fn(),
  isRedisReady: vi.fn(),
}));

vi.mock("@/lib/prisma", () => ({
  prisma: { examSession: db },
}));
vi.mock("@/lib/auth", () => ({ getAdminUser: deps.getAdminUser }));
vi.mock("@/lib/audit", () => ({ createAuditLog: deps.createAuditLog }));
vi.mock("@/lib/exam-draft", () => ({ loadDraft: deps.loadDraft }));
vi.mock("@/lib/redis", () => ({ isRedisReady: deps.isRedisReady }));

import { GET as listSessions } from "@/app/api/admin/sessions/route";
import { GET as getSession } from "@/app/api/admin/sessions/[id]/route";

const NOW = new Date();
const draft = {
  answers: { q1: "A", part2: "Une réponse rédactionnelle" },
  timeRemaining: 1800,
  currentPart: 2,
  lastSync: new Date(Date.now() - 30_000).toISOString(),
};

function makeRow(overrides: Record<string, unknown> = {}) {
  return {
    id: "session-1",
    examId: "exam-1",
    userId: "candidate-1",
    status: "IN_PROGRESS",
    startedAt: NOW,
    submittedAt: null,
    expiresAt: new Date(Date.now() + 60 * 60_000),
    candidate: { id: "candidate-1", name: "Alice", email: "alice@example.test" },
    exam: {
      id: "exam-1",
      name: "Examen A",
      formationId: "formation-1",
      formation: { id: "formation-1", name: "FSA" },
      parts: [
        {
          id: "part-1",
          order: 1,
          title: "QCM",
          questions: [{ id: "q1", text: "Question 1", order: 1, options: [{ id: "A", text: "Réponse A" }] }],
        },
      ],
    },
    ...overrides,
  };
}

function listRequest(query = "") {
  return new Request(`http://localhost/api/admin/sessions${query}`);
}

function detailRequest(query = "") {
  return new Request(`http://localhost/api/admin/sessions/session-1${query}`, {
    headers: { "x-forwarded-for": "203.0.113.7" },
  });
}

const detailParams = { params: Promise.resolve({ id: "session-1" }) };

beforeEach(() => {
  vi.clearAllMocks();
  vi.stubEnv("ADMIN_LIVE_DRAFT_VIEWER_IDS", "admin-1");
  deps.getAdminUser.mockResolvedValue({ id: "admin-1", role: "admin" });
  deps.createAuditLog.mockResolvedValue(undefined);
  deps.isRedisReady.mockReturnValue(true);
  deps.loadDraft.mockResolvedValue(draft);
  db.count.mockResolvedValue(1);
  db.findMany.mockResolvedValue([makeRow()]);
  db.findUnique.mockResolvedValue(makeRow());
});

describe("GET /api/admin/sessions — liste et accès", () => {
  it("401 pour un candidat (pas d'admin)", async () => {
    deps.getAdminUser.mockResolvedValue(null);
    const res = await listSessions(listRequest());
    expect(res.status).toBe(401);
    expect(db.findMany).not.toHaveBeenCalled();
  });

  it("400 pour un statut inconnu", async () => {
    const res = await listSessions(listRequest("?status=UNKNOWN"));
    expect(res.status).toBe(400);
  });

  it("pagine et filtre côté serveur, sans exposer de réponse ni de correction", async () => {
    const res = await listSessions(
      listRequest(
        "?page=2&pageSize=10&examId=exam-1&formationId=formation-1&candidate=Alice&status=PENDING_REVIEW",
      ),
    );
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.pagination).toMatchObject({ page: 2, pageSize: 10 });
    expect(db.findMany).toHaveBeenCalledWith(
      expect.objectContaining({ skip: 10, take: 10, where: expect.any(Object) }),
    );
    const where = db.findMany.mock.calls[0][0].where;
    expect(where).toMatchObject({
      examId: "exam-1",
      exam: { formationId: "formation-1" },
      status: "PENDING_REVIEW",
    });
    expect(where.candidate.OR[0].name.contains).toBe("Alice");
    expect(res.headers.get("cache-control")).toBe("no-store");
    const serialized = JSON.stringify(body);
    expect(serialized).not.toMatch(/isCorrect|modelAnswer|gradingNotes|observations|finalScore/);
    expect(body.sessions[0].answers).toBeUndefined();
  });

  it("borne pageSize et distingue DRAFT de IN_PROGRESS sans userId client", async () => {
    db.findMany.mockResolvedValue([
      makeRow(),
      makeRow({ id: "session-2", status: "PENDING_REVIEW", submittedAt: NOW }),
    ]);
    const res = await listSessions(listRequest("?pageSize=9999&userId=other-user"));
    const body = await res.json();
    expect(body.pagination.pageSize).toBe(50);
    expect(body.sessions.map((s: { status: string }) => s.status)).toEqual([
      "DRAFT",
      "PENDING_REVIEW",
    ]);
    expect(deps.loadDraft).toHaveBeenCalledWith("exam-1", "candidate-1");
    expect(JSON.stringify(body)).not.toContain("other-user");
    expect(deps.createAuditLog).toHaveBeenCalledWith(
      expect.objectContaining({
        action: "ADMIN_LIVE_SESSIONS_VIEWED",
        newValue: expect.not.objectContaining({ answers: expect.anything() }),
      }),
    );
  });

  it("ne traite pas un userId arbitraire comme filtre candidat", async () => {
    await listSessions(listRequest("?userId=victim-1"));
    expect(db.findMany.mock.calls[0][0].where).not.toHaveProperty("userId", "victim-1");
  });
});

describe("GET /api/admin/sessions/[id] — brouillon et politique", () => {
  it("401 pour un candidat", async () => {
    deps.getAdminUser.mockResolvedValue(null);
    const res = await getSession(detailRequest(), detailParams);
    expect(res.status).toBe(401);
    expect(deps.loadDraft).not.toHaveBeenCalled();
  });

  it("403 pour un admin non autorisé par la politique, sans lecture Redis", async () => {
    vi.stubEnv("ADMIN_LIVE_DRAFT_VIEWER_IDS", "allowed-admin");
    const res = await getSession(detailRequest(), detailParams);
    expect(res.status).toBe(403);
    const body = await res.json();
    expect(body.draft.answers).toBeUndefined();
    expect(deps.loadDraft).not.toHaveBeenCalled();
    expect(deps.createAuditLog).toHaveBeenCalledWith(
      expect.objectContaining({
        action: "ADMIN_LIVE_DRAFT_VIEWED",
        newValue: expect.objectContaining({ denied: true, reason: "POLICY" }),
        ipAddress: "203.0.113.7",
      }),
    );
  });

  it("un autre candidat ne peut pas désigner le candidat cible via userId", async () => {
    deps.getAdminUser.mockResolvedValue(null);
    const res = await getSession(detailRequest("?userId=candidate-1"), detailParams);
    expect(res.status).toBe(401);
    expect(deps.loadDraft).not.toHaveBeenCalled();
  });

  it("l'admin autorisé lit le brouillon via les IDs de la session, sans barème", async () => {
    const res = await getSession(detailRequest("?userId=intruder"), detailParams);
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.status).toBe("DRAFT");
    expect(body.draft.available).toBe(true);
    expect(body.draft.answers.q1).toBe("A");
    expect(deps.loadDraft).toHaveBeenCalledWith("exam-1", "candidate-1");
    expect(JSON.stringify(body)).not.toMatch(/isCorrect|modelAnswer|gradingNotes|finalScore|observations/);
    expect(res.headers.get("cache-control")).toBe("no-store");
    const audit = deps.createAuditLog.mock.calls[0][0];
    expect(audit.newValue.answers).toBeUndefined();
    expect(audit.newValue).toMatchObject({ sessionId: "session-1", candidateId: "candidate-1" });
  });

  it("expiration Redis (TTL écoulé) ⇒ indisponible avec avertissement", async () => {
    deps.loadDraft.mockResolvedValue(null);
    const res = await getSession(detailRequest(), detailParams);
    const body = await res.json();
    expect(res.status).toBe(200);
    expect(body.draft.available).toBe(false);
    expect(body.draft.reason).toBe("NO_DRAFT");
    expect(body.draft.warning).toContain("non synchronisées");
  });

  it("indisponibilité Redis ⇒ 200 dégradé, jamais 500", async () => {
    deps.isRedisReady.mockReturnValue(false);
    const res = await getSession(detailRequest(), detailParams);
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.draft.reason).toBe("REDIS_UNAVAILABLE");
    expect(deps.loadDraft).not.toHaveBeenCalled();
  });

  it("soumission simultanée : la lecture Redis est jetée si la session est soumise", async () => {
    db.findUnique
      .mockResolvedValueOnce(makeRow())
      .mockResolvedValueOnce({ status: "PENDING_REVIEW", submittedAt: NOW });
    const res = await getSession(detailRequest(), detailParams);
    const body = await res.json();
    expect(res.status).toBe(200);
    expect(body.draft.available).toBe(false);
    expect(body.draft.answers).toBeUndefined();
  });

  it("après soumission, le brouillon supprimé n'est jamais relu", async () => {
    db.findUnique.mockResolvedValue(
      makeRow({ status: "PENDING_REVIEW", submittedAt: NOW }),
    );
    deps.loadDraft.mockResolvedValue(draft);
    const res = await getSession(detailRequest(), detailParams);
    const body = await res.json();
    expect(body.status).toBe("PENDING_REVIEW");
    expect(body.draft.reason).toBe("SESSION_LOCKED");
    expect(body.draft.answers).toBeUndefined();
    expect(deps.loadDraft).not.toHaveBeenCalled();
  });

  it("404 pour une session inexistante", async () => {
    db.findUnique.mockResolvedValue(null);
    const res = await getSession(detailRequest(), detailParams);
    expect(res.status).toBe(404);
  });
});
