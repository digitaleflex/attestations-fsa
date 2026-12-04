/**
 * Intégrité du stockage Redis du brouillon (#479).
 * Aucun Redis réel : le client est mocké, on vérifie les clés, le TTL, la
 * validation et le garde-fou de concurrence (révision monotone).
 */
import { beforeEach, describe, expect, it, vi } from "vitest";

const redis = vi.hoisted(() => ({
  ready: true,
  store: new Map<string, string>(),
  get: vi.fn(async (key: string) => redis.store.get(key) ?? null),
  set: vi.fn(async (key: string, value: string) => {
    redis.store.set(key, value);
    return "OK";
  }),
  del: vi.fn(async (key: string) => {
    redis.store.delete(key);
    return 1;
  }),
  eval: vi.fn(
    async (_script: string, _keys: string[], _args: unknown[]): Promise<unknown[]> => [1, "0"],
  ),
}));

vi.mock("@/lib/redis", () => ({
  getRedis: () => (redis.ready ? redis : null),
  isRedisReady: () => redis.ready,
}));

import {
  DRAFT_TTL_SECONDS,
  MAX_DRAFT_BYTES,
  MAX_DRAFT_TEXT_LENGTH,
  deleteDraft,
  draftRevision,
  isValidExamDraft,
  loadDraft,
  loadDraftWithStatus,
  saveDraft,
} from "@/lib/exam-draft";

const BASE = {
  answers: { q1: "Une réponse" },
  timeRemaining: 1200,
  currentPart: 1,
  lastSync: "2026-12-04T10:00:00.000Z",
  revision: 5,
};

beforeEach(() => {
  vi.clearAllMocks();
  redis.ready = true;
  redis.store.clear();
  redis.get.mockImplementation(async (key: string) => redis.store.get(key) ?? null);
  redis.set.mockImplementation(async (key: string, value: string) => {
    redis.store.set(key, value);
    return "OK";
  });
  redis.eval = vi.fn(
    async (_script: string, keys: string[], args: unknown[]) => {
      // Émule la condition Lua : accepte révision >= stockée et applique le SET.
      const raw = redis.store.get(keys[0]);
      const stored = raw ? (JSON.parse(raw).revision ?? 0) : 0;
      if (Number(args[1]) >= stored) {
        redis.store.set(keys[0], args[0] as string);
        return [1, args[1]];
      }
      return [0, String(stored)];
    },
  );
});

describe("validation et intégrité du texte", () => {
  it("accepte accents, Unicode, paragraphes et retours à la ligne intacts", () => {
    const answers = {
      q1: "Éléphant 🦁 — première ligne\n\nDeuxième paragraphe, avec l’accent.\r\nTroisième ligne",
    };
    const draft = { ...BASE, answers };
    expect(isValidExamDraft(draft)).toBe(true);
    expect(draft.answers.q1).toBe(answers.q1);
    expect(JSON.parse(JSON.stringify(draft)).answers.q1).toBe(answers.q1);
  });

  it("rejette les champs invalides sans jamais écrire", async () => {
    const bad = [
      { ...BASE, answers: { q1: 42 } },
      { ...BASE, answers: [] },
      { ...BASE, currentPart: 0 },
      { ...BASE, timeRemaining: -1 },
      { ...BASE, revision: -3 },
      { ...BASE, revision: 1.5 },
      { ...BASE, lastSync: "pas-une-date" },
      { ...BASE, answers: { q1: "x".repeat(MAX_DRAFT_TEXT_LENGTH + 1) } },
    ];
    for (const draft of bad) {
      expect(isValidExamDraft(draft), JSON.stringify(draft).slice(0, 60)).toBe(false);
      expect(await saveDraft("exam-1", "user-1", draft as never)).toEqual({
        saved: false,
        stale: false,
        draft: null,
      });
    }
    expect(redis.eval).not.toHaveBeenCalled();
    expect(redis.set).not.toHaveBeenCalled();
    expect(redis.store.size).toBe(0);
  });

  it("borne la taille totale en octets UTF-8", () => {
    const answers = Object.fromEntries(
      Array.from({ length: 60 }, (_, i) => [`q${i}`, "é".repeat(4_500)]),
    );
    expect(Buffer.byteLength(JSON.stringify({ ...BASE, answers }), "utf8")).toBeGreaterThan(
      MAX_DRAFT_BYTES,
    );
    expect(isValidExamDraft({ ...BASE, answers })).toBe(false);
  });

  it("normalise une révision absente (brouillon historique)", () => {
    expect(draftRevision({ answers: {} })).toBe(0);
    expect(draftRevision(null)).toBe(0);
    expect(draftRevision({ revision: Number.MAX_SAFE_INTEGER })).toBe(Number.MAX_SAFE_INTEGER);
  });
});

