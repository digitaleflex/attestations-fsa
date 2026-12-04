import { describe, it, expect } from "vitest";
import {
  expectedKeys,
  expectedKeysForPart,
  findMissingRequired,
  isAnsweredValue,
  missingRequiredPoints,
} from "@/lib/exams/completeness";

const qcmPart = {
  id: "part-1",
  type: "QCM",
  questions: [
    { id: "q1", isRequired: true, points: 2 },
    { id: "q2", isRequired: false, points: 3 },
    { id: "q3", points: 4 },
  ],
};

describe("isAnsweredValue", () => {
  it("ignore les chaînes vides et les espaces", () => {
    expect(isAnsweredValue("")).toBe(false);
    expect(isAnsweredValue("   ")).toBe(false);
    expect(isAnsweredValue("abc")).toBe(true);
    expect(isAnsweredValue(["a"])).toBe(true);
    expect(isAnsweredValue([])).toBe(false);
    expect(isAnsweredValue(null)).toBe(false);
    expect(isAnsweredValue(undefined)).toBe(false);
  });
});

describe("expectedKeysForPart", () => {
  it("mappe une question par clé avec required par défaut", () => {
    const keys = expectedKeysForPart(qcmPart);
    expect(keys.map((k) => k.key)).toEqual(["q1", "q2", "q3"]);
    expect(keys.map((k) => k.number)).toEqual([1, 2, 3]);
    expect(keys.map((k) => k.required)).toEqual([true, false, true]);
  });
  it("clé legacy part3 pour une étude de cas sans question", () => {
    expect(expectedKeysForPart({ id: "p", type: "CASE_STUDY", questions: [] })).toEqual([
      { key: "part3", partId: "p", number: 1, questionId: null, required: true, points: 0 },
    ]);
  });
  it("clé legacy part2 pour des ouvertes sans question", () => {
    expect(expectedKeysForPart({ id: "p", type: "OPEN", questions: [] })[0]?.key).toBe("part2");
  });
  it("partie sans liste de questions : aucune clé exigée", () => {
    expect(expectedKeysForPart({ id: "p", type: "QCM" } as never)).toEqual([]);
    expect(findMissingRequired([{ id: "p", type: "QCM" } as never], {})).toEqual([]);
  });
});

describe("findMissingRequired", () => {
  it("copie complète : rien ne manque", () => {
    expect(findMissingRequired([qcmPart], { q1: "a", q2: "", q3: "b" })).toEqual([]);
  });
  it("une obligatoire manquante est détectée avec sa position", () => {
    const missing = findMissingRequired([qcmPart], { q1: "", q3: "  " });
    expect(missing.map((m) => m.key)).toEqual(["q1", "q3"]);
    expect(missing[0]).toMatchObject({ partIndex: 0, number: 1, required: true });
  });
  it("plusieurs obligatoires manquantes sur plusieurs parties", () => {
    const part2 = { id: "part-2", type: "OPEN", questions: [{ id: "q4", isRequired: true }] };
    const missing = findMissingRequired([qcmPart, part2], {});
    expect(missing.map((m) => m.key)).toEqual(["q1", "q3", "q4"]);
    expect(missing[2]).toMatchObject({ partIndex: 1, number: 1 });
  });
  it("facultatives seules manquantes : soumission autorisée", () => {
    const missing = findMissingRequired([qcmPart], { q1: "a", q3: "b" });
    expect(missing).toEqual([]);
  });
  it("points en jeu des manquantes", () => {
    const missing = findMissingRequired([qcmPart], {});
    expect(missingRequiredPoints(missing)).toBe(6);
  });
});

describe("#480 — clés autorisées (appartenance à l'examen)", () => {
  it("expectedKeys réunit les questions réelles et les clés legacy", () => {
    const openLegacy = { id: "part-open", type: "OPEN", questions: [] };
    const caseLegacy = { id: "part-case", type: "CASE_STUDY", questions: [] };
    expect(expectedKeys([qcmPart, openLegacy, caseLegacy]).map((k) => k.key)).toEqual([
      "q1",
      "q2",
      "q3",
      "part2",
      "part3",
    ]);
  });

  it("une clé legacy n'est pas autorisée si la partie a de vraies questions", () => {
    const openWithQuestions = {
      id: "part-open",
      type: "OPEN",
      questions: [{ id: "q-open", isRequired: true }],
    };
    expect(expectedKeys([openWithQuestions]).map((k) => k.key)).toEqual(["q-open"]);
  });
});
