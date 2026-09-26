import { vi, describe, it, expect, beforeEach } from "vitest";

import {
  EXAM_PUBLISHABLE_STATUSES,
  examOpenState,
  hasOpened,
  isLocked,
  lockReason,
  lockedPayload,
  opensOn,
} from "@/lib/exams/time";
import {
  EXAM_STATUSES,
  canTransitionExamStatus,
  isExamStatus,
  validateExamStatusTransition,
} from "@/lib/exams/transitions";

const NOW = new Date("2026-09-13T10:00:00Z");
const PAST = new Date("2026-09-13T08:00:00Z");
const FUTURE = new Date("2026-09-20T08:00:00Z");

describe("exams/time — opensOn (jour J)", () => {
  it("publie les seuls statuts publiables", () => {
    expect(EXAM_PUBLISHABLE_STATUSES).toEqual(["SCHEDULED", "PUBLISHED"]);
  });

  it("retourne l'échéance programmée comme jour J", () => {
    expect(
      opensOn({ status: "SCHEDULED", scheduledAt: FUTURE }),
    ).toEqual(FUTURE);
    expect(opensOn({ status: "PUBLISHED", scheduledAt: PAST })).toEqual(PAST);
  });

  it("retourne null si le statut n'est pas publiable", () => {
    expect(opensOn({ status: "DRAFT", scheduledAt: PAST })).toBeNull();
    expect(opensOn({ status: "ARCHIVED", scheduledAt: PAST })).toBeNull();
  });

  it("retourne null sans date ou avec une date invalide", () => {
    expect(opensOn({ status: "PUBLISHED", scheduledAt: null })).toBeNull();
    expect(opensOn({ status: "PUBLISHED", scheduledAt: "pas-une-date" })).toBeNull();
    expect(opensOn(null)).toBeNull();
  });
});

describe("exams/time — examOpenState / hasOpened / isLocked", () => {
  it("OPEN quand le jour J est atteint", () => {
    const exam = { status: "SCHEDULED", scheduledAt: PAST };
    expect(examOpenState(exam, NOW)).toBe("OPEN");
    expect(hasOpened(exam, NOW)).toBe(true);
    expect(isLocked(exam, NOW)).toBe(false);
  });

  it("PENDING avant le jour J (contenu futur)", () => {
    const exam = { status: "PUBLISHED", scheduledAt: FUTURE };
    expect(examOpenState(exam, NOW)).toBe("PENDING");
    expect(hasOpened(exam, NOW)).toBe(false);
    expect(isLocked(exam, NOW)).toBe(true);
  });

  it("HIDDEN pour DRAFT / ARCHIVED et sans date", () => {
    expect(examOpenState({ status: "DRAFT", scheduledAt: PAST }, NOW)).toBe(
      "HIDDEN",
    );
    expect(examOpenState({ status: "ARCHIVED", scheduledAt: PAST }, NOW)).toBe(
      "HIDDEN",
    );
    expect(examOpenState({ status: "PUBLISHED", scheduledAt: null }, NOW)).toBe(
      "HIDDEN",
    );
  });

  it("le jour J exact est ouvert (>=)", () => {
    expect(hasOpened({ status: "PUBLISHED", scheduledAt: NOW }, NOW)).toBe(true);
  });

  it("lockReason distingue les causes", () => {
    expect(lockReason({ status: "DRAFT", scheduledAt: null }, NOW)).toBe(
      "NOT_PUBLISHABLE",
    );
    expect(lockReason({ status: "PUBLISHED", scheduledAt: null }, NOW)).toBe(
      "NOT_SCHEDULED",
    );
    expect(
      lockReason({ status: "SCHEDULED", scheduledAt: FUTURE }, NOW),
    ).toBe("FUTURE");
  });
});

describe("exams/time — lockedPayload (423)", () => {
  it("n'annonce que la date d'ouverture, aucun contenu d'examen", () => {
    const payload = lockedPayload(
      { status: "SCHEDULED", scheduledAt: FUTURE },
      NOW,
    );
    expect(payload.code).toBe("EXAM_LOCKED");
    expect(payload.locked).toBe(true);
    expect(payload.opensAt).toBe(FUTURE.toISOString());
    // aucune fuite de contenu : description / barème / durée / questions
    expect(Object.keys(payload).sort()).toEqual([
      "code",
      "error",
      "locked",
      "message",
      "opensAt",
    ]);
  });
});

