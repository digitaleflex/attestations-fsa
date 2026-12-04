import { describe, it, expect, beforeEach, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  loadDraft: vi.fn(),
  isRedisReady: vi.fn(),
}));

vi.mock("@/lib/exam-draft", () => ({
  loadDraft: mocks.loadDraft,
}));

vi.mock("@/lib/redis", () => ({
  isRedisReady: mocks.isRedisReady,
}));

import {
  buildPartProgress,
  canAdminViewLiveDrafts,
  classifyLiveSession,
  readAdminDraftView,
  readDraftSync,
  UNSYNCED_WARNING,
  type DraftSyncInfo,
} from "@/lib/admin/live-sessions";

const NOW = new Date("2026-06-01T12:00:00.000Z");
const session = { status: "IN_PROGRESS", expiresAt: new Date("2026-06-01T13:00:00.000Z") };
const draft = {
  answers: { q1: "A", q2: "", part2: "Un texte" },
  timeRemaining: 1800,
  currentPart: 2,
  lastSync: "2026-06-01T11:59:30.000Z",
};

function synced(sync: Partial<DraftSyncInfo> = {}): DraftSyncInfo {
  return {
    synced: true,
    lastSync: draft.lastSync,
    currentPart: 2,
    answeredKeys: ["q1", "part2"],
    answeredCount: 2,
    stale: false,
    reason: null,
    warning: null,
    ...sync,
  };
}

beforeEach(() => {
  vi.clearAllMocks();
  mocks.isRedisReady.mockReturnValue(true);
  mocks.loadDraft.mockResolvedValue(draft);
  vi.stubEnv("ADMIN_LIVE_DRAFT_VIEWER_IDS", "admin-1");
});

describe("classifyLiveSession — catégories distinctes (#477)", () => {
  it("distingue DRAFT, IN_PROGRESS, PENDING_REVIEW, GRADED et les sessions closes", () => {
    expect(classifyLiveSession(session, synced(), NOW)).toBe("DRAFT");
    expect(classifyLiveSession(session, synced({ synced: false, answeredCount: 0 }), NOW)).toBe("IN_PROGRESS");
    expect(classifyLiveSession({ status: "PENDING_REVIEW", expiresAt: null }, synced(), NOW)).toBe("PENDING_REVIEW");
    expect(classifyLiveSession({ status: "GRADED", expiresAt: null }, synced(), NOW)).toBe("GRADED");
    expect(classifyLiveSession({ status: "COMPLETED", expiresAt: null }, synced(), NOW)).toBe("GRADED");
    expect(classifyLiveSession({ status: "ARCHIVED", expiresAt: null }, synced(), NOW)).toBe("ABANDONED");
  });

  it("une session active hors délai est EXPIRED, même avec un brouillon", () => {
    const expired = { status: "IN_PROGRESS", expiresAt: new Date("2026-06-01T11:00:00.000Z") };
    expect(classifyLiveSession(expired, synced(), NOW)).toBe("EXPIRED");
  });
});

describe("readDraftSync — métadonnées uniquement", () => {
  it("ne renvoie aucune réponse et signale une synchro récente", async () => {
    const info = await readDraftSync("exam-1", "user-1", session, NOW);
    expect(info.synced).toBe(true);
    expect(info.lastSync).toBe(draft.lastSync);
    expect(info.answeredCount).toBe(2);
    expect(info.answeredKeys).toEqual(["q1", "part2"]);
    expect(info.warning).toBeNull();
    expect(JSON.stringify(info)).not.toContain("\"answers\"");
    expect(mocks.loadDraft).toHaveBeenCalledWith("exam-1", "user-1");
  });

  it("TTL Redis expiré (loadDraft = null) ⇒ non synchronisé + avertissement", async () => {
    mocks.loadDraft.mockResolvedValue(null);
    const info = await readDraftSync("exam-1", "user-1", session, NOW);
    expect(info.synced).toBe(false);
    expect(info.reason).toBe("NO_DRAFT");
    expect(info.warning).toBe(UNSYNCED_WARNING);
  });

  it("Redis indisponible ⇒ mode dégradé, sans accès Redis", async () => {
    mocks.isRedisReady.mockReturnValue(false);
    const info = await readDraftSync("exam-1", "user-1", session, NOW);
    expect(info.reason).toBe("REDIS_UNAVAILABLE");
    expect(info.warning).toBe(UNSYNCED_WARNING);
    expect(mocks.loadDraft).not.toHaveBeenCalled();
  });

  it("panne Redis inattendue ⇒ avertissement et pas d'erreur", async () => {
    mocks.loadDraft.mockRejectedValue(new Error("redis down"));
    const info = await readDraftSync("exam-1", "user-1", session, NOW);
    expect(info.synced).toBe(false);
    expect(info.warning).toBe(UNSYNCED_WARNING);
  });

  it("signal une synchro trop ancienne", async () => {
    mocks.loadDraft.mockResolvedValue({ ...draft, lastSync: "2026-06-01T11:00:00.000Z" });
    const info = await readDraftSync("exam-1", "user-1", session, NOW);
    expect(info.stale).toBe(true);
    expect(info.warning).toBe(UNSYNCED_WARNING);
  });

  it("ne lit jamais Redis pour une session soumise", async () => {
    const info = await readDraftSync("exam-1", "user-1", { status: "PENDING_REVIEW", expiresAt: null }, NOW);
    expect(info.reason).toBe("SESSION_LOCKED");
    expect(mocks.loadDraft).not.toHaveBeenCalled();
  });
});

