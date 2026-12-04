import { describe, it, expect } from "vitest";
import {
  canExtendSession,
  computeExtendedDeadline,
  ExtendSessionBodySchema,
  MAX_EXTENSION_MINUTES,
  MIN_EXTENSION_REASON_LENGTH,
} from "../../../lib/exams/extend-session";

const NOW = new Date("2026-12-03T12:00:00.000Z");

describe("ExtendSessionBodySchema", () => {
  it("accepte une prolongation bornée et un motif explicite trimé", () => {
    const parsed = ExtendSessionBodySchema.parse({
      additionalMinutes: MAX_EXTENSION_MINUTES,
      reason: "  Incident réseau pendant l'épreuve  ",
    });
    expect(parsed.additionalMinutes).toBe(MAX_EXTENSION_MINUTES);
    expect(parsed.reason).toBe("Incident réseau pendant l'épreuve");
  });

  it.each([0, -1, 1.5, MAX_EXTENSION_MINUTES + 1])(
    "refuse une durée invalide : %s",
    (additionalMinutes) => {
      expect(
        ExtendSessionBodySchema.safeParse({
          additionalMinutes,
          reason: "Motif suffisamment long",
        }).success,
      ).toBe(false);
    },
  );

  it("refuse un motif trop court ou vide", () => {
    const short = "x".repeat(MIN_EXTENSION_REASON_LENGTH - 1);
    expect(
      ExtendSessionBodySchema.safeParse({ additionalMinutes: 10, reason: short }).success,
    ).toBe(false);
    expect(
      ExtendSessionBodySchema.safeParse({ additionalMinutes: 10, reason: "   " }).success,
    ).toBe(false);
  });

  it("exige les deux champs", () => {
    expect(ExtendSessionBodySchema.safeParse({}).success).toBe(false);
    expect(ExtendSessionBodySchema.safeParse({ additionalMinutes: 5 }).success).toBe(false);
    expect(ExtendSessionBodySchema.safeParse({ reason: "Motif suffisant" }).success).toBe(false);
  });
});

describe("canExtendSession", () => {
  const base = { status: "IN_PROGRESS", submittedAt: null, archivedAt: null, expiresAt: new Date() };

  it.each(["IN_PROGRESS", "EXPIRED"])("autorise %s", (status) => {
    expect(canExtendSession({ ...base, status })).toBe(true);
  });

  it.each(["PENDING", "PENDING_REVIEW", "GRADED", "COMPLETED", "ARCHIVED"])(
    "refuse %s",
    (status) => {
      expect(canExtendSession({ ...base, status })).toBe(false);
    },
  );

  it("refuse une session soumise même si elle est IN_PROGRESS", () => {
    expect(canExtendSession({ ...base, submittedAt: NOW })).toBe(false);
  });

  it("refuse une session archivée", () => {
    expect(canExtendSession({ ...base, status: "EXPIRED", archivedAt: NOW })).toBe(false);
  });
});

describe("computeExtendedDeadline", () => {
  it("prolonge une échéance future depuis l'échéance stockée", () => {
    const expiresAt = new Date("2026-12-03T12:30:00.000Z");
    expect(
      computeExtendedDeadline({ expiresAt, now: NOW, additionalMinutes: 15 }).toISOString(),
    ).toBe("2026-12-03T12:45:00.000Z");
  });

  it("ancre une session déjà expirée sur maintenant, pas sur son ancienne échéance", () => {
    const expiresAt = new Date("2026-12-03T11:00:00.000Z");
    expect(
      computeExtendedDeadline({ expiresAt, now: NOW, additionalMinutes: 10 }).toISOString(),
    ).toBe("2026-12-03T12:10:00.000Z");
  });

  it("gère une session historique sans expiresAt", () => {
    expect(
      computeExtendedDeadline({ expiresAt: null, now: NOW, additionalMinutes: 5 }).toISOString(),
    ).toBe("2026-12-03T12:05:00.000Z");
  });

  it("ne renvoie jamais une échéance dans le passé", () => {
    const result = computeExtendedDeadline({
      expiresAt: new Date("2026-12-01T00:00:00.000Z"),
      now: NOW,
      additionalMinutes: 1,
    });
    expect(result.getTime()).toBeGreaterThan(NOW.getTime());
  });
});
