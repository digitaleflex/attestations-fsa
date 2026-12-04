// lib/exams/scoring.ts
// Canonical, side-effect-free scoring helpers for exams.
//
// Scale contract (single source of truth):
//   - scorePartN  : RAW points earned for part N (0 .. exam.partNPoints)
//   - totalScore  : sum of raw points (0 .. resolveExamMax(exam))
//   - finalScore  : PERCENTAGE 0..100 = totalScore / maxPoints * 100
//   - passingScore: threshold expressed as a PERCENTAGE (e.g. 65)
//
// Only sessions whose status is COMPLETED or GRADED are considered "corrected".
import { canGrade, canSubmit } from "./session-status";

/** Round to 2 decimals, avoiding common floating point drift. */
export function round2(value: number): number {
  if (!Number.isFinite(value)) return 0;
  return Math.round((value + Number.EPSILON) * 100) / 100;
}

/** A session is "corrected" only once its score is final. */
export function isCorrected(status: string | null | undefined): boolean {
  return status === "COMPLETED" || status === "GRADED";
}

/** Explicit candidate-session states that may transition to submitted. */
export function isSubmittableStatus(
  status: string | null | undefined,
): boolean {
  return canSubmit(status);
}

/** Explicit submitted-session states that an administrator may grade. */
export function isCorrectableStatus(
  status: string | null | undefined,
): boolean {
  return canGrade(status);
}

/**
 * #480 — Points d'intégration pour les issues voisines (helpers purs, sans
 * accès base et sans effet de bord) :
 *
 * - `canSubmit` / `isSubmittableStatus` : garde de transition de la copie, à
 *   réutiliser par la transaction atomique #474 (updateMany conditionné) ;
 * - `resolvePartGradingMode` / `requiresManualGrading` / `autoGradableParts` :
 *   mode de correction AUTHORITATIF, dérivé de la configuration serveur.
 *   Aucun indicateur du navigateur ne doit alimenter ces fonctions (#476) ;
 * - `createScoringSnapshot` / `withScoringSnapshot` /
 *   `readSubmissionScoringSnapshot` : barème figé, sans corrigé ni note ;
 * - `isGradesVisible` (lib/exams/grades-visibility.ts) : garde obligatoire
 *   avant toute exposition de note au candidat (#476).
 */
export type PartGradingMode = "AUTO" | "MANUAL";

export interface GradingPartConfig {
  /** Identifiant optionnel : utile aux appels qui raisonnent par partie. */
  id?: string;
  type?: string | null;
}

export interface GradingExamConfig {
  /** `false` = désactivation EXPLICITE de l'auto-correction de la Partie 1. */
  part1AutoGrade?: boolean | null;
}

/**
 * Mode de correction d'une partie, dérivé UNIQUEMENT de la configuration
 * serveur (type `ExamPart` + `Exam.part1AutoGrade`).
 *
 * - `OPEN` et `CASE_STUDY` : TOUJOURS manuels. Le mode manuel est déclaré par
 *   le TYPE de la partie, pas par un défaut implicite : `part1AutoGrade` ne
 *   peut jamais transformer une partie ouverte en correction automatique.
 * - `QCM` : automatique SAUF désactivation explicite (`part1AutoGrade === false`).
 *   Le défaut historique (champ absent) reste auto pour les examens QCM legacy,
 *   mais il ne s'applique qu'à une partie QCM réellement configurée.
 * - Type inconnu : manuel par précaution (jamais de note automatique).
 *
 * Cette fonction ne lit AUCUNE valeur envoyée par le client.
 */
export function resolvePartGradingMode(
  part: GradingPartConfig | null | undefined,
  exam?: GradingExamConfig | null,
): PartGradingMode {
  const type = part?.type;
  if (type === "OPEN" || type === "CASE_STUDY") return "MANUAL";
  if (type === "QCM") {
    return exam?.part1AutoGrade === false ? "MANUAL" : "AUTO";
  }
  return "MANUAL";
}

/** Parties explicitement éligibles à une notation automatique (QCM uniquement). */
export function autoGradableParts<T extends GradingPartConfig>(
  parts: ReadonlyArray<T> | null | undefined,
  exam?: GradingExamConfig | null,
): T[] {
  return (parts ?? []).filter(
    (part) => resolvePartGradingMode(part, exam) === "AUTO" && part.type === "QCM",
  );
}

