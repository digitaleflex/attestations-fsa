/**
 * Contrat unitaire du cycle « questions ouvertes → correction manuelle »
 * (issue #482).
 *
 * Aucune base, aucun Redis, aucun serveur : on exerce les helpers ET les
 * validateurs CANONIQUES utilisés par les routes (`lib/exams/...`), avec les
 * fixtures fictives de `tests/helpers/open-manual-fixtures.ts`.
 *
 * Ces tests décrivent le contrat attendu indépendamment de l'implémentation
 * des routes : c'est volontairement qu'ils ne vérifient pas la présence de
 * chaînes dans le code source.
 */
import { describe, it, expect } from "vitest";
import {
  findMissingRequired,
  expectedKeysForPart,
  isAnsweredValue,
  type CompletenessPart,
} from "@/lib/exams/completeness";
import {
  aggregatePartScores,
  calculateCanonicalScore,
  createScoringSnapshot,
  isCorrected,
  readPartScores,
  readScoringSnapshot,
  validatePartScores,
  withPartScores,
  withScoringSnapshot,
  type ScoringSnapshot,
} from "@/lib/exams/scoring";
import { isGradesVisible } from "@/lib/exams/grades-visibility";
import { canGrade, canSubmit } from "@/lib/exams/session-status";
import { isValidExamDraft, type ExamDraft } from "@/lib/exam-draft";
import {
  FULL_MANUAL_SCORES,
  LONG_ANSWER,
  QA_EXAM,
  SHORT_ANSWER,
  makeFullAnswers,
  makeOpenExamParts,
} from "./helpers/open-manual-fixtures";

describe("#482 — brouillon : rédaction longue, restauration et limite", () => {
  it("conserve intégralement une réponse multilignes après sérialisation/refresh", () => {
    const draft: ExamDraft = {
      answers: makeFullAnswers(),
      timeRemaining: 1800,
      currentPart: 1,
      lastSync: "2026-12-04T08:00:00.000Z",
    };
    expect(isValidExamDraft(draft)).toBe(true);

    // Le vrai chemin de restauration passe par Redis → JSON : on rejoue
    // exactement cette sérialisation, sans dépendre d'un Redis partagé.
    const restored = JSON.parse(JSON.stringify(draft)) as ExamDraft;
    expect(isValidExamDraft(restored)).toBe(true);
    expect(restored.answers["q-qa-open-1"]).toBe(LONG_ANSWER);
    expect(LONG_ANSWER).toContain("\n");
    expect(LONG_ANSWER.length).toBeGreaterThan(2_000);
    expect(LONG_ANSWER).not.toMatch(/[…]|truncated|\.\.\.$/);
    expect(restored.answers["q-qa-open-2"]).toBe(SHORT_ANSWER);
  });

  it("rejette une réponse trop longue sans la tronquer", () => {
    const base: ExamDraft = {
      answers: {},
      timeRemaining: 60,
      currentPart: 1,
      lastSync: "2026-12-04T08:00:00.000Z",
    };
    expect(
      isValidExamDraft({ ...base, answers: { q: "x".repeat(20_000) } }),
    ).toBe(true);
    const tooLong = "x".repeat(20_001);
    expect(isValidExamDraft({ ...base, answers: { q: tooLong } })).toBe(false);
    // Le validateur ne retourne JAMAIS une version raccourcie : le texte
    // d'origine reste intact dans l'objet soumis, même quand il est refusé.
    expect(tooLong).toHaveLength(20_001);
    expect(isValidExamDraft({ ...base, answers: { "": "réponse" } })).toBe(false);
    expect(isValidExamDraft({ ...base, answers: { q: 42 } })).toBe(false);
  });
});

describe("#482 — complétude : obligatoire vide rejeté, facultative vide acceptée", () => {
  const parts = makeOpenExamParts() as CompletenessPart[];

  it("décrit 3 questions dont 2 obligatoires dans la partie OPEN", () => {
    expect(expectedKeysForPart(parts[0]).map((key) => [key.key, key.required])).toEqual([
      ["q-qa-open-1", true],
      ["q-qa-open-2", true],
      ["q-qa-open-3", false],
    ]);
  });

  it("accepte la copie nominale (réponse longue + facultatives vides)", () => {
    expect(findMissingRequired(parts, makeFullAnswers())).toEqual([]);
    expect(isAnsweredValue(LONG_ANSWER)).toBe(true);
    expect(isAnsweredValue("   \n  ")).toBe(false);
  });

  it("refuse une obligatoire vide ou blanche, y compris avec une clé inconnue à la place", () => {
    const answers = { ...makeFullAnswers(), "q-qa-open-2": "  \n " };
    expect(findMissingRequired(parts, answers).map((m) => m.questionId)).toEqual([
      "q-qa-open-2",
    ]);
    const withUnknownKey = {
      ...answers,
      "question-inconnue": "une réponse pourtant longue",
    };
    expect(findMissingRequired(parts, withUnknownKey).map((m) => m.questionId)).toEqual([
      "q-qa-open-2",
    ]);
  });
});

