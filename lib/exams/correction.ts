/**
 * Corrigé détaillé envoyé au candidat APRÈS publication explicite des notes.
 *
 * Ne contient jamais `observations` (note privée du correcteur) ni les champs
 * de configuration de l'examen : uniquement l'énoncé, la réponse attendue, les
 * consignes de notation et le feedback pédagogique des options.
 */
export interface CorrectionOption {
  text: string;
  isCorrect: boolean;
  feedback: string | null;
}

export interface CorrectionEntry {
  part: string;
  order: number;
  question: string;
  points: number;
  /** Réponse du candidat, en texte (QCM : libellés des options choisies). */
  answer: string[];
  /** Réponse attendue (corrigé type ou libellés des options correctes). */
  expected: string | null;
  /** Consignes de notation du corrigé type. */
  gradingNotes: string | null;
  options: CorrectionOption[];
}

interface CorrectionQuestion {
  id: string;
  text: string;
  points: number;
  order: number;
  modelAnswer?: string | null;
  gradingNotes?: string | null;
  options?: Array<{ id: string; text: string; isCorrect: boolean; feedback?: string | null }>;
}

interface CorrectionPart {
  title: string;
  type: string;
  questions: CorrectionQuestion[];
}

export function buildCorrection(
  parts: CorrectionPart[],
  answers: Record<string, unknown> | null,
  gradesVisible: boolean,
): CorrectionEntry[] {
  if (!gradesVisible) return [];

  const answerMap = answers ?? {};
  const entries: CorrectionEntry[] = [];

  for (const part of parts) {
    // Les copies historiques stockent parfois une réponse unique pour toute
    // la partie (« part2 » / « part3 ») au lieu d'une clé par question.
    const legacyKey = part.type === "OPEN" ? "part2" : part.type === "CASE_STUDY" ? "part3" : null;
    const legacyAnswer = legacyKey ? answerMap[legacyKey] : undefined;

    for (const question of [...part.questions].sort((a, b) => a.order - b.order)) {
      const raw =
        answerMap[question.id] !== undefined ? answerMap[question.id] : legacyAnswer;
      const optionById = new Map((question.options ?? []).map((o) => [o.id, o]));
      const answer = Array.isArray(raw)
        ? raw.map((id) => optionById.get(String(id))?.text ?? String(id))
        : raw === undefined || raw === null
          ? []
          : [String(raw)];

      const correctOptions = (question.options ?? [])
        .filter((o) => o.isCorrect)
        .map((o) => o.text);
      const expected =
        question.modelAnswer?.trim() ||
        (correctOptions.length > 0 ? correctOptions.join(", ") : null);

      entries.push({
        part: part.title,
        order: question.order,
        question: question.text,
        points: question.points,
        answer,
        expected,
        gradingNotes: question.gradingNotes ?? null,
        options: (question.options ?? []).map((o) => ({
          text: o.text,
          isCorrect: o.isCorrect,
          feedback: o.feedback ?? null,
        })),
      });
    }
  }

  return entries;
}
