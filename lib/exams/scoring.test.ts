import { describe, it, expect } from "vitest";
import {
  round2,
  isCorrected,
  resolveExamMax,
  resolveExamMaxFromParts,
  computePart1Score,
  computeFinalScore,
  isPassed,
  resolveMention,
  readPartScores,
  withPartScores,
  aggregatePartScores,
  validatePartScores,
  resolvePartGradingMode,
  autoGradableParts,
  requiresManualGrading,
} from "./scoring";

describe("scoring.round2", () => {
  it("arrondit à 2 décimales", () => {
    expect(round2(2.345)).toBe(2.35);
    expect(round2(1.2345)).toBe(1.23);
    expect(round2(10)).toBe(10);
  });

  it("renvoie 0 pour une valeur non finie", () => {
    expect(round2(Number.NaN)).toBe(0);
    expect(round2(Number.POSITIVE_INFINITY)).toBe(0);
  });
});

describe("scoring.isCorrected", () => {
  it("vrai uniquement pour COMPLETED ou GRADED", () => {
    expect(isCorrected("COMPLETED")).toBe(true);
    expect(isCorrected("GRADED")).toBe(true);
  });

  it("faux pour les autres statuts / valeurs absentes", () => {
    expect(isCorrected("IN_PROGRESS")).toBe(false);
    expect(isCorrected("PENDING_REVIEW")).toBe(false);
    expect(isCorrected(null)).toBe(false);
    expect(isCorrected(undefined)).toBe(false);
  });
});

describe("scoring.resolveExamMax", () => {
  it("somme les points des parties activées", () => {
    expect(
      resolveExamMax({ part1Points: 20, part2Points: 30, part3Points: 50 }),
    ).toBe(100);
  });

  it("ignore une partie explicitement désactivée", () => {
    expect(
      resolveExamMax({ part1Enabled: false, part1Points: 20, part2Points: 30 }),
    ).toBe(30);
  });

  it("retombe sur totalPoints si la somme est nulle", () => {
    expect(resolveExamMax({ totalPoints: 80 })).toBe(80);
  });

  it("retombe sur 100 par défaut", () => {
    expect(resolveExamMax({})).toBe(100);
  });
});

describe("scoring.resolveExamMaxFromParts", () => {
  it("somme les points des ExamPart réels (parties multiples)", () => {
    expect(
      resolveExamMaxFromParts([{ points: 20 }, { points: 30 }, { points: 50 }]),
    ).toBe(100);
  });

  it("reste identique quelle que soit la structure (2 QCM + 1 OPEN)", () => {
    // 2 parties QCM (20+30) + 1 OPEN (50) : le max doit être 100,
    // pas 70 (20+50) comme avec les champs legacy partNPoints.
    expect(
      resolveExamMaxFromParts([{ points: 20 }, { points: 30 }, { points: 50 }]),
    ).toBe(100);
  });

  it("retombe sur resolveExamMax si aucune partie", () => {
    expect(
      resolveExamMaxFromParts([], { part1Points: 20, part2Points: 30 }),
    ).toBe(50);
    expect(resolveExamMaxFromParts(null, { totalPoints: 80 })).toBe(80);
    expect(resolveExamMaxFromParts(undefined, undefined)).toBe(100);
  });
});

describe("scoring.computePart1Score", () => {
  it("proportionne les points au nombre de bonnes réponses", () => {
    expect(computePart1Score(5, 10, 20)).toBe(10);
  });

  it("plafonne au nombre total de questions", () => {
    expect(computePart1Score(15, 10, 20)).toBe(20);
  });

  it("plancher à 0 (pas de score négatif)", () => {
    expect(computePart1Score(-3, 10, 20)).toBe(0);
  });

  it("0 si aucune question ou aucun point disponible", () => {
    expect(computePart1Score(5, 0, 20)).toBe(0);
    expect(computePart1Score(5, 10, 0)).toBe(0);
  });
});

describe("scoring.computeFinalScore", () => {
  it("convertit un score brut en pourcentage 0..100", () => {
    expect(computeFinalScore(50, 100)).toBe(50);
    expect(computeFinalScore(13, 20)).toBe(65);
  });

  it("0 si le maximum est <= 0", () => {
    expect(computeFinalScore(10, 0)).toBe(0);
  });
});

describe("scoring.isPassed", () => {
  it("seuil par défaut de 65 %", () => {
    expect(isPassed(65, null)).toBe(true);
    expect(isPassed(64.9, undefined)).toBe(false);
  });

  it("respecte un seuil personnalisé", () => {
    expect(isPassed(70, 80)).toBe(false);
    expect(isPassed(80, 80)).toBe(true);
  });
});

