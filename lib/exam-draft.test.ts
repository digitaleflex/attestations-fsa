import { vi, describe, it, expect, beforeEach } from "vitest";

vi.mock("@/lib/redis", () => ({
  getRedis: vi.fn(),
  isRedisReady: vi.fn(),
}));

import { saveDraft, loadDraft, deleteDraft } from "./exam-draft";
import { getRedis, isRedisReady } from "@/lib/redis";

const mockRedis = {
  set: vi.fn(),
  get: vi.fn(),
  del: vi.fn(),
};

const mockGetRedis = getRedis as ReturnType<typeof vi.fn>;
const mockIsReady = isRedisReady as ReturnType<typeof vi.fn>;
const mockDraft = { answers: { q1: "A" }, timeRemaining: 3000, currentPart: 1, lastSync: new Date().toISOString() };

describe("saveDraft", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockGetRedis.mockReturnValue(mockRedis);
  });

  it("ne sauvegarde pas si Redis n'est pas prêt", async () => {
    mockIsReady.mockReturnValue(false);
    const result = await saveDraft("exam-1", "user-1", mockDraft);
    expect(result.saved).toBe(false);
    expect(mockRedis.set).not.toHaveBeenCalled();
  });

  it("sauvegarde avec TTL de 24h", async () => {
    mockIsReady.mockReturnValue(true);
    mockRedis.set.mockResolvedValue("OK");
    const result = await saveDraft("exam-1", "user-1", mockDraft);
    expect(result.saved).toBe(true);
    // #479 — le brouillon persisté porte désormais `revision` et `syncedAt`
    // pour arbitrer les sauvegardes concurrentes et la restauration.
    expect(mockRedis.set).toHaveBeenCalledTimes(1);
    const [key, serialized, options] = mockRedis.set.mock.calls[0];
    expect(key).toBe("exam:draft:exam-1:user-1");
    expect(options).toEqual({ ex: 86_400 });
    expect(JSON.parse(serialized as string)).toMatchObject({
      ...mockDraft,
      revision: 0,
      syncedAt: expect.any(String),
    });
  });

  it("retourne false en cas d'erreur", async () => {
    mockIsReady.mockReturnValue(true);
    mockRedis.set.mockRejectedValue(new Error("Redis down"));
    const result = await saveDraft("exam-1", "user-1", mockDraft);
    expect(result.saved).toBe(false);
  });
});

describe("loadDraft", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockGetRedis.mockReturnValue(mockRedis);
  });

  it("retourne null si Redis pas prêt", async () => {
    mockIsReady.mockReturnValue(false);
    const result = await loadDraft("exam-1", "user-1");
    expect(result).toBeNull();
  });

  it("retourne le brouillon existant", async () => {
    mockIsReady.mockReturnValue(true);
    mockRedis.get.mockResolvedValue(JSON.stringify(mockDraft));
    const result = await loadDraft("exam-1", "user-1");
    expect(result).toEqual(mockDraft);
  });

  it("retourne null si pas de brouillon", async () => {
    mockIsReady.mockReturnValue(true);
    mockRedis.get.mockResolvedValue(null);
    const result = await loadDraft("exam-1", "user-1");
    expect(result).toBeNull();
  });
});

describe("deleteDraft", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockGetRedis.mockReturnValue(mockRedis);
  });

  it("ne supprime pas si Redis pas prêt", async () => {
    mockIsReady.mockReturnValue(false);
    const result = await deleteDraft("exam-1", "user-1");
    expect(result).toBe(false);
  });

  it("supprime le brouillon", async () => {
    mockIsReady.mockReturnValue(true);
    mockRedis.del.mockResolvedValue(1);
    const result = await deleteDraft("exam-1", "user-1");
    expect(result).toBe(true);
    expect(mockRedis.del).toHaveBeenCalledWith("exam:draft:exam-1:user-1");
  });
});
