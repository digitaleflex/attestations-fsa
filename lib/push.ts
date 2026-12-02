/**
 * Envoi push ciblé (Web Push / VAPID) — annonce des résultats au téléphone.
 *
 * Utilisé par la correction admin (`correct/route.ts`) : dès qu'une copie
 * est corrigée, le candidat abonné reçoit une notification système avec
 * verdict + lien, même application fermée.
 *
 * Règles :
 * - ciblé par `userId` (jamais de diffusion aveugle ici — voir
 *   `app/api/push/send` pour l'envoi de masse admin) ;
 * - silencieux en échec : pas de VAPID configuré, aucune erreur remontée —
 *   l'e-mail et la notification in-app restent les canaux garantis ;
 * - abonnements morts (410/404 côté fournisseur) supprimés pour ne pas
 *   accumuler des endpoints caducs.
 */
import type { Prisma } from "@prisma/client";

/** Client minimal requis : le client Prisma étendu du projet est assignable. */
export interface PrismaPushClient {
  pushSubscription: {
    findMany(
      args: Prisma.PushSubscriptionFindManyArgs,
    ): Promise<Array<{ endpoint: string; p256dh: string; auth: string }>>;
    delete(args: Prisma.PushSubscriptionDeleteArgs): Promise<unknown>;
  };
}

export interface PushPayload {
  title: string;
  body: string;
  url: string;
}

export interface PushSender {
  sendNotification: (
    subscription: { endpoint: string; keys: { p256dh: string; auth: string } },
    payload: string,
  ) => Promise<unknown>;
}

export interface PushStore {
  pushSubscription: {
    findMany: (args: {
      where: { userId: string };
      select: { endpoint: true; p256dh: true; auth: true };
    }) => Promise<Array<{ endpoint: string; p256dh: string; auth: string }>>;
    delete: (args: { where: { endpoint: string } }) => Promise<unknown>;
  };
}

export function isPushConfigured(): boolean {
  return Boolean(
    process.env.VAPID_PUBLIC_KEY && process.env.VAPID_PRIVATE_KEY,
  );
}

/**
 * Résultat d'envoi : combien de terminaux touchés, combien purgés.
 * Ne lève jamais : un push manqué ne doit jamais faire échouer une correction.
 */
export async function sendPushToUser(
  store: PushStore,
  sender: PushSender | null,
  userId: string,
  payload: PushPayload,
): Promise<{ sent: number; pruned: number; skipped: boolean }> {
  if (!sender || !userId) return { sent: 0, pruned: 0, skipped: true };
  let subscriptions: Array<{
    endpoint: string;
    p256dh: string;
    auth: string;
  }>;
  try {
    subscriptions = await store.pushSubscription.findMany({
      where: { userId },
      select: { endpoint: true, p256dh: true, auth: true },
    });
  } catch (error) {
    console.error("[push] lecture abonnements impossible:", error);
    return { sent: 0, pruned: 0, skipped: true };
  }
  if (subscriptions.length === 0) return { sent: 0, pruned: 0, skipped: true };

  const body = JSON.stringify({
    title: payload.title,
    body: payload.body,
    url: payload.url,
  });
  let sent = 0;
  let pruned = 0;
  await Promise.all(
    subscriptions.map(async (sub) => {
      try {
        await sender.sendNotification(
          {
            endpoint: sub.endpoint,
            keys: { p256dh: sub.p256dh, auth: sub.auth },
          },
          body,
        );
        sent += 1;
      } catch (error: unknown) {
        const statusCode = (error as { statusCode?: number })?.statusCode;
        if (statusCode === 404 || statusCode === 410) {
          try {
            await store.pushSubscription.delete({
              where: { endpoint: sub.endpoint },
            });
            pruned += 1;
          } catch {
            // purge best-effort
          }
        } else {
          console.error("[push] envoi impossible:", error);
        }
      }
    }),
  );
  return { sent, pruned, skipped: false };
}

export function prismaPushStore(prisma: PrismaPushClient): PushStore {
  return {
    pushSubscription: {
      findMany: (args) => prisma.pushSubscription.findMany(args),
      delete: (args) => prisma.pushSubscription.delete(args),
    },
  };
}

/**
 * Sender réel (web-push + clés VAPID serveur). `null` si non configuré —
 * l'appelant bascule alors en `skipped` sans bruit.
 */
export async function realPushSender(): Promise<PushSender | null> {
  if (!isPushConfigured()) return null;
  const { default: webpush } = await import("web-push");
  webpush.setVapidDetails(
    process.env.VAPID_SUBJECT || "mailto:contact@fermestandre.com",
    process.env.VAPID_PUBLIC_KEY as string,
    process.env.VAPID_PRIVATE_KEY as string,
  );
  return {
    sendNotification: (subscription, payload) =>
      webpush.sendNotification(subscription, payload),
  };
}
