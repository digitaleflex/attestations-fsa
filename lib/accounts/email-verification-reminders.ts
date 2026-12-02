import { prisma } from "@/lib/prisma";
import { emailService } from "@/lib/email";
import { issueEmailVerificationLink } from "@/lib/accounts/email-verification-link";

/** 4 rappels au plus (deux semaines à raison de deux par semaine). */
export const MAX_VERIFY_REMINDERS = 4;
/** Écart minimal entre deux rappels : deux par semaine (72 h / 96 h), 70 h de tolérance. */
export const MIN_VERIFY_GAP_HOURS = 70;
/** Délai de grâce après l'inscription : le code de confirmation initial vient d'être envoyé. */
export const VERIFY_GRACE_HOURS = 24;
export const VERIFY_BATCH_LIMIT = 200;

export interface VerificationReminderResult {
  dryRun: boolean;
  sent: number;
  failed: number;
}

const hoursAgo = (now: Date, h: number) => new Date(now.getTime() - h * 3_600_000);

/**
 * Relance les comptes dont l'adresse e-mail n'a JAMAIS été confirmée : un lien
 * de confirmation neuf (24 h) est envoyé. Une fois confirmée, la personne reçoit
 * son code FSA personnel (cf. onEmailVerified).
 *
 * Périmètre : compte actif, non administrateur, non banni, créé depuis plus de
 * 24 h, moins de 4 rappels, 70 h au moins depuis le dernier. Même mécanique que
 * les rappels de code : réservation conditionnelle puis envoi, annulée si
 * l'envoi échoue.
 */
export async function runEmailVerificationReminders(options: {
  now?: Date;
  dryRun?: boolean;
  limit?: number;
  userIds?: string[];
  /**
   * Envoi ciblé depuis l'admin : contourne uniquement les garde-fous
   * temporels (grâce de 24 h + écart minimal de 70 h). Les garde-fous de
   * fond restent : compte actif/non admin/non banni, e-mail jamais
   * confirmé, plafond de 4 rappels.
   */
  force?: boolean;
} = {}): Promise<VerificationReminderResult> {
  const now = options.now ?? new Date();
  const dryRun = options.dryRun ?? false;
  const limit = Math.min(options.limit ?? VERIFY_BATCH_LIMIT, VERIFY_BATCH_LIMIT);
  const gapCutoff = hoursAgo(now, MIN_VERIFY_GAP_HOURS);
  const userFilter = options.userIds?.length ? { id: { in: options.userIds } } : {};
  const force = options.force ?? (options.userIds?.length ? true : false);

  const where = force
    ? {
        ...userFilter,
        emailVerified: null,
        email: { not: null },
        status: "ACTIVE" as const,
        role: { not: "admin" },
        NOT: { banned: true },
        emailVerifyRemindersSent: { lt: MAX_VERIFY_REMINDERS },
      }
    : {
        ...userFilter,
        emailVerified: null,
        email: { not: null },
        status: "ACTIVE" as const,
        role: { not: "admin" },
        NOT: { banned: true },
        createdAt: { lte: hoursAgo(now, VERIFY_GRACE_HOURS) },
        emailVerifyRemindersSent: { lt: MAX_VERIFY_REMINDERS },
        OR: [{ emailVerifyLastReminderAt: null }, { emailVerifyLastReminderAt: { lte: gapCutoff } }],
      };
  const rows = await prisma.user.findMany({
    where,
    select: { id: true, name: true, email: true, emailVerifyRemindersSent: true },
    orderBy: { createdAt: "asc" },
    take: limit,
  });

  const result: VerificationReminderResult = { dryRun, sent: 0, failed: 0 };
  if (dryRun) {
    result.sent = rows.length;
    return result;
  }

  for (const row of rows) {
    if (!row.email) continue;
    const previous = row.emailVerifyRemindersSent;
    const claimed = await prisma.user.updateMany({
      where: { id: row.id, emailVerified: null, emailVerifyRemindersSent: previous },
      data: { emailVerifyRemindersSent: previous + 1, emailVerifyLastReminderAt: now },
    });
    if (claimed.count !== 1) continue;
    try {
      const link = await issueEmailVerificationLink(row.id, now);
      const sent = await emailService.sendVerificationReminder(row.email, row.name ?? "", link, previous + 1, MAX_VERIFY_REMINDERS);
      if (!sent.success) throw new Error("envoi refusé");
      result.sent++;
    } catch (error) {
      console.error("[VERIFY REMINDER] échec pour un compte:", error);
      result.failed++;
      await prisma.user.updateMany({
        where: { id: row.id, emailVerifyRemindersSent: previous + 1 },
        data: { emailVerifyRemindersSent: previous, emailVerifyLastReminderAt: null },
      });
    }
  }
  return result;
}
