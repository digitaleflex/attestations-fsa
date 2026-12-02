import { NextResponse } from 'next/server';
import { z } from 'zod';
import { prisma } from '@/lib/prisma';
import { getAdminUser } from '@/lib/auth';
import { emailService } from '@/lib/email';
import { createNotification } from '@/lib/notifications';
import { createAuditLog } from '@/lib/audit';
import { applyRateLimit } from '@/lib/rate-limit';
import { sanitizeInput } from '@/lib/sanitization';
import { getStorage } from '@/lib/storage';
import { requireOwnedObject } from '@/lib/storage/registry';
import { MAX_FILE_SIZE } from '@/lib/storage/validation';

const BulkSchema = z.object({
  title: z.string().trim().min(3).max(120),
  message: z.string().trim().min(3).max(5000),
  formationId: z.string().optional(),
  /** Ciblage individuel : 50 destinataires au plus par envoi. */
  userIds: z.array(z.string().min(1)).max(50).optional(),
  sendEmail: z.boolean().optional(),
  /** Pièce jointe (document officiel PDF) : clé d'objet `temporary` téléversée par l'admin. */
  attachmentKey: z.string().min(1).max(300).optional(),
  attachmentName: z.string().trim().min(1).max(120).optional(),
});

/** Historique des envois (journal d'audit). */
export async function GET(request: Request) {
  const adminUser = await getAdminUser(request);
  if (!adminUser) {
    return NextResponse.json({ error: 'Non autorisé' }, { status: 401 });
  }
  const logs = await prisma.auditLog.findMany({
    where: { action: 'BULK_ACTION' },
    orderBy: { timestamp: 'desc' },
    take: 20,
    include: { user: { select: { name: true, email: true } } },
  });
  const sends = logs
    .filter((l) => (l.newValue as { type?: unknown } | null)?.type === 'ADMIN_BULK_NOTIFICATION')
    .map((l) => {
      const details = (l.newValue ?? {}) as Record<string, unknown>;
      return {
        id: l.id,
        timestamp: l.timestamp,
        actor: l.user ? (l.user.name || l.user.email) : null,
        title: details.title ?? null,
        count: details.count ?? 0,
        emailed: details.emailed ?? 0,
        failed: details.failed ?? 0,
        attachmentName: details.attachmentName ?? null,
        targeted: details.targeted ?? false,
      };
    });
  return NextResponse.json({ sends });
}

export async function POST(request: Request) {
  const adminUser = await getAdminUser(request);
  if (!adminUser) {
    return NextResponse.json({ error: 'Non autorisé' }, { status: 401 });
  }

  // 🛡️ Rate limiting - Protection contre spam notifications
  const rateLimit = await applyRateLimit(request, 'adminNotifications');
  if (!rateLimit.allowed && rateLimit.response) {
    return rateLimit.response;
  }

  const parsed = BulkSchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) {
    return NextResponse.json({ error: "Requête invalide", details: parsed.error.flatten() }, { status: 400 });
  }
  // Assainit avant stockage (XSS stocké) et envoi e-mail.
  const rawTitle = parsed.data.title;
  const rawMessage = parsed.data.message;
  const { formationId, userIds, sendEmail, attachmentKey, attachmentName } = parsed.data;
  const title = sanitizeInput(rawTitle);
  const message = sanitizeInput(rawMessage);

  try {
    interface TargetUser {
      id: string;
      email: string | null;
      name: string | null;
    }

    // Trouver les utilisateurs cibles : précis (userIds) ou formation / tous.
    const targeted = !!userIds?.length;
    const users = (await prisma.user.findMany({
      where: targeted
        ? { id: { in: userIds } }
        : { ...(formationId && formationId !== 'all' ? { formationId } : {}) },
      select: { id: true, email: true, name: true },
    })) as TargetUser[];

    if (users.length === 0) {
      return NextResponse.json({ error: "Aucun candidat trouvé pour cette sélection" }, { status: 404 });
    }

    // Plafond anti-blast-radius sur les envois larges (non ciblés) : au-delà,
    // l'admin affine la sélection (formation ou liste de 50 max).
    const MAX_BULK_RECIPIENTS = 2000;
    if (!targeted && users.length > MAX_BULK_RECIPIENTS) {
      return NextResponse.json(
        {
          error: "Sélection trop large",
          code: "BULK_TOO_LARGE",
          message: `Sélectionnez une formation ou une liste ciblée : l'envoi groupé est limité à ${MAX_BULK_RECIPIENTS} destinataires (${users.length} trouvés).`,
        },
        { status: 400 },
      );
    }

    // Pièce jointe : objet `temporary` appartenant à l'admin, PDF ≤ 5 Mo.
    let attachment: { filename: string; content: Buffer } | null = null;
    if (attachmentKey) {
      const owned = await requireOwnedObject(attachmentKey, { userId: null, isAdmin: true }).catch(() => null);
      if (!owned || owned.purpose !== 'temporary') {
        return NextResponse.json({ error: "Document introuvable ou non autorisé" }, { status: 400 });
      }
      const content = await getStorage().get(owned.key);
      if (content.length > MAX_FILE_SIZE) {
        return NextResponse.json({ error: "Document trop volumineux (max 5 Mo)" }, { status: 400 });
      }
      const filename = attachmentName || attachmentKey.split('/').pop() || 'document.pdf';
      if (!/\.pdf$/i.test(filename)) {
        return NextResponse.json({ error: "Seuls les documents PDF sont acceptés" }, { status: 400 });
      }
      attachment = { filename, content };
    }

    const fullMessage = attachment
      ? `${message}\n\n📎 Document joint : ${attachment.filename}`
      : message;

    // Notifications en base
    await Promise.all(
      users.map((user: TargetUser) =>
        createNotification({
          userId: user.id,
          type: 'GENERAL',
          title,
          message: fullMessage,
          link: '/dashboard',
        }),
      ),
    );

    // Emails (optionnel), avec pièce jointe éventuelle. Un échec n'abat pas
    // les autres destinataires ; les échecs sont comptés et audités.
    let emailed = 0;
    let failed = 0;
    if (sendEmail) {
      const results = await Promise.all(
        users.map(async (user: TargetUser) => {
          if (!user.email) return { success: false };
          return emailService.sendGeneralNotification(
            user.email,
            user.name || "Candidat",
            title,
            message,
            attachment ? { attachments: [attachment as { filename: string; content: Buffer }] } : undefined,
          );
        }),
      );
      for (const r of results) {
        if (r.success) emailed++;
        else failed++;
      }
    }

    await createAuditLog({
      userId: adminUser.id,
      action: 'BULK_ACTION',
      resource: 'User',
      resourceId: adminUser.id,
      newValue: {
        type: 'ADMIN_BULK_NOTIFICATION',
        title,
        count: users.length,
        emailed,
        failed,
        targeted,
        formationId: targeted ? null : (formationId ?? 'all'),
        attachmentName: attachment?.filename ?? null,
      },
      ipAddress: request.headers.get("x-forwarded-for")?.split(",")[0]?.trim() || null,
    });

    return NextResponse.json({
      success: true,
      count: users.length,
      emailed,
      failed,
      attachmentName: attachment?.filename ?? null,
      message: `Notification envoyée à ${users.length} candidat(s)${sendEmail ? ` (${emailed} e-mail(s)${failed ? `, ${failed} échec(s)` : ""})` : ""}.`,
    });
  } catch (error: unknown) {
    console.error("Bulk Notification Error:", error);
    return NextResponse.json({ error: "Erreur lors de l'envoi groupé" }, { status: 500 });
  }
}
