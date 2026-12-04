import { describe, expect, it } from "vitest";
import { isGradesVisible } from "../../../lib/exams/grades-visibility";

describe("isGradesVisible — publication par copie", () => {
  it("corrigé + publication globale : visible", () => {
    expect(isGradesVisible("GRADED", true)).toBe(true);
    expect(isGradesVisible("COMPLETED", false)).toBe(false);
  });

  it("corrigé + publication de la copie : visible même si l'examen masque", () => {
    expect(isGradesVisible("GRADED", false, new Date("2026-12-03T10:00:00Z"))).toBe(true);
    expect(isGradesVisible("COMPLETED", false, "2026-12-03T10:00:00Z")).toBe(true);
  });

  it("corrigé sans publication : masqué", () => {
    expect(isGradesVisible("GRADED", false, null)).toBe(false);
    expect(isGradesVisible("COMPLETED", false)).toBe(false);
  });

  it("une publication ne contourne pas la délibération", () => {
    expect(isGradesVisible("PENDING_REVIEW", true, "2026-12-03T10:00:00Z")).toBe(false);
    expect(isGradesVisible("ARCHIVED", true, "2026-12-03T10:00:00Z")).toBe(false);
  });
});
