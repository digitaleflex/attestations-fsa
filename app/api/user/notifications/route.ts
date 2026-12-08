import { NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { getCurrentUser, getAdminUser } from '@/lib/auth';
import { CANDIDATE_PAGE_SIZE } from '@/lib/exams/dashboard-queries';
import { privateNoStoreHeaders } from '@/lib/http-cache';

/**
 * Défense en profondeur : le code FSA d'une attestation verrouillée ne doit
 * jamais être divulgué via une notification, même historique. La source des
 * notifications est corrigée séparément ; ce filtre protège aussi les anciennes
 * lignes déjà en base (délibération en cours, identité non vérifiée).
 */
function withoutDocumentCode(metadata: unknown): unknown {
  if (!metadata || typeof metadata !== "object" || Array.isArray(metadata)) return metadata;
  const copy = { ...(metadata as Record<string, unknown>) };
  for (const key of ["code", "attestationCode", "fsaCode"]) delete copy[key];
  return copy;
}

// GET /api/user/notifications - Récupérer les notifications de l'utilisateur
export async function GET(request: Request) {
  try {
    const userSession = await getCurrentUser(request);
    if (!userSession) {
      return NextResponse.json({ error: 'Non autorisé' }, { status: 401 });
    }

    const userId = userSession.id;

    const url = new URL(request.url);
    // Limite bornée côté serveur (#489) : 25 par défaut, 100 au maximum
    // (NaN, 0 et valeurs absurdes retombent sur le défaut).
    const rawLimit = Number.parseInt(url.searchParams.get('limit') ?? '', 10);
    const limit = Math.min(
      Math.max(Number.isFinite(rawLimit) && rawLimit > 0 ? rawLimit : CANDIDATE_PAGE_SIZE, 1),
      100,
    );
    const onlyUnread = url.searchParams.get('unread') === 'true';

    // Lecture et compteur indépendants : exécutés en parallèle (#489).
    const [notifications, unreadCount] = await Promise.all([
      prisma.notification.findMany({
        where: {
          userId,
          ...(onlyUnread ? { isRead: false } : {}),
        },
        orderBy: { createdAt: 'desc' },
        take: limit,
      }),
      prisma.notification.count({
        where: { userId, isRead: false },
      }),
    ]);

    return NextResponse.json(
      {
        notifications: notifications.map((notification) => ({
          ...notification,
          metadata: withoutDocumentCode(notification.metadata),
        })),
        unreadCount,
      },
      { headers: privateNoStoreHeaders() },
    );
  } catch (error: unknown) {
    console.error('Erreur notifications:', error);
    return NextResponse.json({ error: 'Erreur serveur' }, { status: 500, headers: privateNoStoreHeaders() });
  }
}

// PATCH /api/user/notifications - Marquer comme lu(es)
export async function PATCH(request: Request) {
  try {
    const userSession = await getCurrentUser(request);
    if (!userSession) {
      return NextResponse.json({ error: 'Non autorisé' }, { status: 401, headers: privateNoStoreHeaders() });
    }

    const userId = userSession.id;

    const body = await request.json();
    const { notificationId, markAllRead } = body;

    if (markAllRead) {
      await prisma.notification.updateMany({
        where: { userId, isRead: false },
        data: { isRead: true },
      });
      return NextResponse.json({ message: 'Toutes les notifications marquées comme lues' }, { headers: privateNoStoreHeaders() });
    }

    if (notificationId) {
      await prisma.notification.update({
        where: { id: notificationId, userId },
        data: { isRead: true },
      });
      return NextResponse.json({ message: 'Notification marquée comme lue' }, { headers: privateNoStoreHeaders() });
    }

    return NextResponse.json({ error: 'Paramètres invalides' }, { status: 400, headers: privateNoStoreHeaders() });
  } catch (error: unknown) {
    console.error('Erreur update notification:', error);
    return NextResponse.json({ error: 'Erreur serveur' }, { status: 500, headers: privateNoStoreHeaders() });
  }
}

// POST /api/user/notifications - Créer une notification (usage interne/admin)
export async function POST(request: Request) {
  try {
    // 🔒 SECURITÉ: Seul un administrateur peut créer des notifications pour d'autres
    const adminUser = await getAdminUser(request);
    if (!adminUser) {
      return NextResponse.json({ error: 'Non autorisé' }, { status: 401, headers: privateNoStoreHeaders() });
    }

    const body = await request.json();
    const { userId, type, title, message, link, metadata } = body;

    if (!userId || !type || !title || !message) {
      return NextResponse.json({ error: 'Champs requis manquants' }, { status: 400, headers: privateNoStoreHeaders() });
    }

    const notification = await prisma.notification.create({
      data: {
        userId,
        type,
        title,
        message,
        link: link || null,
        metadata: metadata || null,
      },
    });

    return NextResponse.json(notification, { headers: privateNoStoreHeaders() });
  } catch (error: unknown) {
    console.error('Erreur création notification:', error);
    return NextResponse.json({ error: 'Erreur serveur' }, { status: 500, headers: privateNoStoreHeaders() });
  }
}
