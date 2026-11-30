import { NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { getAdminUser } from '@/lib/auth';
import { z } from 'zod';

const ALLOWED_CONTACT_STATUSES = new Set(["READ", "UNREAD", "NOUVEAU"]);
const ALLOWED_CONTACT_CATEGORIES = new Set(["CONTACT", "RDV", "SUPPORT", "FORMATION_INSCRIPTION", "SIGNALEMENT"]);

export async function GET(request: Request) {
  const adminUser = await getAdminUser(request);
  if (!adminUser) {
    return NextResponse.json({ error: 'Non autorisé' }, { status: 401 });
  }

  try {
    const { searchParams } = new URL(request.url);
    const status = searchParams.get('status');
    const category = searchParams.get('category');
    const formationId = searchParams.get('formationId');
    const limitRaw = parseInt(searchParams.get('limit') || '50', 10);
    const offsetRaw = parseInt(searchParams.get('offset') || '0', 10);
    const limit = Number.isFinite(limitRaw) ? Math.min(Math.max(limitRaw, 1), 100) : 50;
    const offset = Number.isFinite(offsetRaw) ? Math.max(offsetRaw, 0) : 0;

    const where: any = {};
    if (status && ALLOWED_CONTACT_STATUSES.has(status)) where.status = status;
    if (category && ALLOWED_CONTACT_CATEGORIES.has(category)) where.category = category;
    if (formationId) where.formationId = formationId;

    const [contacts, total] = await Promise.all([
      prisma.contact.findMany({
        where,
        orderBy: { createdAt: 'desc' },
        take: limit,
        skip: offset,
        include: {
          formation: { select: { id: true, name: true } },
        },
      }),
      prisma.contact.count({ where }),
    ]);

    const inscriptionEmails = Array.from(new Set(
      contacts
        .filter((c) => c.category === "FORMATION_INSCRIPTION" && c.email)
        .map((c) => c.email!.toLowerCase())
    ));

    const usersByEmail = new Map<string, {
      id: string;
      emailVerified: Date | null;
      fsaCode: string | null;
      fsaCodeSentAt: Date | null;
      fsaCodeConfirmedAt: Date | null;
    }>();

    if (inscriptionEmails.length > 0) {
      const users = await prisma.user.findMany({
        where: { email: { in: inscriptionEmails } },
        select: {
          id: true,
          email: true,
          emailVerified: true,
          fsaCode: true,
          fsaCodeSentAt: true,
          fsaCodeConfirmedAt: true,
        },
      });
      for (const u of users) {
        if (u.email) usersByEmail.set(u.email.toLowerCase(), u);
      }
    }

    const enriched = contacts.map((c) => {
      const account = c.category === "FORMATION_INSCRIPTION" && c.email
        ? usersByEmail.get(c.email.toLowerCase()) ?? null
        : null;
      return {
        ...c,
        accountStatus: account ? {
          hasAccount: true,
          emailVerified: !!account.emailVerified,
          fsaCodeGenerated: !!account.fsaCode,
          fsaCodeSent: !!account.fsaCodeSentAt,
          fsaCodeConfirmed: !!account.fsaCodeConfirmedAt,
        } : c.category === "FORMATION_INSCRIPTION" ? {
          hasAccount: false,
          emailVerified: false,
          fsaCodeGenerated: false,
          fsaCodeSent: false,
          fsaCodeConfirmed: false,
        } : null,
      };
    });

    return NextResponse.json({ contacts: enriched, total });

  } catch (error) {
    console.error('[GET /api/admin/contacts] Error:', error);
    return NextResponse.json({ error: 'Erreur récupération contacts' }, { status: 500 });
  }
}

export async function PATCH(request: Request) {
  const adminUser = await getAdminUser(request);
  if (!adminUser) {
    return NextResponse.json({ error: 'Non autorisé' }, { status: 401 });
  }

  try {
    const body = await request.json();
    const { id, status } = body;

    if (!id || !status) {
      return NextResponse.json({ error: 'Paramètres manquants' }, { status: 400 });
    }
    if (!ALLOWED_CONTACT_STATUSES.has(status)) {
      return NextResponse.json({ error: 'Statut invalide' }, { status: 400 });
    }

    const updated = await prisma.contact.update({
      where: { id },
      data: { status },
    });

    return NextResponse.json(updated);

  } catch (error) {
    console.error('[PATCH /api/admin/contacts] Error:', error);
    return NextResponse.json({ error: 'Erreur mise à jour contact' }, { status: 500 });
  }
}

export async function DELETE(request: Request) {
  const adminUser = await getAdminUser(request);
  if (!adminUser) {
    return NextResponse.json({ error: 'Non autorisé' }, { status: 401 });
  }

  try {
    const { searchParams } = new URL(request.url);
    const id = searchParams.get('id');

    if (!id) {
        return NextResponse.json({ error: 'ID requis' }, { status: 400 });
    }

    await prisma.contact.delete({ where: { id } });
    return NextResponse.json({ success: true });

  } catch (error) {
     console.error('[DELETE /api/admin/contacts] Error:', error);
     return NextResponse.json({ error: 'Erreur suppression contact' }, { status: 500 });
  }
}
