/** Formats de date uniques de l'administration (locale fixée : pas de dépendance au navigateur). */
const LOCALE = "fr-FR";

function toDate(value: string | number | Date | null | undefined): Date | null {
  if (value === null || value === undefined || value === "") return null;
  const d = value instanceof Date ? value : new Date(value);
  return Number.isNaN(d.getTime()) ? null : d;
}

export function formatDate(value: string | number | Date | null | undefined, fallback = "—"): string {
  const d = toDate(value);
  return d ? d.toLocaleDateString(LOCALE) : fallback;
}

export function formatDateTime(value: string | number | Date | null | undefined, fallback = "—"): string {
  const d = toDate(value);
  return d ? d.toLocaleString(LOCALE) : fallback;
}
