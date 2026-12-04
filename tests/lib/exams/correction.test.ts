import { describe, expect, it } from "vitest";
import { buildCorrection } from "../../../lib/exams/correction";

const parts = [
  {
    title: "Partie B : ration",
    type: "OPEN",
    questions: [
      { id: "q1", text: "Ration quotidienne ?", points: 2, order: 1, modelAnswer: "20,79 kg/j", gradingNotes: "1 pt formule + 1 pt calcul" },
    ],
  },
  {
    title: "Partie A : QCM",
    type: "QCM",
    questions: [
      {
        id: "q2",
        text: "Choix",
        points: 1,
        order: 1,
        modelAnswer: null,
        gradingNotes: null,
        options: [
          { id: "o1", text: "A", isCorrect: true, feedback: "Bonne réponse" },
          { id: "o2", text: "B", isCorrect: false, feedback: "Mauvaise réponse" },
        ],
      },
    ],
  },
];

describe("buildCorrection — corrigé candidat après publication", () => {
  it("ne renvoie rien tant que les notes sont masquées", () => {
    expect(buildCorrection(parts, { q1: "18 kg" }, false)).toEqual([]);
  });

  it("résout la réponse attendue du corrigé type", () => {
    const [entry] = buildCorrection(parts, { q1: "18 kg" }, true);
    expect(entry.answer).toEqual(["18 kg"]);
    expect(entry.expected).toBe("20,79 kg/j");
    expect(entry.gradingNotes).toBe("1 pt formule + 1 pt calcul");
  });

  it("traduit les identifiants d'options en libellés", () => {
    const entry = buildCorrection(parts, { q2: ["o2"] }, true)[1];
    expect(entry.answer).toEqual(["B"]);
    expect(entry.expected).toBe("A");
    expect(entry.options.map((o) => o.feedback)).toEqual([
      "Bonne réponse",
      "Mauvaise réponse",
    ]);
  });

  it("reprend la réponse legacy de partie quand la clé par question manque", () => {
    const entry = buildCorrection(parts, { part2: "20,8 kg/j" }, true)[0];
    expect(entry.answer).toEqual(["20,8 kg/j"]);
  });

  it("ne renvoie jamais le champ privé observations", () => {
    const entry = buildCorrection(parts, { q1: "x", observations: "privé" }, true)[0];
    expect(JSON.stringify(entry)).not.toContain("observations");
    expect(JSON.stringify(entry)).not.toContain("privé");
  });
});
