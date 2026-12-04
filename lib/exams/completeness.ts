/**
 * Complétude d'une copie d'examen — règles PARTAGÉES client + serveur.
 *
 * Une question est obligatoire sauf `isRequired: false` explicite. Les
 * parties sans question (composition legacy) utilisent une clé unique :
 * `part3` pour une étude de cas, `part2` pour des questions ouvertes.
 * Une réponse est « renseignée » si elle contient du texte non vide
 * (chaîne) ou au moins un choix (tableau).
 */

export type CompletenessAnswer = string | string[] | null | undefined;

export interface CompletenessQuestion {
  id: string;
  isRequired?: boolean | null;
  points?: number | null;
}

export interface CompletenessPart {
  id: string;
  type: string;
  questions?: CompletenessQuestion[] | null;
}

export interface ExpectedKey {
  /** Clé de réponse telle que stockée (`questionId`, `part2` ou `part3`). */
  key: string;
  /** Identifiant de la partie porteuse (pour le retour direct). */
  partId: string;
  /** Numéro de la question dans sa partie (base 1, pour l'affichage). */
  number: number;
  /** Identifiant de question, null pour les clés legacy `part2`/`part3`. */
  questionId: string | null;
  required: boolean;
  points: number;
}

export function isAnsweredValue(value: CompletenessAnswer): boolean {
  if (typeof value === "string") return value.trim().length > 0;
  if (Array.isArray(value)) return value.length > 0;
  return false;
}

/** Clés de réponse attendues pour une partie, dans l'ordre d'affichage. */
export function expectedKeysForPart(
  part: CompletenessPart,
): ExpectedKey[] {
  const questions = part.questions ?? [];
  if (questions.length > 0) {
    return questions.map((q, i) => ({
      key: q.id,
      partId: part.id,
      number: i + 1,
      questionId: q.id,
      required: q.isRequired !== false,
      points: q.points ?? 0,
    }));
  }
  // Composition legacy sans question : une seule zone de réponse.
  // - Étude de cas : la composition EST l'épreuve → obligatoire.
  // - Questions ouvertes : aucun champ affiché s'il n'y a pas de question ;
  //   exiger la clé legacy rendrait l'examen insoumissible → facultatif.
  if (part.type === "CASE_STUDY") {
    return [
      { key: "part3", partId: part.id, number: 1, questionId: null, required: true, points: 0 },
    ];
  }
  if (part.type === "OPEN") {
    return [
      { key: "part2", partId: part.id, number: 1, questionId: null, required: false, points: 0 },
    ];
  }
  return [];
}

/**
 * Toutes les clés de réponse autorisées pour une copie, dans l'ordre des
 * parties. Partagé par le résumé client et par la validation serveur : une clé
 * absente de cette liste n'appartient pas à l'examen soumis.
 */
export function expectedKeys(
  parts: readonly CompletenessPart[],
): ExpectedKey[] {
  return parts.flatMap(expectedKeysForPart);
}

export interface MissingAnswer extends ExpectedKey {
  partIndex: number;
}

/** Questions obligatoires sans réponse, dans l'ordre des parties. */
export function findMissingRequired(
  parts: readonly CompletenessPart[],
  answers: Record<string, CompletenessAnswer>,
): MissingAnswer[] {
  const missing: MissingAnswer[] = [];
  parts.forEach((part, partIndex) => {
    for (const expected of expectedKeysForPart(part)) {
      if (expected.required && !isAnsweredValue(answers[expected.key])) {
        missing.push({ ...expected, partIndex });
      }
    }
  });
  return missing;
}

/** Points en jeu sur les questions obligatoires manquantes. */
export function missingRequiredPoints(missing: readonly ExpectedKey[]): number {
  return missing.reduce((sum, m) => sum + (m.points || 0), 0);
}

/**
 * Toutes les clés de réponse autorisées pour un examen (serveur).
 * Une clé inconnue dans un brouillon est refusée avant écriture : elle ne
 * peut pas provenir d'une question d'un autre examen.
 */
export function expectedAnswerKeys(
  parts: readonly CompletenessPart[],
): Set<string> {
  const keys = new Set<string>();
  for (const part of parts) {
    for (const expected of expectedKeysForPart(part)) keys.add(expected.key);
  }
  return keys;
}
