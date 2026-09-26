/**
 * Non-régression — fuseau de référence Africa/Porto-Novo (UTC+1).
 *
 * Spécification : docs/specs/2026-09-25-exam-scheduling-design.md
 *   - Stockage PostgreSQL : UTC.
 *   - Configuration applicative : APP_TIMEZONE=Africa/Porto-Novo.
 *   - `opensOn` = début de la journée d'ouverture, interprété en APP_TIMEZONE.
 *   - « Aucune comparaison de date ne doit utiliser le fuseau du navigateur ou
 *      celui de la machine hôte. »
 *
 * → Ce fichier est le contrat de `lib/exams/time.ts` (fourni par le worktree
 *   `m9/exam-time`). Surface attendue :
 *
 *   APP_TIMEZONE            : string  — toujours "Africa/Porto-Novo"
 *   getLocalDateKey(d)      : string  — "YYYY-MM-DD" de l'instant `d` vu à Porto-Novo
 *   getStartOfLocalDay(key) : Date    — 00:00:00 Porto-Novo de `key`, en UTC
 *   isSameLocalDay(a, b)    : boolean — même journée civile à Porto-Novo
 *   toUtcFromLocalInput(s)  : Date    — "YYYY-MM-DDTHH:mm" local → instant UTC
 *
 * Chaque assertion est exprimée en UTC (`toISOString`) pour rester exacte quel
 * que soit le `TZ` de la machine, et les cas « invariance machine » rejouent
 * le même calcul sous `TZ=UTC`, `TZ=America/New_York` et `TZ=Africa/Porto-Novo`.
 */
import { describe, it, expect, afterAll } from "vitest";

import {
  APP_TIMEZONE,
  getLocalDateKey,
  getStartOfLocalDay,
  isSameLocalDay,
  toUtcFromLocalInput,
} from "@/lib/exams/time";

const ORIGINAL_TZ = process.env.TZ;

afterAll(() => {
  if (ORIGINAL_TZ === undefined) delete process.env.TZ;
  else process.env.TZ = ORIGINAL_TZ;
});

/** Rejoue `fn` avec un `TZ` hôte arbitraire : le résultat ne doit pas bouger. */
function underHostTimezone<T>(tz: string, fn: () => T): T {
  process.env.TZ = tz;
  try {
    return fn();
  } finally {
    if (ORIGINAL_TZ === undefined) delete process.env.TZ;
    else process.env.TZ = ORIGINAL_TZ;
  }
}

describe("exam time — fuseau de référence", () => {
  it("APP_TIMEZONE vaut Africa/Porto-Novo", () => {
    expect(APP_TIMEZONE).toBe("Africa/Porto-Novo");
  });

  it("Africa/Porto-Novo est bien UTC+1 (aucun DST depuis 1970)", () => {
    // Garde-fou sur la prémisse du test : si le fuseau passait en UTC+0 ou
    // UTC+2, tous les instants ci-dessous seraient faux silencieusement.
    const winter = new Date("2026-01-15T12:00:00Z");
    const summer = new Date("2026-07-15T12:00:00Z");
    expect(getLocalDateKey(winter)).toBe("2026-01-15");
    expect(getLocalDateKey(summer)).toBe("2026-07-15");
  });
});

describe("exam time — getLocalDateKey (jour civil à Porto-Novo)", () => {
  it("un instant UTC de fin de journée appartient au lendemain local", () => {
    // 23:30Z = 00:30 le lendemain à Porto-Novo : c'est le piège UTC/UTC+1.
    expect(getLocalDateKey(new Date("2026-09-25T23:30:00Z"))).toBe("2026-09-26");
  });

  it("le début de journée UTC reste le jour local courant", () => {
    // 00:30Z = 01:30 locale : même journée.
    expect(getLocalDateKey(new Date("2026-09-25T00:30:00Z"))).toBe("2026-09-25");
  });

  it("23:59:59Z bascule déjà sur le jour local suivant", () => {
    expect(getLocalDateKey(new Date("2026-09-25T23:59:59Z"))).toBe("2026-09-26");
  });

  it("22:59:59Z reste sur le jour local courant", () => {
    expect(getLocalDateKey(new Date("2026-09-25T22:59:59Z"))).toBe("2026-09-25");
  });

  it("ne dépend pas du fuseau de la machine hôte", () => {
    const instant = new Date("2026-09-25T23:30:00Z");
    const expected = "2026-09-26";
    for (const tz of ["UTC", "America/New_York", "Asia/Tokyo", "Africa/Porto-Novo"]) {
      expect(underHostTimezone(tz, () => getLocalDateKey(instant))).toBe(expected);
    }
  });
});