/**
 * Vrai dès qu'une partie attend une correction humaine. Une copie contenant
 * une partie OPEN passe donc toujours en `PENDING_REVIEW`, indépendamment de
 * `part1AutoGrade` ou de tout indicateur envoyé par le navigateur.
 */
export function requiresManualGrading(
  parts: ReadonlyArray<GradingPartConfig> | null | undefined,
  exam?: GradingExamConfig | null,
): boolean {
  return (parts ?? []).some(
    (part) => resolvePartGradingMode(part, exam) === "MANUAL",
  );
}

/** Structure figée d'une partie au moment de la soumission (vague 2 — F15). */
export interface FrozenPart {
  order: number;
  type: string;
  points: number;
  questionIds: string[];
}

/** Versioned scale frozen with a submission. */
export interface ScoringSnapshot {
  version: 1;
  maxPart1: number;
  maxPart2: number;
  maxPart3: number;
  totalMax: number;
  /** Optionnel : absent des snapshots historiques antérieurs à la vague 2. */
  parts?: FrozenPart[];
}

export interface ScoringPartConfig extends ExamPartMaxConfig {
  order?: number | null;
  type?: string | null;
  questions?: Array<{ id?: string | null }> | null;
}

export interface ExamPointConfig {
  totalPoints?: number | null;
  part1Points?: number | null;
  part2Points?: number | null;
  part3Points?: number | null;
  part1Enabled?: boolean | null;
  part2Enabled?: boolean | null;
  part3Enabled?: boolean | null;
}

/**
 * Maximum reachable raw score for an exam.
 * Sums the enabled parts' points; falls back to `totalPoints`, then 100.
 */
export function resolveExamMax(exam: ExamPointConfig): number {
  const part1 = exam.part1Enabled === false ? 0 : (exam.part1Points ?? 0);
  const part2 = exam.part2Enabled === false ? 0 : (exam.part2Points ?? 0);
  const part3 = exam.part3Enabled === false ? 0 : (exam.part3Points ?? 0);

  const sum = part1 + part2 + part3;
  if (sum > 0) return sum;

  return exam.totalPoints && exam.totalPoints > 0 ? exam.totalPoints : 100;
}

export interface ExamPartMaxConfig {
  points: number;
}

/**
 * Maximum reachable raw score derived from the REAL ExamPart rows.
 * Single source of truth for exams with multiple/renamed parts:
 * sums every part's points (legacy `partNPoints` only captured the
 * first part of each type, making `resolveExamMax` diverge from
 * `totalPoints`). Falls back to `resolveExamMax` when no parts exist.
 */
export function resolveExamMaxFromParts(
  parts: ExamPartMaxConfig[] | null | undefined,
  exam?: ExamPointConfig,
): number {
  if (parts && parts.length > 0) {
    const sum = parts.reduce((acc, p) => acc + (p.points || 0), 0);
    if (sum > 0) return sum;
  }
  return exam ? resolveExamMax(exam) : 100;
}

function positiveMax(value: number | null | undefined): number {
  return typeof value === "number" && Number.isFinite(value) && value > 0
    ? value
    : 0;
}

/**
 * Build the immutable scale used by both automatic submission and manual
 * correction. Real ExamPart rows win; legacy summary fields are the backwards
 * compatible fallback for historical exams that have no parts.
 */
export function createScoringSnapshot(
  parts: ScoringPartConfig[] | null | undefined,
  exam?: ExamPointConfig,
): ScoringSnapshot {
  const partMax = (type: string, fallback: number | null | undefined) => {
    if (parts && parts.length > 0) {
      return round2(
        parts
          .filter((part) => part.type === type)
          .reduce((sum, part) => sum + positiveMax(part.points), 0),
      );
    }
    return positiveMax(fallback);
  };

  const maxPart1 = partMax("QCM", exam?.part1Points);
  const maxPart2 = partMax("OPEN", exam?.part2Points);
  const maxPart3 = partMax("CASE_STUDY", exam?.part3Points);
  const derivedTotal = maxPart1 + maxPart2 + maxPart3;
  const totalMax = derivedTotal > 0
    ? round2(derivedTotal)
    : exam
      ? resolveExamMax(exam)
      : 100;

  // Structure figée : les IDs de questions sont enregistrés avec le barème.
  // Un `deleteMany`/`create` ultérieur sur l'examen produira de nouveaux IDs
  // et sera détecté comme incompatible par `isPartStructureCompatible`.
  const frozenParts: FrozenPart[] = (parts ?? []).map((part, index) => ({
    order: part.order ?? index + 1,
    type: part.type ?? "OPEN",
    points: round2(positiveMax(part.points)),
    questionIds: (part.questions ?? [])
      .map((question) => question?.id)
      .filter((id): id is string => typeof id === "string" && id.length > 0),
  }));

  return {
    version: 1,
    maxPart1,
    maxPart2,
    maxPart3,
    totalMax: round2(totalMax),
    parts: frozenParts,
  };
}

