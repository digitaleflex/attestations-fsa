/**
 * Visibilité uniforme des notes côté candidat (vague 2 — F11).
 *
 * `Exam.showResults` seul ne suffit pas : une session `PENDING_REVIEW` avec
 * `showResults: true` ne doit exposer aucune note (le QCM est déjà calculé à
 * la soumission). Toutes les routes candidat doivent utiliser cette garde.
 *
 * `observations` du correcteur reste, lui, toujours masqué (« null »).
 */
import { isCorrected } from "./scoring";

export function isGradesVisible(
  status: string | null | undefined,
  showResults: boolean | null | undefined,
  /** Date de publication propre à la copie (override du réglage global). */
  resultsPublishedAt?: Date | string | null,
): boolean {
  const publishedForSession =
    resultsPublishedAt != null && String(resultsPublishedAt).trim().length > 0;
  return (showResults === true || publishedForSession) && isCorrected(status);
}
