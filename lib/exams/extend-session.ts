import { z } from "zod";

/**
 * Prolongation du temps d'un examen par un administrateur (#T-EXT).
 *
 * Invariants :
 *  - une session soumise, archivée ou dans un statut terminal n'est jamais
 *    prolongée (le sceau et la correction ne doivent pas être réouverts) ;
 *  - `expiresAt` reste l'unique source de vérité pour /submit et /start ;
 *  - la prolongation est bornée et toujours motivée, puis journalisée.
 */
export const MAX_EXTENSION_MINUTES = 120;
export const MIN_EXTENSION_REASON_LENGTH = 10;

export const EXTENDABLE_STATUSES = ["IN_PROGRESS", "EXPIRED"] as const;

export const ExtendSessionBodySchema = z.object({
  additionalMinutes: z.number().int().min(1).max(MAX_EXTENSION_MINUTES),
  reason: z.string().trim().min(MIN_EXTENSION_REASON_LENGTH).max(500),
});

export type ExtendSessionBody = z.infer<typeof ExtendSessionBodySchema>;

export interface ExtendableSession {
  status: string;
  submittedAt: Date | null;
  archivedAt?: Date | null;
  expiresAt?: Date | null;
}

export function canExtendSession(session: ExtendableSession): boolean {
  if (session.submittedAt) return false;
  if (session.archivedAt) return false;
  return (EXTENDABLE_STATUSES as readonly string[]).includes(session.status);
}

/**
 * Nouvelle échéance. Une session encore en cours est prolongée depuis son
 * échéance actuelle ; une session déjà expirée repart depuis `now`, sinon le
 * temps accordé pourrait être entièrement dans le passé.
 */
export function computeExtendedDeadline({
  expiresAt,
  now,
  additionalMinutes,
}: {
  expiresAt: Date | null;
  now: Date;
  additionalMinutes: number;
}): Date {
  const base = Math.max(expiresAt?.getTime() ?? now.getTime(), now.getTime());
  return new Date(base + additionalMinutes * 60_000);
}