/** Lit la structure figée ; une structure illisible est ignorée, pas fatale. */
function readFrozenParts(value: unknown): FrozenPart[] | undefined {
  if (!Array.isArray(value)) return undefined;
  const parts: FrozenPart[] = [];
  for (const entry of value) {
    if (entry === null || typeof entry !== "object" || Array.isArray(entry)) {
      return undefined;
    }
    const raw = entry as Record<string, unknown>;
    if (
      typeof raw.order !== "number" ||
      !Number.isFinite(raw.order) ||
      typeof raw.type !== "string" ||
      typeof raw.points !== "number" ||
      !Number.isFinite(raw.points) ||
      !Array.isArray(raw.questionIds) ||
      raw.questionIds.some((id) => typeof id !== "string")
    ) {
      return undefined;
    }
    parts.push({
      order: raw.order,
      type: raw.type,
      points: raw.points,
      questionIds: raw.questionIds as string[],
    });
  }
  return parts;
}

/** Read only a complete, structurally valid version-1 snapshot. */
export function readScoringSnapshot(value: unknown): ScoringSnapshot | null {
  if (value === null || typeof value !== "object" || Array.isArray(value)) {
    return null;
  }
  const raw = value as Record<string, unknown>;
  const maxima = [raw.maxPart1, raw.maxPart2, raw.maxPart3, raw.totalMax];
  if (
    raw.version !== 1 ||
    maxima.some((max) => typeof max !== "number" || !Number.isFinite(max) || max < 0)
  ) {
    return null;
  }
  const parts = readFrozenParts(raw.parts);
  return {
    version: 1,
    maxPart1: raw.maxPart1 as number,
    maxPart2: raw.maxPart2 as number,
    maxPart3: raw.maxPart3 as number,
    totalMax: raw.totalMax as number,
    // Un snapshot historique sans `parts` reste valide : on n'ajoute pas de
    // clé vide, compatibilité ascendante avec les copies déjà soumises.
    ...(parts && parts.length > 0 ? { parts } : {}),
  };
}

export function readSubmissionScoringSnapshot(
  answers: unknown,
): ScoringSnapshot | null {
  if (answers === null || typeof answers !== "object" || Array.isArray(answers)) {
    return null;
  }
  return readScoringSnapshot(
    (answers as Record<string, unknown>)._customBareme,
  );
}

export function withScoringSnapshot(
  answers: Record<string, unknown>,
  snapshot: ScoringSnapshot,
): Record<string, unknown> {
  return { ...answers, _customBareme: snapshot };
}

/**
 * Notes manuelles par partie RÉELLE (ExamPart), clées par `order` : un examen
 * peut avoir 4 parties OPEN (A–D) alors que le modèle ne conserve que 3
 * colonnes `scorePartN`. Les notes par partie sont stockées dans `answers` et
 * agrégées dans `scorePart1/2/3` par type pour rester rétrocompatibles.
 */
export interface ExamPartForScores {
  id?: string;
  order?: number | null;
  type?: string | null;
  points?: number | null;
  title?: string;
  questions?: Array<{ id?: string | null }> | null;
}

export interface PartScoreAggregate {
  part1: number | null;
  part2: number | null;
  part3: number | null;
}

/** Lit les notes par partie ; `null` si absentes ou structure invalide. */
export function readPartScores(answers: unknown): Record<string, number> | null {
  if (answers === null || typeof answers !== "object" || Array.isArray(answers)) {
    return null;
  }
  const raw = (answers as Record<string, unknown>)._partScores;
  if (raw === null || typeof raw !== "object" || Array.isArray(raw)) return null;
  const scores: Record<string, number> = {};
  for (const [key, value] of Object.entries(raw as Record<string, unknown>)) {
    if (typeof value !== "number" || !Number.isFinite(value) || value < 0) return null;
    scores[String(Number(key))] = round2(value);
  }
  return Object.keys(scores).length > 0 ? scores : null;
}