describe("readAdminDraftView — lecture du brouillon", () => {
  it("renvoie les réponses de la dernière version synchronisée, sans barème", async () => {
    const result = await readAdminDraftView("exam-1", "user-1", session, NOW);
    expect(result.available).toBe(true);
    expect(result.draft?.answers).toEqual(draft.answers);
    expect(result.draft?.lastSync).toBe(draft.lastSync);
    expect(JSON.stringify(result)).not.toMatch(/isCorrect|score|modelAnswer|gradingNotes/);
  });

  it("refuse une session soumise même si une clé Redis résiduelle existe", async () => {
    const result = await readAdminDraftView(
      "exam-1",
      "user-1",
      { status: "GRADED", expiresAt: null },
      NOW,
    );
    expect(result.available).toBe(false);
    expect(result.reason).toBe("SESSION_LOCKED");
    expect(result.draft).toBeNull();
    expect(mocks.loadDraft).not.toHaveBeenCalled();
  });

  it("refuse une session expirée", async () => {
    const result = await readAdminDraftView(
      "exam-1",
      "user-1",
      { status: "IN_PROGRESS", expiresAt: new Date("2026-06-01T11:00:00.000Z") },
      NOW,
    );
    expect(result.reason).toBe("SESSION_LOCKED");
    expect(mocks.loadDraft).not.toHaveBeenCalled();
  });

  it("indisponibilité Redis et expiration TTL ⇒ indisponible", async () => {
    mocks.isRedisReady.mockReturnValue(false);
    expect((await readAdminDraftView("exam-1", "user-1", session, NOW)).reason).toBe("REDIS_UNAVAILABLE");
    mocks.isRedisReady.mockReturnValue(true);
    mocks.loadDraft.mockResolvedValue(null);
    expect((await readAdminDraftView("exam-1", "user-1", session, NOW)).reason).toBe("NO_DRAFT");
  });
});

describe("politique et progression", () => {
  it("seuls les admin ID explicitement autorisés lisent les brouillons (fail-closed)", () => {
    expect(canAdminViewLiveDrafts(null)).toBe(false);
    expect(canAdminViewLiveDrafts({ id: "u1", role: "user" })).toBe(false);
    expect(canAdminViewLiveDrafts({ id: "a1", role: "admin" })).toBe(false);
    expect(canAdminViewLiveDrafts({ id: "admin-1", role: "admin" })).toBe(true);
    vi.stubEnv("ADMIN_LIVE_DRAFT_VIEWER_IDS", "");
    expect(canAdminViewLiveDrafts({ id: "admin-1", role: "admin" })).toBe(false);
    vi.stubEnv("ADMIN_LIVE_DRAFT_VIEWER_IDS", "admin-1");
  });

  it("ADMIN_LIVE_DRAFT_VIEWER_IDS limite la consultation à une liste d'admins", () => {
    vi.stubEnv("ADMIN_LIVE_DRAFT_VIEWER_IDS", "allowed-1, allowed-2");
    expect(canAdminViewLiveDrafts({ id: "allowed-1", role: "admin" })).toBe(true);
    expect(canAdminViewLiveDrafts({ id: "denied", role: "admin" })).toBe(false);
  });

  it("calcule une progression par partie sans exposer les réponses", () => {
    const progress = buildPartProgress(
      [
        { order: 1, id: "p1", questions: [{ id: "q1" }, { id: "q2" }] },
        { order: 2, id: "p2", questions: [] },
      ],
      ["q1", "part2"],
    );
    expect(progress).toEqual([
      { order: 1, answered: 1, total: 2 },
      { order: 2, answered: 1, total: 1 },
    ]);
  });
});
