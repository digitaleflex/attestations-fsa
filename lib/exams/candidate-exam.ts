/**
 * Contrat de lecture « candidat » d'un examen (issue #478).
 *
 * Deux garanties pures, sans Prisma ni React, partagées par la route
 * `GET /api/exams/[id]` et par l'écran de composition :
 *
 * 1. une partie `OPEN` est TOUJOURS une suite de questions rédactionnelles :
 *    ses questions sont rendues dans l'ordre configuré, avec leur identifiant
 *    stable, et ne portent jamais d'option QCM ;
 * 2. aucun champ de correction (`modelAnswer`, `gradingNotes`, `isCorrect`,
 *    `feedback`) ne sort vers le candidat — même si un mock ou une lecture
 *    historique en fournit un.
 *
 * Aucun type persisté n'est modifié : ce module ne fait que projeter les
 * données lues vers la forme minimale dont le candidat a besoin.
 */

export interface CandidateQuestionOption {
  id: string;
  text: string;
}

export interface CandidateQuestion {
  id: string;
  text: string;
  type?: string | null;
  points?: number | null;
  order?: number | null;
  /** `false` explicite = facultatif ; toute autre valeur = obligatoire. */
  isRequired?: boolean | null;
  options?: CandidateQuestionOption[];
}

export interface CandidateExamPart {
  id: string;
  title: string;
  type: string;
  order?: number | null;
  points?: number | null;
  scenario?: string | null;
  questions?: CandidateQuestion[] | null;
}

/** Vue maximale autorisée dans le DOM candidat pour une question ouverte. */
export interface OpenQuestionView {
  /** Identifiant stable : clé de réponse, `id` DOM et cible du retour résumé. */
  id: string;
  text: string;
  /** Numéro d'affichage (base 1), dans l'ordre configuré. */
  number: number;
  order: number;
  isRequired: boolean;
}

const QCM_TYPES = new Set(["SINGLE_CHOICE", "MULTIPLE_CHOICE"]);

export function isQcmType(type?: string | null): boolean {
  return typeof type === "string" && QCM_TYPES.has(type.toUpperCase());
}

export function isOpenPartType(type?: string | null): boolean {
  return typeof type === "string" && type.toUpperCase() === "OPEN";
}

function effectiveOrder(item: { order?: number | null }, fallback: number): number {
  return typeof item.order === "number" && Number.isFinite(item.order)
    ? item.order
    : fallback;
}

/**
 * Tri par `order` configuré, stable même si l'ordre d'arrivée est déjà correct
 * (ou, dans un mock, inversé). L'index d'origine départage les ordres égaux :
 * l'identifiant de question reste associé à la même position après rechargement.
 */
export function orderedByOrder<T extends { order?: number | null }>(
  items: readonly T[],
): T[] {
  return items
    .map((item, index) => ({ item, index }))
    .sort((left, right) => {
      const byOrder =
        effectiveOrder(left.item, left.index) - effectiveOrder(right.item, right.index);
      return byOrder !== 0 ? byOrder : left.index - right.index;
    })
    .map(({ item }) => item);
}

/**
 * Projection d'une question vers le candidat. Les champs de correction sont
 * volontairement absents du type de retour ; les options ne subsistent que
 * pour une question QCM (id + texte, jamais `isCorrect`/`feedback`).
 */
export function candidateQuestion(question: CandidateQuestion): CandidateQuestion {
  const projected: CandidateQuestion = {
    id: question.id,
    text: question.text,
    type: question.type ?? null,
    points: question.points ?? 0,
    order: effectiveOrder(question, 0),
    isRequired: question.isRequired !== false,
  };
  if (isQcmType(question.type) && question.options?.length) {
    projected.options = question.options.map((option) => ({
      id: option.id,
      text: option.text,
    }));
  }
  return projected;
}

/** Parties et questions triées, sans donnée de correction, pour le candidat. */
export function candidateParts(parts: readonly CandidateExamPart[]): CandidateExamPart[] {
  return orderedByOrder(parts).map((part) => ({
    id: part.id,
    title: part.title,
    type: part.type,
    order: effectiveOrder(part, 0),
    points: part.points ?? 0,
    ...(part.scenario != null ? { scenario: part.scenario } : {}),
    questions: orderedByOrder(part.questions ?? []).map(candidateQuestion),
  }));
}

/**
 * Questions rédactionnelles d'une partie `OPEN`, dans l'ordre configuré.
 * Le `type` persisté de la question est ignoré : c'est la partie qui fait foi.
 * La vue ne contient QUE l'id, le libellé, le numéro et le caractère
 * obligatoire — aucun corrigé ne peut atteindre le DOM par ce chemin.
 */
export function openQuestionViews(part: CandidateExamPart): OpenQuestionView[] {
  return orderedByOrder(part.questions ?? []).map((question, index) => ({
    id: question.id,
    text: question.text,
    number: index + 1,
    order: effectiveOrder(question, index + 1),
    isRequired: question.isRequired !== false,
  }));
}

/**
 * Vrai uniquement pour un rendu QCM. Une partie `OPEN` ne bascule jamais ici,
 * même si des options historiques sont restées collées à une question.
 */
export function usesQcmRenderer(part: CandidateExamPart): boolean {
  if (isOpenPartType(part.type)) return false;
  if (part.type === "QCM") return true;
  const questions = part.questions ?? [];
  return (
    questions.length > 0 &&
    questions.every((question) => isQcmType(question.type) || (question.options?.length ?? 0) > 0)
  );
}

/**
 * Clés de réponse d'une partie telles que le rendu les produit.
 * Dès qu'il existe des questions configurées, ce sont LEURS identifiants —
 * jamais `part2`/`part3`. Le repli legacy ne concerne que l'étude de cas sans
 * question (zone unique) ; une partie `OPEN` sans question n'affiche aucun
 * champ et ne réclame donc aucune clé.
 */
export function candidateAnswerKeysForPart(part: CandidateExamPart): string[] {
  const questions = part.questions ?? [];
  if (questions.length > 0) {
    return orderedByOrder(questions).map((question) => question.id);
  }
  return part.type === "CASE_STUDY" ? ["part3"] : [];
}
