import { describe, expect, it } from "vitest";
import { visibleScorePercent } from "../../../lib/candidate/score";

describe("visibleScorePercent — cartes d'examens candidat", () => {
  it("renvoie null pour une note masquée (showResults=false)", () => {
    // C'est exactement la forme renvoyée par /api/user/exams pour le blanc :
    // `score` et `finalScore` sont null, mais le barème reste public.
    expect(
      visibleScorePercent({ score: null, maxScore: 20, finalScore: null }),
    ).toBeNull();
  });

  it("ne confond pas une note absente avec un zéro", () => {
    expect(
      visibleScorePercent({ score: null, maxScore: 0, finalScore: null }),
    ).toBeNull();
  });

  it("utilise finalScore (déjà en pourcentage) quand il est publié", () => {
    expect(
      visibleScorePercent({ score: 18, maxScore: 20, finalScore: 90 }),
    ).toBe(90);
  });

  it("recalcule le pourcentage depuis le barème figé en repli", () => {
    expect(
      visibleScorePercent({ score: 17, maxScore: 20, finalScore: null }),
    ).toBe(85);
  });

  it("renvoie null si le barème est invalide", () => {
    expect(
      visibleScorePercent({ score: 0, maxScore: 0, finalScore: null }),
    ).toBeNull();
  });
});
