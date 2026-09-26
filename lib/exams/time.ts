/**
 * #256 m9 — Interface locale de gestion du temps d'ouverture d'un examen
 * (« jour J »).
 *
 * Cette interface est volontairement SANS effets de bord : aucun accès base,
 * aucun cron, aucune écriture. Elle ne fait que décider, à partir du statut et
 * de `scheduledAt`, si un examen est :
 *   - ouvert (`OPEN`)      : l'échéance est atteinte, le contenu est lisible ;
 *   - en attente (`PENDING`): examen annoncé mais contenu encore futur ;
 *   - masqué (`HIDDEN`)    : statut non publiable (DRAFT / ARCHIVED).
 *
 * Elle est compatible avec `lib/exams/availability.ts` : `hasOpened` et
 * `isExamAvailable` partagent la même définition d'ouverture (statut
 * publiable ET `scheduledAt` atteint).
 *
 * Règle de non-divulgation : tant que `hasOpened()` est faux, AUCUN contenu
 * futur (description, barème, durée, questions) ne doit sortir des routes
 * publiques ou candidat, et les lectures candidate renvoient 423.
 */

export interface ExamScheduleLike {
  status?: string | null;
  scheduledAt?: Date | string | null;
}

/** Statuts pour lesquels un examen peut devenir visible pour un candidat. */
export const EXAM_PUBLISHABLE_STATUSES = ["SCHEDULED", "PUBLISHED"] as const;

/**
 * États d'ouverture d'un examen.
 * - `OPEN`   : jour J atteint → contenu lisible, démarrable, soumettable.
 * - `PENDING`: programmé pour plus tard → seule l'annonce (date) est publique.
 * - `HIDDEN` : jamais visible (DRAFT, ARCHIVED) ou sans date d'ouverture.
 */
export type ExamOpenState = "OPEN" | "PENDING" | "HIDDEN";

/**
 * `opensOn` — jour J d'ouverture d'un examen.
 *
 * L'ouverture est calée sur l'échéance programmée (`scheduledAt`) : la date
 * seule ne rend pas l'examen visible si le statut n'est pas publiable, et un
 * examen sans date n'est jamais ouvert.
 *
 * @returns l'instant d'ouverture, ou `null` si l'examen ne peut pas s'ouvrir
 *          (statut non publiable, date absente ou invalide).
 */
export function opensOn(exam: ExamScheduleLike | null | undefined): Date | null {
  if (!exam) return null;
  const status: string = exam.status ?? "";
  if (!(EXAM_PUBLISHABLE_STATUSES as readonly string[]).includes(status)) {
    return null;
  }
  if (exam.scheduledAt == null) return null;
  const date = new Date(exam.scheduledAt);
  if (Number.isNaN(date.getTime())) return null;
  return date;
}

/** État d'ouverture complet (voir `ExamOpenState`). */
export function examOpenState(
  exam: ExamScheduleLike | null | undefined,
  now: Date = new Date(),
): ExamOpenState {
  const open = opensOn(exam);
  if (open == null) return "HIDDEN";
  return open.getTime() <= now.getTime() ? "OPEN" : "PENDING";
}

/**
 * Le jour J est-il atteint ? Unique prédicat d'ouverture, à utiliser par
 * toutes les routes avant de livrer un contenu d'examen.
 */
export function hasOpened(
  exam: ExamScheduleLike | null | undefined,
  now: Date = new Date(),
): boolean {
  return examOpenState(exam, now) === "OPEN";
}

/** Verrouillé = contenu non livrable (statut non publiable ou jour J non atteint). */
export function isLocked(
  exam: ExamScheduleLike | null | undefined,
  now: Date = new Date(),
): boolean {
  return !hasOpened(exam, now);
}

/** Raison lisible du verrouillage (jamais de donnée d'examen sensible). */
export function lockReason(
  exam: ExamScheduleLike | null | undefined,
  now: Date = new Date(),
): "NOT_PUBLISHABLE" | "NOT_SCHEDULED" | "FUTURE" {
  const status: string = exam?.status ?? "";
  if (!(EXAM_PUBLISHABLE_STATUSES as readonly string[]).includes(status)) {
    return "NOT_PUBLISHABLE";
  }
  if (opensOn(exam) == null) return "NOT_SCHEDULED";
  return "FUTURE";
}

/**
 * Charge utile minimale d'un examen verrouillé : l'annonce (identité + date
 * d'ouverture) seule. Aucun contenu d'examen.
 */
export function lockedPayload(
  exam: ExamScheduleLike | null | undefined,
  now: Date = new Date(),
): {
  code: "EXAM_LOCKED";
  error: string;
  message: string;
  opensAt: string | null;
  locked: true;
} {
  return {
    code: "EXAM_LOCKED",
    error: "Examen verrouillé",
    message: "Cet examen sera disponible à sa prochaine programmation.",
    opensAt: (opensOn(exam) ?? null)?.toISOString() ?? null,
    locked: true,
  };
}
