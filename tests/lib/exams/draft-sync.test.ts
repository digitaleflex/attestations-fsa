/**
 * File de synchronisation et règle de restauration (#479), sans React ni Redis.
 */
import { describe, expect, it, vi } from "vitest";
import {
  chooseDraft,
  DraftSyncQueue,
  isValidDraftSnapshot,
  localDraftKey,
  nextRevision,
  normalizeRevision,
  parseLocalDraft,
  sameAnswers,
  serializeLocalDraft,
  type DraftSnapshot,
} from "@/lib/exams/draft-sync";

function snapshot(overrides: Partial<DraftSnapshot> = {}): DraftSnapshot {
  return {
    answers: { q1: "premier paragraphe" },
    timeRemaining: 1200,
    currentPart: 1,
    revision: 5,
    lastSync: "2026-12-04T10:00:00.000Z",
    ...overrides,
  };
}

describe("sérialisation locale", () => {
  it("conserve intégralement accents, Unicode, paragraphes et CRLF", () => {
    const text =
      "Éléphant 🦁 — premier paragraphe\n\nDeuxième paragraphe avec l’accent.\r\nTroisième ligne\tfin";
    const draft = snapshot({ answers: { q1: text } });
    const restored = parseLocalDraft(serializeLocalDraft(draft));
    expect(restored?.answers.q1).toBe(text);
    expect(restored?.answers.q1).toHaveLength(text.length);
  });

  it("ignore une copie locale corrompue sans la casser", () => {
    expect(parseLocalDraft("{oops")).toBeNull();
    expect(parseLocalDraft(JSON.stringify({ answers: { q1: 5 } }))).toBeNull();
    expect(isValidDraftSnapshot(snapshot())).toBe(true);
    expect(localDraftKey("exam-1")).toBe("exam-exam-1-draft");
  });

  it("la révision est strictement croissante, y compris dans la même ms", () => {
    expect(nextRevision(0, 1_000)).toBe(1_000);
    expect(nextRevision(1_000, 1_000)).toBe(1_001);
    expect(nextRevision(50, 1)).toBe(51);
    expect(normalizeRevision(-1)).toBe(0);
    expect(sameAnswers(snapshot(), snapshot({ revision: 9 }))).toBe(true);
  });
});

describe("règle déterministe de restauration", () => {
  it("la version serveur plus récente gagne sans écraser le local plus ancien", () => {
    const local = snapshot({ revision: 5 });
    const server = snapshot({ revision: 8, answers: { q1: "serveur" } });
    const choice = chooseDraft(local, server);
    expect(choice?.source).toBe("server");
    expect(choice?.chosen.answers.q1).toBe("serveur");
    expect(choice?.needsPush).toBe(false);
  });

  it("la version locale plus récente gagne et est repoussée", () => {
    const local = snapshot({ revision: 12, answers: { q1: "frappe récente" } });
    const server = snapshot({ revision: 8, answers: { q1: "serveur ancien" } });
    const choice = chooseDraft(local, server);
    expect(choice?.source).toBe("local");
    expect(choice?.chosen.answers.q1).toBe("frappe récente");
    expect(choice?.needsPush).toBe(true);
  });

  it("à révision égale, la modification candidat la plus tardive gagne", () => {
    const local = snapshot({ lastSync: "2026-12-04T09:00:00.000Z" });
    const server = snapshot({
      lastSync: "2026-12-04T11:00:00.000Z",
      answers: { q1: "serveur plus tard" },
    });
    expect(chooseDraft(local, server)?.source).toBe("server");
  });

  it("à révision et date égales, le local gagne (frappe non synchronisée)", () => {
    const local = snapshot({ answers: { q1: "local" } });
    const server = snapshot({ answers: { q1: "serveur" } });
    const choice = chooseDraft(local, server);
    expect(choice?.source).toBe("local");
    expect(choice?.tieBreak).toBe(true);
    expect(choice?.needsPush).toBe(true);
  });

  it("gère un brouillon uniquement local ou uniquement serveur", () => {
    expect(chooseDraft(snapshot(), null)?.source).toBe("local");
    expect(chooseDraft(null, snapshot())?.source).toBe("server");
    expect(chooseDraft(null, null)).toBeNull();
  });
});

describe("file sérialisée : courses et états", () => {
  it("ne laisse qu'une requête en vol et conserve la révision la plus récente", async () => {
    let inFlight = 0;
    let maxInFlight = 0;
    const sent: number[] = [];
    const acks = new Map<number, (value: { saved: boolean; revision: number }) => void>();

    const queue = new DraftSyncQueue({
      send: (draft) => {
        inFlight += 1;
        maxInFlight = Math.max(maxInFlight, inFlight);
        sent.push(draft.revision);
        return new Promise((resolve) => acks.set(draft.revision, resolve));
      },
    });

    const first = queue.enqueue(snapshot({ revision: 2 }));
    await Promise.resolve(); // laisse démarrer le premier envoi
    const second = queue.enqueue(snapshot({ revision: 9 }));
    expect(inFlight).toBe(1);
    expect(sent).toEqual([2]);

    inFlight -= 1;
    acks.get(2)!({ saved: true, revision: 2 });
    await Promise.resolve(); // la file enchaîne sur la révision 9
    expect(sent).toEqual([2, 9]);
    expect(maxInFlight).toBe(1);

    inFlight -= 1;
    acks.get(9)!({ saved: true, revision: 9 });
    await Promise.all([first, second]);
    expect(sent).toEqual([2, 9]);
  });

  it("ne déclare « saved » que pour la dernière version confirmée", async () => {
    const sent: number[] = [];
    const states: Array<{ state: string; revision?: number }> = [];
    const queue = new DraftSyncQueue({
      send: async (draft) => {
        sent.push(draft.revision);
        return { saved: true, revision: draft.revision };
      },
      onState: (state, ack) => states.push({ state, revision: ack?.revision }),
    });
    await queue.enqueue(snapshot({ revision: 2 }));
    expect(states.at(-1)).toEqual({ state: "saved", revision: 2 });

    // Deux versions en rafale : seul ACK de la plus récente doit être « saved ».
    const p = queue.enqueue(snapshot({ revision: 3 }));
    await Promise.resolve(); // le premier envoi est parti
    await queue.enqueue(snapshot({ revision: 4 }));
    await p;
    expect(sent).toEqual([2, 3, 4]);
    expect(states.filter((s) => s.state === "saved").map((s) => s.revision)).toEqual([2, 4]);
  });

  it("une réponse 409 DRAFT_STALE déclenche la resynchronisation", async () => {
    const onStale = vi.fn();
    const queue = new DraftSyncQueue({
      send: async () => ({ saved: false, revision: -1, code: "DRAFT_STALE" }),
      onStale,
    });
    await queue.enqueue(snapshot({ revision: 1 }));
    expect(onStale).toHaveBeenCalledTimes(1);
    expect(queue.hasPending).toBe(true);
  });

  it("stop() empêche toute écriture après la soumission", async () => {
    const send = vi.fn(async () => ({ saved: true, revision: 1 }));
    const queue = new DraftSyncQueue({ send });
    queue.stop();
    await queue.enqueue(snapshot());
    expect(send).not.toHaveBeenCalled();
  });
});