export function withPartScores(
  answers: Record<string, unknown>,
  scores: Record<string, number>,
): Record<string, unknown> {
  return { ...answers, _partScores: scores };
}

interface PartStructure {
  order: number;
  type: string;
  points: number;
  questionIds: string[];
}

function normalizeStructure(
  parts: ReadonlyArray<PartStructure>,
): PartStructure[] {
  return parts
    .map((part) => ({
      order: part.order,
      type: part.type,
      points: round2(part.points),
      questionIds: [...part.questionIds],
    }))
    .sort((a, b) => a.order - b.order);
}

/**
 * Compare la structure courante des parties à celle figée dans le snapshot.
 * `false` si le snapshot ne fige aucune structure (snapshots historiques) :
 * dans ce cas `validatePartScores` retombe sur les parties courantes.
 */
export function isPartStructureCompatible(
  snapshot: ScoringSnapshot | null | undefined,
  parts: Array<{
    order: number;
    type: string;
    points: number;
    questions: Array<{ id: string }>;
  }>,
): boolean {
  const frozen = snapshot?.parts;
  if (!frozen || frozen.length === 0 || !Array.isArray(parts)) return false;

  const reference = normalizeStructure(frozen);
  const candidate = normalizeStructure(
    parts.map((part) => ({
      order: part.order,
      type: part.type,
      points: part.points,
      questionIds: (part.questions ?? []).map((question) => question.id),
    })),
  );
  if (
    reference.length !== candidate.length ||
    new Set(candidate.map((part) => part.order)).size !== candidate.length
  ) {
    return false;
  }
  return reference.every((part, index) => {
    const other = candidate[index];
    return (
      other.order === part.order &&
      other.type === part.type &&
      other.points === part.points &&
      other.questionIds.length === part.questionIds.length &&
      other.questionIds.every((id, i) => id === part.questionIds[i])
    );
  });
}

/** Vérifie clés (order existant) et bornes (points de la partie). */
export function validatePartScores(
  parts: ExamPartForScores[] | null | undefined,
  scores: Record<string, number>,
  snapshot?: ScoringSnapshot | null,
): string | null {
  // Le barème figé prime dès qu'il porte une structure : les parties courantes
  // ont pu être remplacées (deleteMany/create) et leurs IDs ne sont plus ceux
  // des réponses stockées. Sinon, comportement historique inchangé.
  const frozen = snapshot?.parts && snapshot.parts.length > 0 ? snapshot.parts : null;
  if (frozen) {
    const comparable = (parts ?? [])
      .filter(
        (part): part is ExamPartForScores & { order: number } =>
          typeof part.order === "number" && Number.isFinite(part.order),
      )
      .map((part) => ({
        order: part.order,
        type: part.type ?? "OPEN",
        points: part.points ?? 0,
        questions: (part.questions ?? [])
          .map((question) => question?.id)
          .filter((id): id is string => typeof id === "string" && id.length > 0)
          .map((id) => ({ id })),
      }));
    if (!isPartStructureCompatible(snapshot, comparable)) {
      return "Structure des parties incompatible avec le barème figé de la soumission";
    }
  }

  const reference: Array<{ order: number | null | undefined; points: number | null | undefined }> = frozen
    ? frozen.map((part) => ({ order: part.order, points: part.points }))
    : (parts ?? []).map((part) => ({ order: part.order, points: part.points }));
  const partOrders = reference.map((p) => p.order).filter((o): o is number => o != null);
  const duplicate = partOrders.find((order, index) => partOrders.indexOf(order) !== index);
  if (duplicate !== undefined) return `Ordre de partie dupliqué : ${duplicate}`;
  for (const [key, score] of Object.entries(scores)) {
    const order = Number(key);
    if (!Number.isInteger(order) || String(order) !== key) {
      return `Clé de partie invalide : ${key}`;
    }
    const part = reference.find((p) => p.order === order);
    if (!part) return `Partie ${order} inconnue pour cet examen`;
    // Défense en profondeur : même si le schéma HTTP est contourné, une note
    // doit être un nombre fini, positif ou nul et bornée par le barème figé.
    if (!Number.isFinite(score)) {
      return `La note de la partie ${order} doit être un nombre fini`;
    }
    if (score < 0) return `La note de la partie ${order} ne peut pas être négative`;
    const max = part.points ?? 0;
    if (score > max) return `La note de la partie ${order} ne peut pas dépasser ${max} pts`;
  }
  return null;
}

