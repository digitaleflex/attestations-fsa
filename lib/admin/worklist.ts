/**
 * Liste de travail du tableau de bord admin : éléments en attente, du plus
 * ancien au plus récent, avec leur ancienneté. Logique PURE (aucun accès base).
 */

/** Au-delà de ce délai, un élément en attente est signalé « en retard ». */
export const OVERDUE_AFTER_HOURS = 48;

export type WorkQueueKey =
  | "corrections"
  | "reclamations"
  | "contacts"
  | "internships"
  | "submissions";

export interface WorkItem {
  id: string;
  title: string;
  subtitle?: string;
  since: Date;
  href: string;
}

/** Âge en heures entières (jamais négatif : une horloge en avance donne 0). */
export function ageInHours(since: Date, now: Date = new Date()): number {
  return Math.max(0, Math.floor((now.getTime() - since.getTime()) / 3_600_000));
}

export function isOverdue(since: Date, now: Date = new Date()): boolean {
  return ageInHours(since, now) >= OVERDUE_AFTER_HOURS;
}

/** « il y a 5 h », « il y a 3 j » : lisible d'un coup d'œil. */
export function formatAge(since: Date, now: Date = new Date()): string {
  const hours = ageInHours(since, now);
  if (hours < 1) return "à l'instant";
  if (hours < 24) return `il y a ${hours} h`;
  return `il y a ${Math.floor(hours / 24)} j`;
}

/** Du plus ancien au plus récent : ce qui attend depuis le plus longtemps d'abord. */
export function sortOldestFirst<T extends { since: Date }>(items: readonly T[]): T[] {
  return [...items].sort((a, b) => a.since.getTime() - b.since.getTime());
}

export function countOverdue(items: readonly WorkItem[], now: Date = new Date()): number {
  return items.filter((item) => isOverdue(item.since, now)).length;
}