describe("scoring.resolveMention", () => {
  it("90+ → EXCELLENCE", () => {
    expect(resolveMention(90)).toBe("EXCELLENCE");
    expect(resolveMention(100)).toBe("EXCELLENCE");
  });

  it("80-89 → TRES_BIEN", () => {
    expect(resolveMention(80)).toBe("TRES_BIEN");
    expect(resolveMention(89.9)).toBe("TRES_BIEN");
  });

  it("70-79 → BIEN", () => {
    expect(resolveMention(70)).toBe("BIEN");
    expect(resolveMention(79.9)).toBe("BIEN");
  });

  it("65-69 → ASSEZ_BIEN", () => {
    expect(resolveMention(65)).toBe("ASSEZ_BIEN");
    expect(resolveMention(69.9)).toBe("ASSEZ_BIEN");
  });

  it("< 65 → PASSABLE", () => {
    expect(resolveMention(64.9)).toBe("PASSABLE");
    expect(resolveMention(0)).toBe("PASSABLE");
  });
});

describe("scoring — notes par partie réelle (A–D)", () => {
  const parts = [
    { order: 1, type: "OPEN", points: 6, title: "A" },
    { order: 2, type: "OPEN", points: 6, title: "B" },
    { order: 3, type: "OPEN", points: 5, title: "C" },
    { order: 4, type: "OPEN", points: 3, title: "D" },
  ];

  it("lit/écrit _partScores sans toucher aux autres clés de answers", () => {
    const answers = withPartScores({ "question-1": "réponse" }, { "1": 5, "2": 4 });
    expect(answers).toEqual({
      "question-1": "réponse",
      _partScores: { "1": 5, "2": 4 },
    });
    expect(readPartScores(answers)).toEqual({ "1": 5, "2": 4 });
    expect(readPartScores({})).toBeNull();
    expect(readPartScores({ _partScores: { "1": "5" } })).toBeNull();
  });

  it("agrège les 4 parties OPEN dans part2 (et laisse part1/part3 nulles)", () => {
    expect(aggregatePartScores(parts, { "1": 5, "2": 4, "3": 3, "4": 2 })).toEqual({
      part1: null,
      part2: 14,
      part3: null,
    });
  });

  it("borne chaque note au barème de sa partie", () => {
    expect(validatePartScores(parts, { "2": 6 })).toBeNull();
    expect(validatePartScores(parts, { "2": 7 })).toMatch(/ne peut pas dépasser 6/);
    expect(validatePartScores(parts, { "9": 1 })).toMatch(/Partie 9 inconnue/);
  });

  it("un ordre dupliqué ne compte pas deux fois la même note", () => {
    const broken = [...parts, { order: 1, type: "OPEN", points: 6, title: "A bis" }];
    expect(validatePartScores(broken, { "1": 5 })).toMatch(/dupliqué/);
    expect(aggregatePartScores(broken, { "1": 5 })).toEqual({
      part1: null,
      part2: 5,
      part3: null,
    });
  });
});

describe("#480 — mode de correction dérivé de la configuration serveur", () => {
  it("une partie OPEN est TOUJOURS manuelle, quel que soit part1AutoGrade", () => {
    expect(resolvePartGradingMode({ type: "OPEN" }, { part1AutoGrade: true })).toBe("MANUAL");
    expect(resolvePartGradingMode({ type: "OPEN" }, { part1AutoGrade: false })).toBe("MANUAL");
    expect(resolvePartGradingMode({ type: "OPEN" })).toBe("MANUAL");
    expect(resolvePartGradingMode({ type: "CASE_STUDY" }, { part1AutoGrade: true })).toBe("MANUAL");
  });

  it("un QCM n'est auto que sans désactivation explicite", () => {
    expect(resolvePartGradingMode({ type: "QCM" })).toBe("AUTO");
    expect(resolvePartGradingMode({ type: "QCM" }, { part1AutoGrade: true })).toBe("AUTO");
    expect(resolvePartGradingMode({ type: "QCM" }, { part1AutoGrade: false })).toBe("MANUAL");
    expect(resolvePartGradingMode({ type: "AUTRE" })).toBe("MANUAL");
    expect(resolvePartGradingMode(null)).toBe("MANUAL");
  });

  it("autoGradableParts exclut OPEN, CASE_STUDY et QCM désactivé", () => {
    const parts = [
      { id: "p1", order: 1, type: "OPEN" },
      { id: "p2", order: 2, type: "QCM" },
      { id: "p3", order: 3, type: "CASE_STUDY" },
    ];
    expect(autoGradableParts(parts, { part1AutoGrade: true }).map((p) => p.id)).toEqual(["p2"]);
    expect(
      autoGradableParts(parts, { part1AutoGrade: false }).map((p) => p.id),
    ).toEqual([]);
  });

  it("requiresManualGrading détecte la partie ouverte même sans défaut implicite", () => {
    const openFirst = [{ id: "p1", order: 1, type: "OPEN" }];
    expect(requiresManualGrading(openFirst, { part1AutoGrade: true })).toBe(true);
    expect(requiresManualGrading(openFirst)).toBe(true);
    expect(requiresManualGrading([{ id: "p1", type: "QCM" }])).toBe(false);
    expect(
      requiresManualGrading([{ id: "p1", type: "QCM" }], { part1AutoGrade: false }),
    ).toBe(true);
    expect(requiresManualGrading([])).toBe(false);
  });
});
