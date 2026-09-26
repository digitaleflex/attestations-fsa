import { prisma } from "@/lib/prisma";
import { hasOpened } from "@/lib/exams/time";

/**
 * Sémantique unique de visibilité des examens.
 * DRAFT / ARCHIVED ne sont jamais exposés publiquement.
 */
export const VISIBLE_EXAM_STATUSES = ["SCHEDULED", "PUBLISHED"] as const;

/**
 * Un examen est ACCESSIBLE (démarrable) uniquement si :
 * - son statut est PUBLISHED ou SCHEDULED, ET
 * - `scheduledAt` est défini et déjà atteint.
 * Un examen PUBLISHED sans date, ou avec une date future, reste verrouillé.
 * DRAFT / ARCHIVED ne sont jamais accessibles.
 *
 * #256 m9 — délégué à `lib/exams/time.ts` (`hasOpened`) : une seule définition
 * du jour J pour la disponibilité, la visibilité du contenu et les 423.
 */
export function isExamAvailable(
  exam: { status: string; scheduledAt: Date | null },
  now: Date = new Date(),
): boolean {
  return hasOpened(exam, now);
}

/**
 * Ouvre automatiquement les examens SCHEDULED dont l'heure est atteinte.
 * Basculage paresseux (lazy) déclenché lors des lectures / démarrages.
 * Aucun cron requis.
 */
export async function autoOpenDueExams(now: Date = new Date()) {
  return prisma.exam.updateMany({
    where: {
      status: "SCHEDULED",
      scheduledAt: { lte: now },
    },
    data: { status: "PUBLISHED" },
  });
}
