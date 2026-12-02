import { prisma } from "@/lib/prisma";
import { emailService } from "@/lib/email";

/** Au plus 6 rappels (3 semaines à raison de 2 par semaine). */
export const MAX_REMINDERS = 6;

/**
 * Écart minimal entre deux envois. Deux rappels par semaine (par ex. mardi et
 * vendredi) laissent 72 h puis 96 h : 70 h tolère la dérive de l'heure du cron
 * sans jamais rapprocher deux envois sous les 3 jours.
 */
export const MIN_GAP_HOURS = 70;

/** Taille maximale d'un lot : un échec ne bloque pas les suivants, et l'envoi reste borné. */
export const BATCH_LIMIT = 200;

export interface ReminderRunResult {
  dryRun: boolean;
  /** Premiers envois (code jamais envoyé : échec précédent ou hook manquant). */
  initial: number;
  reminders: number;
  failed: number;
  now: string;
}

const hoursAgo = (now: Date, h: number) => new Date(now.getTime() - h * 3_600_000);

/** Filtre commun : seuls les comptes qui peuvent légitimement recevoir ce courrier. */
const ELIGIBLE_BASE = {
  fsaCode: { not: null },
  emailVerified: { not: null },
  email: { not: null },
  status: "ACTIVE" as const,
  role: { not: "admin" },
  NOT: { banned: true },
  // Le candidat qui s'en est déjà servi n'est plus relancé.
  fsaCodeConfirmedAt: null,
  // Une attestation émise vaut preuve de parcours : le code FSA officiel prend le relais.
  attestations: { none: {} },
};

const SELECT = {
  id: true,
  name: true,
  email: true,
  fsaCode: true,
  fsaCodeRemindersSent: true,
} as const;

/**
 * Envoie les codes jamais envoyés, puis les rappels dus. Idempotent et
 * résistant aux exécutions qui se chevauchent : chaque envoi est précédé d'une
 * réservation conditionnelle (le compteur ne passe que si la ligne n'a pas
 * bougé) ; un envoi en échec est annulé pour être retenté au prochain passage.
 *
 * `dryRun` compte sans rien envoyer ni écrire.
 */
export async function runFsaCodeReminders(options: {
  now?: Date;
  dryRun?: boolean;
  limit?: number;
  userIds?: string[];
  /**
   * Envoi ciblé depuis l'admin : contourne uniquement les garde-fous
   * temporels (écart minimal de 70 h). Les garde-fous de fond restent :
   * compte vérifié/actif/non banni, code présent, non utilisé, sans
   * attestation, plafond de 6 rappels.
   */
  force?: boolean;
} = {}): Promise<ReminderRunResult> {
  const now = options.now ?? new Date();
  const dryRun = options.dryRun ?? false;
  const limit = Math.min(options.limit ?? BATCH_LIMIT, BATCH_LIMIT);
  const userFilter = options.userIds?.length ? { id: { in: options.userIds } } : {};
  const force = options.force ?? (options.userIds?.length ? true : false);
  const result: ReminderRunResult = { dryRun, initial: 0, reminders: 0, failed: 0, now: now.toISOString() };

  const initialRows = await prisma.user.findMany({
    where: { ...ELIGIBLE_BASE, ...userFilter, fsaCodeSentAt: null },
    select: SELECT,
    orderBy: { createdAt: "asc" },
    take: limit,
  });

  const gapCutoff = hoursAgo(now, MIN_GAP_HOURS);
  const reminderWhere = force
    ? {
        ...ELIGIBLE_BASE,
        ...userFilter,
        fsaCodeSentAt: { not: null },
        fsaCodeRemindersSent: { lt: MAX_REMINDERS },
      }
    : {
        ...ELIGIBLE_BASE,
        ...userFilter,
        fsaCodeSentAt: { not: null },
        fsaCodeRemindersSent: { lt: MAX_REMINDERS },
        // Dernier contact (rappel, sinon envoi initial) assez ancien.
        OR: [
          { fsaCodeLastReminderAt: { lte: gapCutoff } },
          { fsaCodeLastReminderAt: null, fsaCodeSentAt: { lte: gapCutoff } },
        ],
      };
  const reminderRows = await prisma.user.findMany({
    where: reminderWhere,
    select: SELECT,
    orderBy: { fsaCodeSentAt: "asc" },
    take: Math.max(0, limit - initialRows.length),
  });

  if (dryRun) {
    result.initial = initialRows.length;
    result.reminders = reminderRows.length;
    return result;
  }

  for (const row of initialRows) {
    if (!row.email || !row.fsaCode) continue;
    // Réservation : une seule exécution gagne l'envoi initial.
    const claimed = await prisma.user.updateMany({
      where: { id: row.id, fsaCodeSentAt: null },
      data: { fsaCodeSentAt: now },
    });
    if (claimed.count !== 1) continue;
    const sent = await emailService.sendFsaCode(row.email, row.name ?? "", row.fsaCode);
    if (sent.success) {
      result.initial++;
    } else {
      result.failed++;
      await prisma.user.updateMany({ where: { id: row.id, fsaCodeSentAt: now }, data: { fsaCodeSentAt: null } });
    }
  }

  for (const row of reminderRows) {
    if (!row.email || !row.fsaCode) continue;
    const previous = row.fsaCodeRemindersSent;
    const claimed = await prisma.user.updateMany({
      where: { id: row.id, fsaCodeRemindersSent: previous },
      data: { fsaCodeRemindersSent: previous + 1, fsaCodeLastReminderAt: now },
    });
    if (claimed.count !== 1) continue;
    const sent = await emailService.sendFsaCodeReminder(
      row.email,
      row.name ?? "",
      row.fsaCode,
      previous + 1,
      MAX_REMINDERS,
    );
    if (sent.success) {
      result.reminders++;
    } else {
      result.failed++;
      // Annule la réservation : le prochain passage retentera ce rappel.
      await prisma.user.updateMany({
        where: { id: row.id, fsaCodeRemindersSent: previous + 1 },
        data: { fsaCodeRemindersSent: previous },
      });
    }
  }

  return result;
}
