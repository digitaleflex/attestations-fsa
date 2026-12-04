/**
 * Pourcentage affichable sur la carte d'un examen terminé.
 *
 * `null` quand l'API a masqué les notes (`showResults=false` ou session en
 * délibération) : un score absent n'est PAS un zéro, et ne doit jamais être
 * transformé en « 0 % » par l'interface.
 */
export interface VisibleScoreSource {
  /** L'API masque une note absente avec `null` — ce n'est pas un zéro. */
  score?: number | null;
  maxScore?: number | null;
  finalScore?: number | null;
}

export function visibleScorePercent(exam: VisibleScoreSource): number | null {
  if (typeof exam.finalScore === "number" && Number.isFinite(exam.finalScore)) {
    return exam.finalScore;
  }
  if (
    typeof exam.score === "number" &&
    Number.isFinite(exam.score) &&
    typeof exam.maxScore === "number" &&
    Number.isFinite(exam.maxScore) &&
    exam.maxScore > 0
  ) {
    return (exam.score / exam.maxScore) * 100;
  }
  return null;
}