describe("écriture Redis : TTL, clés, concurrence", () => {
  it("écrit avec un TTL de 24 h sous une clé exam + user", async () => {
    const result = await saveDraft("exam-1", "user-1", BASE);
    expect(result.saved).toBe(true);
    expect(redis.eval).toHaveBeenCalledTimes(1);
    const [script, keys, args] = redis.eval.mock.calls[0];
    expect(script).toContain("redis.call('SET'");
    expect(script).toContain("'EX'");
    expect(keys).toEqual(["exam:draft:exam-1:user-1"]);
    expect(args[2]).toBe(String(DRAFT_TTL_SECONDS));
    expect(DRAFT_TTL_SECONDS).toBe(86_400);
    expect(JSON.parse(args[0] as string).answers.q1).toBe(BASE.answers.q1);
  });

  it("ne peut pas écraser une version plus récente", async () => {
    const older = { ...BASE, revision: 2, answers: { q1: "ancien" } };
    const newer = { ...BASE, revision: 9, answers: { q1: "récent" } };
    expect((await saveDraft("exam-1", "user-1", newer)).saved).toBe(true);
    const result = await saveDraft("exam-1", "user-1", older);
    expect(result).toMatchObject({ saved: false, stale: true });
    expect(result.draft?.answers.q1).toBe("récent");
    expect((await loadDraft("exam-1", "user-1"))?.answers.q1).toBe("récent");
  });

  it("deux écritures finissant en ordre inverse conservent la plus récente", async () => {
    const resolvers: Array<(value: unknown) => void> = [];
    redis.eval.mockImplementation(
      () => new Promise((resolve) => resolvers.push(resolve as (v: unknown) => void)),
    );
    const newer = { ...BASE, revision: 20, answers: { q1: "20" } };
    const older = { ...BASE, revision: 10, answers: { q1: "10" } };

    const pOld = saveDraft("exam-1", "user-1", older);
    const pNew = saveDraft("exam-1", "user-1", newer);
    expect(resolvers).toHaveLength(2);

    // La version récente est acceptée EN PREMIER, l'ancienne finit ensuite :
    // le serveur doit refuser l'ancienne même si elle arrive la dernière.
    redis.store.set("exam:draft:exam-1:user-1", JSON.stringify(newer));
    resolvers[1]([1, "20"]);
    resolvers[0]([0, "20"]);

    const [oldResult, newResult] = await Promise.all([pOld, pNew]);
    expect(newResult.saved).toBe(true);
    expect(oldResult).toMatchObject({ saved: false, stale: true });
    expect(oldResult.draft?.answers.q1).toBe("20");
    expect((await loadDraft("exam-1", "user-1"))?.answers.q1).toBe("20");
  });

  it("isole les candidats et les examens", async () => {
    await saveDraft("exam-1", "user-1", BASE);
    expect(await loadDraft("exam-1", "user-2")).toBeNull();
    expect(await loadDraft("exam-2", "user-1")).toBeNull();
    expect((await loadDraft("exam-1", "user-1"))?.answers.q1).toBe(BASE.answers.q1);
    await deleteDraft("exam-1", "user-2");
    expect(await loadDraft("exam-1", "user-1")).not.toBeNull();
  });

  it("repli sans eval : set avec TTL et contrôle de révision", async () => {
    // @ts-expect-error client Redis minimal
    delete redis.eval;
    expect((await saveDraft("exam-1", "user-1", BASE)).saved).toBe(true);
    expect(redis.set).toHaveBeenCalledWith(
      "exam:draft:exam-1:user-1",
      expect.any(String),
      { ex: DRAFT_TTL_SECONDS },
    );
    expect((await saveDraft("exam-1", "user-1", { ...BASE, revision: 1 })).stale).toBe(true);
  });
});

describe("indisponibilité et expiration Redis", () => {
  it("n'écrit rien quand Redis n'est pas prêt", async () => {
    redis.ready = false;
    expect(await saveDraft("exam-1", "user-1", BASE)).toEqual({
      saved: false,
      stale: false,
      draft: null,
    });
    expect(redis.eval).not.toHaveBeenCalled();
    expect(await loadDraft("exam-1", "user-1")).toBeNull();
    expect(await loadDraftWithStatus("exam-1", "user-1")).toEqual({
      draft: null,
      available: false,
    });
    expect(await deleteDraft("exam-1", "user-1")).toBe(false);
  });

  it("distingue brouillon expiré et stockage disponible", async () => {
    await saveDraft("exam-1", "user-1", BASE);
    // TTL écoulé : Redis renvoie null.
    redis.store.clear();
    expect(await loadDraftWithStatus("exam-1", "user-1")).toEqual({
      draft: null,
      available: true,
    });
  });

  it("une panne de lecture est signalée, pas confondue avec un brouillon vide", async () => {
    redis.get.mockRejectedValueOnce(new Error("Redis down"));
    expect(await loadDraftWithStatus("exam-1", "user-1")).toEqual({
      draft: null,
      available: false,
    });
  });

  it("une valeur corrompue est ignorée sans être détruite", async () => {
    redis.store.set("exam:draft:exam-1:user-1", "{not-json");
    expect(await loadDraft("exam-1", "user-1")).toBeNull();
    expect(redis.store.has("exam:draft:exam-1:user-1")).toBe(true);
  });

  it("accepte un client qui désérialise déjà le JSON (Upstash)", async () => {
    redis.get.mockResolvedValueOnce({ ...BASE } as never);
    expect((await loadDraft("exam-1", "user-1"))?.answers.q1).toBe("Une réponse");
  });
});
