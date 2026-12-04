import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { join } from "node:path";

/**
 * Page de correction admin : les notes sont saisies par partie RÉELLE
 * (ExamPart A–D) et restent aussi saisissables via les champs legacy pour les
 * examens sans parties. On vérifie le code source : la page est un client
 * component dont le chargement dépend de l'API.
 */
const root = join(__dirname, "..");
const page = readFileSync(
  join(root, "app/admin/submissions/[id]/page.tsx"),
  "utf8",
);
const correctRoute = readFileSync(
  join(root, "app/api/admin/submissions/[id]/correct/route.ts"),
  "utf8",
);

describe("correction admin — notes par partie réelle puis compatibilité legacy", () => {
  it("affiche un champ éditable par ExamPart, avec son titre et son barème", () => {
    expect(page).toContain("exam.parts.length > 0 ? (");
    expect(page).toContain("Partie {part.order} — {part.title}");
    expect(page).toContain('max={part.points > 0 ? part.points : undefined}');
    expect(page).toContain('value={partScores[key] ?? ""}');
    expect(page).not.toContain("readOnly");
  });

  it("envoie partScores pour les examens à parties, part1/2/3 sinon", () => {
    expect(page).toContain("payload.partScores = byPart");
    expect(page).toContain('if (part1Score !== "") payload.part1Score = Number(part1Score);');
    expect(page).toContain("// Examen legacy sans ExamPart : champs Partie 1/2/3.");
  });

  it("pré-remplit depuis answers._partScores (et la note auto QCM)", () => {
    expect(page).toContain("_partScores?: Record<string, number>");
    expect(page).toContain("qcmParts.length === 1 && data.scorePart1 != null");
  });

  it("API : agrège par type dans scorePartN et persiste les notes par partie", () => {
    expect(correctRoute).toContain("partScores: z.record(z.string(), z.coerce.number().min(0)).optional()");
    expect(correctRoute).toContain("validatePartScores(parts, effectivePartScores)");
    expect(correctRoute).toContain("aggregatePartScores(parts, effectivePartScores)");
    expect(correctRoute).toContain("withPartScores(withSnapshot, effectivePartScores)");
    expect(correctRoute).toContain("observations: z.string().nullable().optional()");
  });

  it("masque la note et la réussite quand showResults=false", () => {
    expect(correctRoute).toContain("const resultsVisible = exam.showResults !== false");
    expect(correctRoute).toContain("if (submission.candidate.email && resultsVisible)");
    expect(correctRoute).toContain("!resultsVisible\n          ? 'Correction disponible'");
  });
});

describe("formulaires — parties réelles au lieu du plateau figé 1/2/3", () => {
  const examForm = readFileSync(join(root, "components/exams/exam-form.tsx"), "utf8");
  const instructions = readFileSync(
    join(root, "app/(user)/exams/[id]/_components/ExamInstructions.tsx"),
    "utf8",
  );

  it("le stepper admin suit le nombre réel de parties (4 parties OPEN possibles)", () => {
    expect(examForm).toContain("const partCount = formData.parts.length");
    expect(examForm).toContain("...formData.parts.map((part, index) => ({");
    expect(examForm).toContain("stepToValidate <= partCount");
    expect(examForm).toContain("index <= partCount");
    expect(examForm).toContain("step === partCount + 1");
    expect(examForm).not.toContain("step >= 1 && step <= 3");
  });

  it("les consignes candidat affichent les titres A–D et ne parlent pas d'une étude de cas inexistante", () => {
    expect(instructions).toContain("const hasParts = parts.length > 0");
    expect(instructions).toContain("Partie {part.order} — {part.title}");
    expect(instructions).toContain("const hasCaseStudy = hasParts");
    expect(instructions).toContain("{hasCaseStudy && (");
  });

  it("les consignes décrivent le déroulé sans inventer de surveillance", () => {
    expect(instructions).toContain("Comment l&apos;épreuve se déroule");
    expect(instructions).toContain("Soumettez votre copie");
    expect(instructions).toContain("Démarrer l&apos;épreuve");
    expect(instructions).not.toContain("surveillée");
    expect(instructions).not.toContain("tentative de fraude");
    expect(instructions).not.toContain("text-xs");
  });
});