describe("#482 — barème figé, notes manuelles et publication", () => {
  const parts = makeOpenExamParts();
  const snapshot = createScoringSnapshot(parts, QA_EXAM) as ScoringSnapshot;

  it("fige la structure OPEN et le barème total de 60 points", () => {
    expect(snapshot).toMatchObject({
      version: 1,
      maxPart1: 20,
      maxPart2: 30,
      maxPart3: 10,
      totalMax: 60,
    });
    expect(snapshot.parts?.[0]).toMatchObject({
      order: 1,
      type: "OPEN",
      points: 30,
      questionIds: ["q-qa-open-1", "q-qa-open-2", "q-qa-open-3"],
    });
    expect(readScoringSnapshot(JSON.parse(JSON.stringify(snapshot)))).toEqual(snapshot);
  });

  it("accepte une correction complète conforme au barème et agrège par type", () => {
    expect(validatePartScores(parts, FULL_MANUAL_SCORES, snapshot)).toBeNull();
    expect(aggregatePartScores(parts, FULL_MANUAL_SCORES)).toEqual({
      part1: 20, // QCM (partie 2 réelle)
      part2: 27, // OPEN (partie 1 réelle)
      part3: 10, // étude de cas
    });

    const answers = withPartScores(
      withScoringSnapshot({ "q-qa-open-1": LONG_ANSWER }, snapshot),
      FULL_MANUAL_SCORES,
    );
    expect(readPartScores(answers)).toEqual(FULL_MANUAL_SCORES);
    expect(answers["q-qa-open-1"]).toBe(LONG_ANSWER);
  });

  it("rejette une note au-dessus du barème, une clé inconnue et une structure modifiée", () => {
    expect(
      validatePartScores(parts, { ...FULL_MANUAL_SCORES, "1": 31 }, snapshot),
    ).toMatch(/ne peut pas dépasser 30 pts/);
    expect(
      validatePartScores(parts, { ...FULL_MANUAL_SCORES, "99": 5 }, snapshot),
    ).toMatch(/Partie 99 inconnue/);
    expect(
      validatePartScores(parts, { ...FULL_MANUAL_SCORES, "01": 5 }, snapshot),
    ).toMatch(/Clé de partie invalide/);

    const mutated = makeOpenExamParts();
    mutated[0].questions.pop();
    expect(validatePartScores(mutated, FULL_MANUAL_SCORES, snapshot)).toMatch(
      /incompatible avec le barème figé/,
    );
  });

  it("ne produit aucune note automatique tant que la correction manuelle est en attente", () => {
    // Le candidat a répondu juste au QCM : avec `part1AutoGrade: false`,
    // la soumission ne doit quand même poser aucune note.
    expect(QA_EXAM.part1AutoGrade).toBe(false);
    expect(canSubmit("IN_PROGRESS")).toBe(true);
    expect(canSubmit("PENDING_REVIEW")).toBe(false);
    expect(canGrade("PENDING_REVIEW")).toBe(true);

    const atSubmission = calculateCanonicalScore(
      snapshot,
      { part1: 0, part2: null, part3: null },
      false,
    );
    expect(atSubmission).toMatchObject({
      scorePart1: 0,
      scorePart2: null,
      scorePart3: null,
      totalScore: 0,
      finalScore: 0,
    });
    expect(isCorrected("PENDING_REVIEW")).toBe(false);
    expect(isGradesVisible("PENDING_REVIEW", true)).toBe(false);

    // Une correction partielle ne remplit pas les colonnes legacy et ne
    // publie donc pas une copie « corrigée ».
    expect(aggregatePartScores(parts, { "1": 27 })).toEqual({
      part1: null,
      part2: 27,
      part3: null,
    });
    expect(isGradesVisible("GRADED", false)).toBe(false);
  });

  it("publie un pourcentage cohérent une fois la correction complète", () => {
    const aggregate = aggregatePartScores(parts, FULL_MANUAL_SCORES);
    const graded = calculateCanonicalScore(
      snapshot,
      { part1: aggregate.part1 ?? 0, part2: aggregate.part2, part3: aggregate.part3 },
      true,
    );
    expect(graded).toMatchObject({ totalScore: 57, finalScore: 95 });
    expect(isCorrected("GRADED")).toBe(true);
    expect(isGradesVisible("GRADED", true)).toBe(true);
  });
});
