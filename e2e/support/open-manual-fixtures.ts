/**
 * Données FICTIVES partagées par la suite « questions ouvertes → correction
 * manuelle » (issue #482). Aucune donnée réelle, aucun secret.
 *
 * Ces objets sont volontairement sans état et reproductibles : chaque test
 * fabrique ses propres copies (`makeOpenExamParts`, `makeOpenExamRow`) pour ne
 * jamais muter une fixture partagée entre tests.
 *
 * Le fichier vit dans `e2e/support` (et non `tests/helpers`) car le contexte
 * Docker exclut `tests/` via `.dockerignore` : la spec Playwright doit rester
 * compilable par `next build`. Les tests Vitest ré-exportent ce module depuis
 * `tests/helpers/open-manual-fixtures.ts`.
 */

export const QA_CANDIDATE = {
  id: "user-qa-open-manual",
  name: "Candidat Fictif QA",
  email: "candidat.qa.open@example.test",
};

export const QA_ADMIN = {
  id: "admin-qa-open-manual",
  name: "Correcteur Fictif QA",
  email: "correcteur.qa.open@example.test",
};

export const QA_EXAM = {
  id: "exam-qa-open-manual",
  title: "Examen fictif — questions ouvertes et correction manuelle",
  name: "Examen fictif — questions ouvertes et correction manuelle",
  description: "Fixture de test #482. Aucune donnée réelle.",
  type: "OFFICIAL" as const,
  status: "PUBLISHED" as const,
  // Date d'ouverture ancienne : l'examen est démarrable sans dépendre du cron.
  scheduledAt: new Date("2020-01-02T10:00:00.000Z"),
  opensOn: new Date("2020-01-02T00:00:00.000Z"),
  duration: 3600,
  formationId: "formation-qa-open-manual",
  passingScore: 65,
  // Barème figé : 30 + 20 + 10 = 60 points.
  totalPoints: 60,
  part1Points: 0,
  part2Points: 30,
  part3Points: 10,
  part1Enabled: false,
  part2Enabled: true,
  part3Enabled: true,
  // Point central du parcours : la correction auto est désactivée explicitement.
  part1AutoGrade: false,
  showResults: true,
  randomizeQuestions: false,
  internshipEnabled: false,
};

/** Réponse longue, multilignes, reproductible (≈ 7 ko, bien sous 20 000). */
export const LONG_ANSWER = Array.from(
  { length: 120 },
  (_, index) =>
    `Paragraphe ${index + 1}\n${"Analyse détaillée, avec virgules, accents (é, à, ç) et retours à la ligne.\n".repeat(2)}`,
).join("\n\n");

export const SHORT_ANSWER = "Réponse courte — question 2.";

export interface FixtureQuestion {
  id: string;
  text: string;
  type: "OPEN" | "SINGLE_CHOICE";
  points: number;
  order: number;
  isRequired: boolean;
  modelAnswer: string | null;
  gradingNotes: string | null;
  options: Array<{ id: string; text: string; isCorrect: boolean; feedback: string }>;
}

export interface FixturePart {
  id: string;
  examId: string;
  title: string;
  type: string;
  duration: number;
  points: number;
  order: number;
  scenario: string | null;
  questions: FixtureQuestion[];
}

/**
 * Partie 1 = OPEN avec TROIS questions (2 obligatoires, 1 facultative) et un
 * barème de 30 points. Les parties 2/3 restent là pour la non-régression QCM et
 * étude de cas. `modelAnswer` / `gradingNotes` sont des corrigés types fictifs
 * qui ne doivent JAMAIS sortir d'une route candidat.
 */
export function makeOpenExamParts(): FixturePart[] {
  return [
    {
      id: "part-qa-open-1",
      examId: QA_EXAM.id,
      title: "Questions ouvertes",
      type: "OPEN",
      duration: 35,
      points: 30,
      order: 1,
      scenario: null,
      questions: [
        {
          id: "q-qa-open-1",
          text: "Décrivez le dispositif de traçabilité et ses limites.",
          type: "OPEN",
          points: 10,
          order: 1,
          isRequired: true,
          modelAnswer: "CORRIGE_TYPE_SECRET_Q1",
          gradingNotes: "10 points : contexte, dispositif, limites.",
          options: [],
        },
        {
          id: "q-qa-open-2",
          text: "Justifiez votre analyse en deux arguments.",
          type: "OPEN",
          points: 10,
          order: 2,
          isRequired: true,
          modelAnswer: "CORRIGE_TYPE_SECRET_Q2",
          gradingNotes: "5 points par argument.",
          options: [],
        },
        {
          id: "q-qa-open-3",
          text: "Proposition d'amélioration (facultative).",
          type: "OPEN",
          points: 10,
          order: 3,
          isRequired: false,
          modelAnswer: "CORRIGE_TYPE_SECRET_Q3",
          gradingNotes: "10 points si pertinente.",
          options: [],
        },
      ],
    },
    {
      id: "part-qa-qcm-2",
      examId: QA_EXAM.id,
      title: "QCM de non-régression",
      type: "QCM",
      duration: 15,
      points: 20,
      order: 2,
      scenario: null,
      questions: [
        {
          id: "q-qa-qcm-1",
          text: "Quelle affirmation est correcte ?",
          type: "SINGLE_CHOICE",
          points: 20,
          order: 1,
          isRequired: false,
          modelAnswer: null,
          gradingNotes: null,
          options: [
            { id: "o-qa-yes", text: "Affirmation exacte", isCorrect: true, feedback: "Correct" },
            { id: "o-qa-no", text: "Affirmation fausse", isCorrect: false, feedback: "" },
          ],
        },
      ],
    },
    {
      id: "part-qa-case-3",
      examId: QA_EXAM.id,
      title: "Étude de cas de non-régression",
      type: "CASE_STUDY",
      duration: 30,
      points: 10,
      order: 3,
      scenario: " Scénario fictif.",
      questions: [
        {
          id: "q-qa-case-1",
          text: "Analysez le scénario.",
          type: "OPEN",
          points: 10,
          order: 1,
          isRequired: false,
          modelAnswer: "CORRIGE_TYPE_SECRET_CASE",
          gradingNotes: "Barème fictif.",
          options: [],
        },
      ],
    },
  ];
}

export function makeOpenExamRow() {
  return { ...QA_EXAM, parts: makeOpenExamParts() };
}

/** Réponse nominale : longueur multiligne + facultative vide + QCM correct. */
export function makeFullAnswers(): Record<string, string> {
  return {
    "q-qa-open-1": LONG_ANSWER,
    "q-qa-open-2": SHORT_ANSWER,
    "q-qa-open-3": "", // question OPEN facultative vide : acceptée
    "q-qa-qcm-1": "o-qa-yes",
    // La question de l'étude de cas est facultative : on l'OMET plutôt que
    // d'envoyer "" (les questions OPEN hors partie OPEN sont validées comme
    // des identifiants d'option par la route de soumission historique).
  };
}

/** Correction manuelle complète, conforme au barème 30 / 20 / 10. */
export const FULL_MANUAL_SCORES: Record<string, number> = {
  "1": 27,
  "2": 20,
  "3": 10,
};
