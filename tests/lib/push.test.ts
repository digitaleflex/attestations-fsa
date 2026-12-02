import { describe, it, expect, vi } from "vitest";
import {
  isPushConfigured,
  sendPushToUser,
  type PushStore,
} from "../../lib/push";

function store(
  subs: Array<{ endpoint: string; p256dh: string; auth: string }>,
  onDelete?: (endpoint: string) => void,
): PushStore {
  return {
    pushSubscription: {
      findMany: vi.fn(async () => subs),
      delete: vi.fn(async (args: { where: { endpoint: string } }) => {
        onDelete?.(args.where.endpoint);
        return {};
      }),
    },
  };
}

const SUB = { endpoint: "https://push.example/e1", p256dh: "p", auth: "a" };

describe("annonce des résultats par téléphone (lib/push.ts)", () => {
  it("envoie au terminal du candidat avec verdict + lien", async () => {
    const sent: Array<{ sub: unknown; payload: string }> = [];
    const sender = {
      sendNotification: vi.fn(async (sub: unknown, payload: string) => {
        sent.push({ sub, payload });
      }),
    };
    const res = await sendPushToUser(store([SUB]), sender, "user-1", {
      title: "Résultat disponible ! 🎉",
      body: "Examen : 82.00/100 — voir le détail.",
      url: "/attestations",
    });
    expect(res).toMatchObject({ sent: 1, pruned: 0, skipped: false });
    const payload = JSON.parse(sent[0].payload as string);
    expect(payload).toMatchObject({
      title: "Résultat disponible ! 🎉",
      url: "/attestations",
    });
    expect(payload.body).toContain("82.00/100");
  });

  it("ignore sans sender (VAPID non configuré) sans lever", async () => {
    const sender = { sendNotification: vi.fn(async () => {}) };
    const res = await sendPushToUser(store([SUB]), null, "user-1", {
      title: "t",
      body: "b",
      url: "/results",
    });
    expect(res.skipped).toBe(true);
    expect(sender.sendNotification).not.toHaveBeenCalled();
  });

  it("ignore sans abonnement (téléphone jamais activé)", async () => {
    const sender = { sendNotification: vi.fn(async () => {}) };
    const res = await sendPushToUser(store([]), sender, "user-1", {
      title: "t",
      body: "b",
      url: "/results",
    });
    expect(res).toMatchObject({ sent: 0, skipped: true });
  });

  it("purge les endpoints morts (410) au lieu de les réessayer", async () => {
    const pruned: string[] = [];
    const sender = {
      sendNotification: vi.fn(async () => {
        const error = new Error("gone") as Error & { statusCode: number };
        error.statusCode = 410;
        throw error;
      }),
    };
    const res = await sendPushToUser(store([SUB], (e) => pruned.push(e)), sender, "user-1", {
      title: "t",
      body: "b",
      url: "/results",
    });
    expect(res).toMatchObject({ sent: 0, pruned: 1, skipped: false });
    expect(pruned).toEqual([SUB.endpoint]);
  });

  it("n'échoue jamais sur erreur transitoire (la correction continue)", async () => {
    const sender = {
      sendNotification: vi.fn(async () => {
        throw new Error("réseau");
      }),
    };
    const res = await sendPushToUser(store([SUB]), sender, "user-1", {
      title: "t",
      body: "b",
      url: "/results",
    });
    expect(res).toMatchObject({ sent: 0, pruned: 0, skipped: false });
  });

  it("isPushConfigured reflète les clés VAPID", () => {
    const prev = { ...process.env };
    delete process.env.VAPID_PUBLIC_KEY;
    delete process.env.VAPID_PRIVATE_KEY;
    expect(isPushConfigured()).toBe(false);
    process.env.VAPID_PUBLIC_KEY = "pub";
    process.env.VAPID_PRIVATE_KEY = "priv";
    expect(isPushConfigured()).toBe(true);
    process.env = prev;
  });
});