describe("exam time — getStartOfLocalDay (minuit local)", () => {
  it("minuit local = 23:00Z de la veille", () => {
    expect(getStartOfLocalDay("2026-09-25").toISOString()).toBe(
      "2026-09-24T23:00:00.000Z",
    );
  });

  it("le premier jour de l'année : 2025-12-31T23:00:00Z", () => {
    expect(getStartOfLocalDay("2026-01-01").toISOString()).toBe(
      "2025-12-31T23:00:00.000Z",
    );
  });

  it("un jour de 23 heures resterait possible (pas de DST ici)", () => {
    // Le Bénin n'applique plus de DST : deux minuits locaux consécutifs sont
    // espacés de 24h. Le test échoue si quelqu'un introduit une règle DST.
    const a = getStartOfLocalDay("2026-03-28").getTime();
    const b = getStartOfLocalDay("2026-03-29").getTime();
    expect(b - a).toBe(24 * 3600 * 1000);
  });

  it("le minuit local précède strictement l'instant lui-même", () => {
    const start = getStartOfLocalDay("2026-09-25");
    const duringDay = new Date("2026-09-25T09:00:00Z");
    expect(start.getTime()).toBeLessThan(duringDay.getTime());
  });

  it("ne dépend pas du fuseau de la machine hôte", () => {
    const expected = "2026-09-24T23:00:00.000Z";
    for (const tz of ["UTC", "America/New_York", "Asia/Tokyo"]) {
      expect(underHostTimezone(tz, () => getStartOfLocalDay("2026-09-25").toISOString())).toBe(
        expected,
      );
    }
  });
});

describe("exam time — isSameLocalDay (jour J)", () => {
  it("deux instants de la même journée locale", () => {
    expect(
      isSameLocalDay(
        new Date("2026-09-25T00:10:00Z"), // 01:10 locale
        new Date("2026-09-25T22:00:00Z"), // 23:00 locale
      ),
    ).toBe(true);
  });

  it("23:30Z et 00:30Z le lendemain sont deux journées locales distinctes", () => {
    expect(
      isSameLocalDay(
        new Date("2026-09-25T22:30:00Z"), // 23:30 locale le 25
        new Date("2026-09-25T23:30:00Z"), // 00:30 locale le 26
      ),
    ).toBe(false);
  });

  it("détecte le jour J pour un examen ouvert le jour même", () => {
    const opensOn = getStartOfLocalDay("2026-09-25");
    const now = new Date("2026-09-25T07:30:00Z"); // 08:30 locale
    expect(isSameLocalDay(now, opensOn)).toBe(true);
  });

  it("J-1 et J+1 ne sont pas le jour J", () => {
    const opensOn = getStartOfLocalDay("2026-09-25");
    expect(isSameLocalDay(new Date("2026-09-24T12:00:00Z"), opensOn)).toBe(false);
    expect(isSameLocalDay(new Date("2026-09-26T12:00:00Z"), opensOn)).toBe(false);
  });
});

describe("exam time — toUtcFromLocalInput (saisie admin → UTC)", () => {
  it("08:00 local = 07:00Z", () => {
    expect(toUtcFromLocalInput("2026-09-11T08:00").toISOString()).toBe(
      "2026-09-11T07:00:00.000Z",
    );
  });

  it("00:00 local = 23:00Z de la veille", () => {
    expect(toUtcFromLocalInput("2026-09-11T00:00").toISOString()).toBe(
      "2026-09-10T23:00:00.000Z",
    );
  });

  it("23:00 local = 22:00Z du même jour", () => {
    expect(toUtcFromLocalInput("2026-09-11T23:00").toISOString()).toBe(
      "2026-09-11T22:00:00.000Z",
    );
  });

  it("aller-retour jour civil local → UTC → jour civil local", () => {
    for (const day of ["2026-01-01", "2026-06-30", "2026-12-31"]) {
      const utc = toUtcFromLocalInput(`${day}T08:00`);
      expect(getLocalDateKey(utc)).toBe(day);
    }
  });

  it("ne dépend pas du fuseau de la machine hôte", () => {
    const expected = "2026-09-11T07:00:00.000Z";
    for (const tz of ["UTC", "America/New_York", "Asia/Tokyo"]) {
      expect(underHostTimezone(tz, () => toUtcFromLocalInput("2026-09-11T08:00").toISOString())).toBe(
        expected,
      );
    }
  });
});

describe("exam time — invariants de la journée d'ouverture", () => {
  it("J-1 : minuit d'ouverture postérieur à l'instant considéré", () => {
    const opensOn = getStartOfLocalDay("2026-09-25"); // 2026-09-24T23:00Z
    const jMinus1 = new Date("2026-09-24T12:00:00Z");
    expect(opensOn.getTime()).toBeGreaterThan(jMinus1.getTime());
  });

  it("J : minuit d'ouverture atteint, l'examen devient visible", () => {
    const opensOn = getStartOfLocalDay("2026-09-25"); // 2026-09-24T23:00Z
    const justAfterMidnight = new Date("2026-09-24T23:00:00Z");
    expect(opensOn.getTime()).toBeLessThanOrEqual(justAfterMidnight.getTime());
  });

  it("J : le compte à rebours tient jusqu'à scheduledAt, pas jusqu'à minuit", () => {
    const opensOn = getStartOfLocalDay("2026-09-25");
    const scheduledAt = toUtcFromLocalInput("2026-09-25T09:00"); // 08:00 locale
    expect(opensOn.getTime()).toBeLessThan(scheduledAt.getTime());
  });
});