describe("résultats — libellés A–D et masquage des notes par partie", () => {
  const resultsListApi = readFileSync(join(root, "app/api/user/results/route.ts"), "utf8");
  const resultsDetailApi = readFileSync(join(root, "app/api/user/results/[id]/route.ts"), "utf8");
  const resultsListPage = readFileSync(join(root, "app/(user)/results/page.tsx"), "utf8");
  const resultsDetailPage = readFileSync(join(root, "app/(user)/results/[id]/page.tsx"), "utf8");
  const userExamResults = readFileSync(join(root, "components/exams/user-exam-results.tsx"), "utf8");

  it("les routes user exposent partScores uniquement quand showResults=true", () => {
    for (const source of [resultsListApi, resultsDetailApi]) {
      expect(source).toContain("readPartScores");
      expect(source).toContain("partScores: gradesVisible");
      expect(source).toContain("order: part.order");
    }
    expect(resultsDetailApi).toContain("answers: gradesVisible");
  });

  it("les pages candidat affichent le titre des parties réelles", () => {
    for (const source of [resultsListPage, resultsDetailPage]) {
      expect(source).toContain("partScores.length > 0");
      expect(source).toContain("`Partie ${part.order} — ${part.title}`");
    }
  });

  it("la mini-correction admin n'envoie que les notes réellement saisies (sentinelle null préservée)", () => {
    // Ancien comportement : `partScores: gradingData.parts` envoyait un `null`
    // pour chaque partie non notée, transformé en 0 par la route de correction.
    expect(userExamResults).not.toContain("partScores: gradingData.parts");
    expect(userExamResults).toContain("const enteredParts: Record<string, number> = {};");
    expect(userExamResults).toContain("if (value !== null) enteredParts[order] = value;");
    expect(userExamResults).toContain("? { partScores: enteredParts }");
    expect(userExamResults).toContain("byPart[String(part.order)] = part.score ?? null;");
    // Les notes legacy absentes restent absentes du payload.
    expect(userExamResults).toContain("if (gradingData.p1 !== null) legacyScores.part1Score = gradingData.p1;");
    expect(userExamResults).toContain("if (gradingData.p2 !== null) legacyScores.part2Score = gradingData.p2;");
    expect(userExamResults).toContain("if (gradingData.p3 !== null) legacyScores.part3Score = gradingData.p3;");
    expect(userExamResults).toContain("realParts.length > 0");
    expect(userExamResults).toContain("Partie {part.order} — {part.title}");
  });
});

describe("issue #481 — consultation intégrale des réponses ouvertes", () => {
  const detailRoute = readFileSync(
    join(root, "app/api/admin/submissions/[id]/route.ts"),
    "utf8",
  );
  const scoring = readFileSync(join(root, "lib/exams/scoring.ts"), "utf8");

  it("renvoie parties, questions et options dans l'ordre de l'épreuve", () => {
    expect(detailRoute).toContain("orderBy: { order: 'asc' }");
    expect(detailRoute).toContain("canViewGradingKeys: true");
    // Projection explicite : pas de spread de la session complète.
    expect(detailRoute).not.toContain("...submission,");
  });

  it("conserve paragraphes, accents et caractères spéciaux sans troncature", () => {
    expect(page).toContain("function describeAnswer(");
    expect(page).toContain("whitespace-pre-wrap break-words");
    expect(page).not.toContain("line-clamp");
    expect(page).not.toContain("truncate");
  });

  it("distingue réponse absente, vide et fournie", () => {
    expect(page).toContain("answerStateLabel(state, required)");
    expect(page).toContain('"Réponse fournie"');
    expect(page).toContain('"Réponse vide (facultative)"');
    expect(page).toContain('"Réponse absente (obligatoire)"');
  });

  it("réserve corrigé type et consignes aux rôles autorisés", () => {
    expect(page).toContain("canViewGradingKeys && (question.modelAnswer || question.gradingNotes)");
    expect(detailRoute).toContain(
      "Les corrigés type / consignes de notation ne sont renvoyés qu'ici",
    );
    // La route candidat lit les champs internes côté serveur (construction
    // du corrigé), mais ne les expose qu'après publication explicite DE CETTE
    // copie (`resultsPublishedAt`) — jamais sur le seul `showResults`.
    const resultsDetail = readFileSync(
      join(root, "app/api/user/results/[id]/route.ts"),
      "utf8",
    );
    expect(resultsDetail).toContain("resultsPublishedForSession");
    expect(resultsDetail).toContain("resultsPublishedAt != null");
  });

  it("identifie la partie 1 comme correction manuelle", () => {
    expect(page).toContain("Partie 1 — correction manuelle");
    expect(page).toContain("exam.part1AutoGrade === false");
  });

  it("valide borne et finitude des notes par partie côté serveur", () => {
    expect(scoring).toContain("Number.isFinite(score)");
    expect(scoring).toContain("score < 0");
    expect(correctRoute).toContain("finalize: z.boolean().optional()");
    expect(correctRoute).toContain("Une note doit être un nombre fini");
  });

  it("exige toutes les parties notées avant GRADED et permet un brouillon", () => {
    expect(correctRoute).toContain("findUnscoredRequiredParts(parts, effectivePartScores)");
    expect(correctRoute).toContain("const isDraft = !isFinal && submission.status !== 'GRADED'");
    expect(correctRoute).toContain("draftAnswers._draftLegacyScores");
    expect(correctRoute).toContain("delete updatedAnswers._draftLegacyScores");
    expect(page).toContain("Enregistrer le brouillon");
    expect(page).toContain("finalize: finalize,");
  });

  it("journalise correcteur, notes et validation finale", () => {
    expect(correctRoute).toContain("correctorId: adminUser.id");
    expect(correctRoute).toContain("finalized: true");
    expect(correctRoute).toContain("validatedAt: updatedSubmission.gradedAt.toISOString()");
  });
});