describe("exams/transitions — matrice", () => {
  it("liste les statuts canoniques", () => {
    expect(EXAM_STATUSES).toEqual([
      "DRAFT",
      "PUBLISHED",
      "SCHEDULED",
      "ARCHIVED",
    ]);
  });

  it("isExamStatus rejette les valeurs inconnues", () => {
    expect(isExamStatus("PUBLISHED")).toBe(true);
    expect(isExamStatus("published")).toBe(false);
    expect(isExamStatus("BROUILLON")).toBe(false);
    expect(isExamStatus(undefined)).toBe(false);
  });

  it("autorise DRAFT → PUBLISHED / SCHEDULED / ARCHIVED", () => {
    expect(canTransitionExamStatus("DRAFT", "PUBLISHED")).toBe(true);
    expect(canTransitionExamStatus("DRAFT", "SCHEDULED")).toBe(true);
    expect(canTransitionExamStatus("DRAFT", "ARCHIVED")).toBe(true);
  });

  it("refuse ARCHIVED → PUBLISHED (retour obligatoire par DRAFT)", () => {
    expect(canTransitionExamStatus("ARCHIVED", "PUBLISHED")).toBe(false);
    expect(canTransitionExamStatus("ARCHIVED", "SCHEDULED")).toBe(false);
    expect(canTransitionExamStatus("ARCHIVED", "DRAFT")).toBe(true);
  });

  it("refuse PUBLISHED → DRAFT (dépublication interdite)", () => {
    expect(canTransitionExamStatus("PUBLISHED", "DRAFT")).toBe(false);
    expect(canTransitionExamStatus("PUBLISHED", "SCHEDULED")).toBe(true);
    expect(canTransitionExamStatus("PUBLISHED", "ARCHIVED")).toBe(true);
  });

  it("transition vers le même statut : toujours autorisée (no-op)", () => {
    expect(canTransitionExamStatus("PUBLISHED", "PUBLISHED")).toBe(true);
    expect(canTransitionExamStatus("DRAFT", "DRAFT")).toBe(true);
  });
});

describe("exams/transitions — validateExamStatusTransition", () => {
  it("accepte une transition valide avec date", () => {
    const res = validateExamStatusTransition({
      from: "DRAFT",
      to: "SCHEDULED",
      scheduledAt: FUTURE,
    });
    expect(res.ok).toBe(true);
  });

  it("400 sur transition invalide", () => {
    const res = validateExamStatusTransition({
      from: "ARCHIVED",
      to: "PUBLISHED",
      scheduledAt: PAST,
    });
    expect(res.ok).toBe(false);
    if (res.ok) throw new Error("unreachable");
    expect(res.status).toBe(400);
    expect(res.code).toBe("INVALID_EXAM_STATUS_TRANSITION");
  });

  it("400 sur statut inconnu", () => {
    const res = validateExamStatusTransition({
      from: "DRAFT",
      to: "BROUILLON" as never,
    });
    expect(res.ok).toBe(false);
    if (res.ok) throw new Error("unreachable");
    expect(res.status).toBe(400);
    expect(res.code).toBe("INVALID_EXAM_STATUS");
  });

  it("400 : SCHEDULED sans date d'ouverture", () => {
    const res = validateExamStatusTransition({
      from: "DRAFT",
      to: "SCHEDULED",
      scheduledAt: null,
    });
    expect(res.ok).toBe(false);
    if (res.ok) throw new Error("unreachable");
    expect(res.code).toBe("MISSING_SCHEDULED_AT");
  });

  it("status absent du body : transition ignorée", () => {
    expect(
      validateExamStatusTransition({ from: "ARCHIVED", to: null }).ok,
    ).toBe(true);
  });

  it("statut courant inconnu : seule la valeur demandée est validée", () => {
    expect(validateExamStatusTransition({ from: null, to: "PUBLISHED" }).ok).toBe(
      true,
    );
  });
});
