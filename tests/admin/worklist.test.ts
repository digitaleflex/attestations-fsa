import { describe, it, expect } from "vitest";
import {
  ageInHours,
  isOverdue,
  formatAge,
  sortOldestFirst,
  countOverdue,
  OVERDUE_AFTER_HOURS,
  type WorkItem,
} from "@/lib/admin/worklist";

const now = new Date("2026-11-28T12:00:00Z");
const hoursAgo = (h: number) => new Date(now.getTime() - h * 3_600_000);

describe("worklist", () => {
  it("calcule l'âge en heures entières, jamais négatif", () => {
    expect(ageInHours(hoursAgo(5.9), now)).toBe(5);
    expect(ageInHours(new Date(now.getTime() + 3_600_000), now)).toBe(0);
  });

  it("signale en retard à partir du seuil exact", () => {
    expect(isOverdue(hoursAgo(OVERDUE_AFTER_HOURS - 1), now)).toBe(false);
    expect(isOverdue(hoursAgo(OVERDUE_AFTER_HOURS), now)).toBe(true);
  });

  it("formate l'ancienneté", () => {
    expect(formatAge(hoursAgo(0.2), now)).toBe("à l'instant");
    expect(formatAge(hoursAgo(5), now)).toBe("il y a 5 h");
    expect(formatAge(hoursAgo(23), now)).toBe("il y a 23 h");
    expect(formatAge(hoursAgo(24), now)).toBe("il y a 1 j");
    expect(formatAge(hoursAgo(80), now)).toBe("il y a 3 j");
  });

  it("trie du plus ancien au plus récent sans muter l'entrée", () => {
    const items = [{ since: hoursAgo(1) }, { since: hoursAgo(9) }, { since: hoursAgo(4) }];
    const sorted = sortOldestFirst(items);
    expect(sorted.map((i) => ageInHours(i.since, now))).toEqual([9, 4, 1]);
    expect(items[0]).toBe(items[0]);
    expect(ageInHours(items[0].since, now)).toBe(1);
  });

  it("compte les éléments en retard", () => {
    const mk = (h: number): WorkItem => ({ id: String(h), title: "t", since: hoursAgo(h), href: "/x" });
    expect(countOverdue([mk(1), mk(49), mk(100)], now)).toBe(2);
  });
});
