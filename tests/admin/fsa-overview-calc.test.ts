import { describe, it, expect } from "vitest";
import { buildFunnel, nextScheduledRun, percentOf, reminderProgress, sealHealth } from "@/lib/admin/fsa-overview-calc";

describe("nextScheduledRun", () => {
  it("avant 08:00 UTC : le jour même", () => {
    expect(nextScheduledRun(new Date("2026-11-29T07:59:59Z")).toISOString()).toBe("2026-11-29T08:00:00.000Z");
  });
  it("à 08:00 pile ou après : le lendemain (strictement dans le futur)", () => {
    expect(nextScheduledRun(new Date("2026-11-29T08:00:00Z")).toISOString()).toBe("2026-11-30T08:00:00.000Z");
    expect(nextScheduledRun(new Date("2026-11-29T23:30:00Z")).toISOString()).toBe("2026-11-30T08:00:00.000Z");
  });
  it("passe correctement la fin de mois et d'année", () => {
    expect(nextScheduledRun(new Date("2026-12-31T20:00:00Z")).toISOString()).toBe("2027-01-01T08:00:00.000Z");
  });
});

describe("percentOf", () => {
  it("arrondit et borne", () => {
    expect(percentOf(1, 3)).toBe(33);
    expect(percentOf(2, 3)).toBe(67);
    expect(percentOf(5, 3)).toBe(100);
    expect(percentOf(-1, 3)).toBe(0);
  });
  it("0 si le total est nul ou si un comptage est inconnu (jamais NaN)", () => {
    expect(percentOf(3, 0)).toBe(0);
    expect(percentOf(null, 10)).toBe(0);
    expect(percentOf(3, null)).toBe(0);
  });
});

describe("buildFunnel", () => {
  it("5 étapes, pourcentages relatifs au total des candidats", () => {
    const steps = buildFunnel({ candidates: 20, verified: 15, withCode: 10, codeSent: 5, codeUsed: 2 });
    expect(steps.map((s) => s.key)).toEqual(["candidates", "verified", "withCode", "codeSent", "codeUsed"]);
    expect(steps.map((s) => s.percent)).toEqual([100, 75, 50, 25, 10]);
  });
  it("un comptage inconnu reste null (pas un faux zéro) avec 0 % de barre", () => {
    const steps = buildFunnel({ candidates: 10, verified: null, withCode: 4, codeSent: null, codeUsed: 0 });
    expect(steps[1]).toMatchObject({ count: null, percent: 0 });
    expect(steps[4]).toMatchObject({ count: 0, percent: 0 });
  });
  it("total inconnu : aucune barre, pas de division", () => {
    const steps = buildFunnel({ candidates: null, verified: 3, withCode: 3, codeSent: 3, codeUsed: 3 });
    expect(steps.every((s) => s.percent === 0)).toBe(true);
  });
});

describe("reminderProgress / sealHealth", () => {
  it("plafonne l'affichage au maximum", () => {
    expect(reminderProgress(2, 6)).toBe("2 / 6");
    expect(reminderProgress(9, 6)).toBe("6 / 6");
    expect(reminderProgress(1, 0)).toBe("–");
  });
  it("état des sceaux", () => {
    expect(sealHealth({ available: false, checked: 0, mismatching: 0 })).toBe("unavailable");
    expect(sealHealth({ available: true, checked: 0, mismatching: 0 })).toBe("empty");
    expect(sealHealth({ available: true, checked: 5, mismatching: 0 })).toBe("ok");
    expect(sealHealth({ available: true, checked: 5, mismatching: 2 })).toBe("attention");
  });
});
