/** Vague 2 — matrice de statuts partagée (2.2). */
import { describe, it, expect } from "vitest";
import {
  canStart,
  canSubmit,
  canGrade,
  canDraft,
  isSessionTerminal,
} from "@/lib/exams/session-status";
import { isGradesVisible } from "@/lib/exams/grades-visibility";

describe("matrice des statuts de session", () => {
  const open = ["IN_PROGRESS", "PENDING"];

  it.each(open)("%s est démarrable, soumettable et brouillonnable", (status) => {
    expect(canStart(status)).toBe(true);
    expect(canSubmit(status)).toBe(true);
    expect(canDraft(status)).toBe(true);
    expect(canGrade(status)).toBe(false);
    expect(isSessionTerminal(status)).toBe(false);
  });

  it.each(["PENDING_REVIEW", "COMPLETED", "GRADED"])(
    "%s est seulement corrigeable",
    (status) => {
      expect(canGrade(status)).toBe(true);
      expect(canStart(status)).toBe(false);
      expect(canSubmit(status)).toBe(false);
      expect(canDraft(status)).toBe(false);
      expect(isSessionTerminal(status)).toBe(false);
    },
  );

  it.each(["ARCHIVED", "EXPIRED"])("%s est terminal (F14)", (status) => {
    expect(isSessionTerminal(status)).toBe(true);
    expect(canStart(status)).toBe(false);
    expect(canSubmit(status)).toBe(false);
    expect(canDraft(status)).toBe(false);
    expect(canGrade(status)).toBe(false);
  });

  it.each([null, undefined, "", "UNKNOWN"])(
    "une valeur absente ou inconnue (%s) n'autorise aucune action",
    (status) => {
      expect(canStart(status)).toBe(false);
      expect(canSubmit(status)).toBe(false);
      expect(canDraft(status)).toBe(false);
      expect(canGrade(status)).toBe(false);
      expect(isSessionTerminal(status)).toBe(false);
    },
  );
});

describe("isGradesVisible (2.4)", () => {
  it.each(["COMPLETED", "GRADED"])(
    "%s publie les notes uniquement si showResults est vrai",
    (status) => {
      expect(isGradesVisible(status, true)).toBe(true);
      expect(isGradesVisible(status, false)).toBe(false);
      expect(isGradesVisible(status, null)).toBe(false);
    },
  );

  it("PENDING_REVIEW ne publie rien même avec showResults=true", () => {
    expect(isGradesVisible("PENDING_REVIEW", true)).toBe(false);
    expect(isGradesVisible("IN_PROGRESS", true)).toBe(false);
    expect(isGradesVisible("ARCHIVED", true)).toBe(false);
    expect(isGradesVisible("EXPIRED", true)).toBe(false);
  });

  it("showResults doit être strictement true (pas 1 ni 'true')", () => {
    expect(isGradesVisible("GRADED", 1 as unknown as boolean)).toBe(false);
    expect(isGradesVisible("GRADED", "true" as unknown as boolean)).toBe(false);
  });
});
