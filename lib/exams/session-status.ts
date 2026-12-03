/**
 * Matrice unique des transitions de statut d'une `ExamSession` (vague 2 — F14).
 *
 * Les routes du flux examen (`/start`, `/draft`, `/submit`, `/correct`) doivent
 * toutes lire ces gardes plutôt que maintenir leur propre énumération : les
 * statuts terminaux (`EXPIRED`, `ARCHIVED`) ne sont ni reprenables, ni
 * soumettables, ni éditables.
 *
 * Fonctions pures : aucun accès base, aucun effet de bord.
 */

/** Statuts d'une session encore ouverte au candidat (avant soumission). */
const OPEN_STATUSES = ["IN_PROGRESS", "PENDING"] as const;

/** Statuts d'une session soumise en attente ou déjà corrigée. */
const GRADEABLE_STATUSES = ["PENDING_REVIEW", "COMPLETED", "GRADED"] as const;

/** Statuts terminaux : aucune action candidat n'est plus possible. */
const TERMINAL_STATUSES = ["EXPIRED", "ARCHIVED"] as const;

function matches(
  status: string | null | undefined,
  allowed: readonly string[],
): boolean {
  return typeof status === "string" && allowed.includes(status);
}

/** La session peut-elle être démarrée ou reprise ? */
export function canStart(status: string | null | undefined): boolean {
  return matches(status, OPEN_STATUSES);
}

/** La session peut-elle être soumise ? */
export function canSubmit(status: string | null | undefined): boolean {
  return matches(status, OPEN_STATUSES);
}

/** La session peut-elle passer par la correction admin ? */
export function canGrade(status: string | null | undefined): boolean {
  return matches(status, GRADEABLE_STATUSES);
}

/** Un brouillon peut-il encore être lu/écrit ? */
export function canDraft(status: string | null | undefined): boolean {
  return matches(status, OPEN_STATUSES);
}

/** La session est-elle dans un état terminal (plus aucune action possible) ? */
export function isSessionTerminal(status: string | null | undefined): boolean {
  return matches(status, TERMINAL_STATUSES);
}
