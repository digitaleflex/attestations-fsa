import { getAppTimeZone } from "@/lib/exams/time";

/**
 Sélection et formatage des données affichées dans le bandeau d'accueil.

 Ces fonctions sont pures (aucun accès base, aucun fetch) afin d'être
 testables isolément. Elles ne dupliquent aucun accès aux données publiques :
 les données viennent exclusivement de `lib/data-public.ts`.

 Règle #256 : pour une session non ouverte, SEULS les champs d'annonce
 (`opensOn`, `scheduledAt`, `status`, `name`/`title`) sont lus ici.
 `description`, `duration`, barème et questions ne sont jamais consultés —
 y compris lorsqu'ils sont présents sur une session déjà ouverte.
 */

export const HOME_HIGHLIGHT_LIMIT = 3;

export interface HomeFormationSource {
  id: string;
  name: string;
  category: string;
  description?: string | null;
}

export interface HomeExamSource {
  id: string;
  name?: string | null;
  title?: string | null;
  status: string;
  /** ISO (jour d'ouverture à minuit dans `APP_TIMEZONE`). */
  opensOn?: Date | string | null;
  scheduledAt?: Date | string | null;
}

export interface HomeFormationHighlight {
  id: string;
  name: string;
  category: string;
  description: string | null;
}

export interface HomeExamHighlight {
  id: string;
  label: string;
  statusLabel: string | null;
  openingLabel: string | null;
  startLabel: string | null;
}

const STATUS_LABELS: Record<string, string> = {
  PUBLISHED: "Publiée",
  SCHEDULED: "Programmée",
};

function safeLimit(limit: number): number {
  if (!Number.isFinite(limit)) return HOME_HIGHLIGHT_LIMIT;
  return Math.max(0, Math.floor(limit));
}

function toDate(value: Date | string | null | undefined): Date | null {
  if (value == null) return null;
  const date = value instanceof Date ? value : new Date(value);
  return Number.isNaN(date.getTime()) ? null : date;
}

function formatDay(date: Date, timeZone: string): string {
  return new Intl.DateTimeFormat("fr-FR", {
    timeZone,
    day: "numeric",
    month: "long",
    year: "numeric",
  }).format(date);
}

function formatDateTime(date: Date, timeZone: string): string {
  const day = formatDay(date, timeZone);
  const time = new Intl.DateTimeFormat("fr-FR", {
    timeZone,
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
  }).format(date);
  return `${day} à ${time}`;
}

/**
 * Les formations arrivent déjà triées par nom depuis `getPublicFormations()` :
 * on se contente d'en garder un nombre limité, sans inventer de classement.
 */
export function selectHomeFormations(
  formations: readonly HomeFormationSource[],
  limit: number = HOME_HIGHLIGHT_LIMIT,
): HomeFormationHighlight[] {
  return formations.slice(0, safeLimit(limit)).map((formation) => ({
    id: formation.id,
    name: formation.name,
    category: formation.category,
    description:
      typeof formation.description === "string" && formation.description.trim()
        ? formation.description.trim()
        : null,
  }));
}

/** Libellé d'annonce d'une session : jamais de contenu d'épreuve. */
export function toHomeExamHighlights(
  exams: readonly HomeExamSource[],
  limit: number = HOME_HIGHLIGHT_LIMIT,
  timeZone: string = getAppTimeZone(),
): HomeExamHighlight[] {
  return exams.slice(0, safeLimit(limit)).map((exam) => {
    const opening = toDate(exam.opensOn);
    const scheduled = toDate(exam.scheduledAt);
    const name = exam.name?.trim();
    const title = exam.title?.trim();
    const status = exam.status?.trim();

    return {
      id: exam.id,
      label: name || title || "Session d’examen",
      statusLabel: status ? (STATUS_LABELS[status] ?? status) : null,
      openingLabel: opening ? `Ouverture le ${formatDay(opening, timeZone)}` : null,
      startLabel: scheduled
        ? `Début prévu le ${formatDateTime(scheduled, timeZone)}`
        : null,
    };
  });
}