/**
 * Parties qui doivent encore être notées avant validation d'une copie.
 * Seules les parties portant des points sont obligatoires : une note 0 est
 * une note fournie (elle ne doit jamais être confondue avec une note absente).
 */
export function findUnscoredRequiredParts(
  parts: ExamPartForScores[] | null | undefined,
  scores: Record<string, number> | null | undefined,
): ExamPartForScores[] {
  const scoredOrders = new Set(
    Object.entries(scores ?? {}).map(([key]) => String(Number(key))),
  );
  return (parts ?? []).filter((part) => {
    if (!(part.points && part.points > 0)) return false;
    if (part.order == null || !Number.isFinite(part.order)) return false;
    return !scoredOrders.has(String(part.order));
  });
}

/** Agrège les notes par type dans les colonnes legacy scorePart1/2/3. */
export function aggregatePartScores(
  parts: ExamPartForScores[] | null | undefined,
  scores: Record<string, number>,
): PartScoreAggregate {
  const sums = { part1: 0, part2: 0, part3: 0 };
  const touched = { part1: false, part2: false, part3: false };
  const seen = new Set<number>();
  for (const part of parts ?? []) {
    // Un ordre dupliqué (donnée mal formée) ne doit pas compter deux fois.
    if (part.order != null && seen.has(part.order)) continue;
    if (part.order != null) seen.add(part.order);
    const score = scores[String(part.order ?? 0)];
    if (score === undefined) continue;
    const target =
      part.type === "QCM" ? "part1" : part.type === "CASE_STUDY" ? "part3" : "part2";
    sums[target] += score;
    touched[target] = true;
  }
  return {
    part1: touched.part1 ? round2(sums.part1) : null,
    part2: touched.part2 ? round2(sums.part2) : null,
    part3: touched.part3 ? round2(sums.part3) : null,
  };
}

export interface CanonicalScoreResult {
  scorePart1: number;
  scorePart2: number | null;
  scorePart3: number | null;
  totalScore: number;
  finalScore: number;
}

/** Single calculation path for submission and correction. */
export function calculateCanonicalScore(
  snapshot: ScoringSnapshot,
  scores: {
    part1: number;
    part2?: number | null;
    part3?: number | null;
  },
  fullyCorrected: boolean,
): CanonicalScoreResult {
  const scorePart1 = round2(scores.part1);
  const scorePart2 = scores.part2 == null ? null : round2(scores.part2);
  const scorePart3 = scores.part3 == null ? null : round2(scores.part3);
  const totalScore = round2(
    scorePart1 + (scorePart2 ?? 0) + (scorePart3 ?? 0),
  );
  return {
    scorePart1,
    scorePart2,
    scorePart3,
    totalScore,
    finalScore: fullyCorrected
      ? Math.min(computeFinalScore(totalScore, snapshot.totalMax), 100)
      : 0,
  };
}

/** Raw points for an auto-graded QCM part. */
export function computePart1Score(
  correctAnswers: number,
  totalQuestions: number,
  part1Points: number,
): number {
  if (totalQuestions <= 0 || part1Points <= 0) return 0;
  const clamped = Math.min(Math.max(correctAnswers, 0), totalQuestions);
  return round2((clamped / totalQuestions) * part1Points);
}

/** Convert a raw total score to a 0..100 percentage. */
export function computeFinalScore(
  totalScore: number,
  totalPoints: number,
): number {
  if (totalPoints <= 0) return 0;
  return round2((totalScore / totalPoints) * 100);
}

/** Whether a percentage score reaches the exam passing threshold (default 65). */
export function isPassed(
  finalScore: number,
  passingScore: number | null | undefined,
): boolean {
  return finalScore >= (passingScore ?? 65);
}

/** Canonical certification mentions (mirrors the Prisma `CertificationMention` enum). */
export type CertificationMention =
  "PASSABLE" | "ASSEZ_BIEN" | "BIEN" | "TRES_BIEN" | "EXCELLENCE";

/**
 * Single source of truth for certification mentions, from a 0..100 percentage.
 * Thresholds: 90 Excellence, 80 Très Bien, 70 Bien, 65 Assez Bien, sinon Passable.
 */
export function resolveMention(finalScore: number): CertificationMention {
  if (finalScore >= 90) return "EXCELLENCE";
  if (finalScore >= 80) return "TRES_BIEN";
  if (finalScore >= 70) return "BIEN";
  if (finalScore >= 65) return "ASSEZ_BIEN";
  return "PASSABLE";
}
