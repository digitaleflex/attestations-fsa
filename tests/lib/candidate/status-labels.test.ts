import { describe, it, expect } from "vitest";
import {
  attestationStatusLabel,
  examDisplayStatusLabel,
  examSessionStatusLabel,
  identityStatusLabel,
  type StatusLabel,
} from "@/lib/candidate/status-labels";

/**
 * Vague 3 — table unique des libellés candidat.
 *
 * Un même statut doit porter le même texte sur le dashboard, les résultats,
 * la liste des attestations et le document officiel. La couleur ne fait que
 * accompagner le texte : elle ne doit jamais être la seule source de sens.
 * Le tableau ne fabrique AUCUN lien : une URL dangereuse reste la décision
 * explicite de l'appelant qui connaît l'identifiant de la ressource.
 */
describe("attestationStatusLabel", () => {
  it("mappe tous les statuts d'attestation, y compris REVOKED", () => {
    const cases: Array<[string, StatusLabel]> = [
      ["VALIDATED", { label: "Validée", tone: "positive" }],
      ["CLAIMED", { label: "Récupérée", tone: "positive" }],
      ["PENDING", { label: "En validation", tone: "warning" }],
      ["REJECTED", { label: "Refusée", tone: "negative" }],
      ["REVOKED", { label: "Révoquée", tone: "negative" }],
    ];
    for (const [status, expected] of cases) {
      expect(attestationStatusLabel(status), status).toEqual(expected);
    }
  });

  it("locked prime sur le statut stocké et ne fournit aucun lien", () => {
    for (const status of [
      "VALIDATED",
      "CLAIMED",
      "PENDING",
      "REJECTED",
      "REVOKED",
      "inconnu",
      null,
      undefined,
    ]) {
      expect(attestationStatusLabel(status, { locked: true }), String(status)).toEqual({
        label: "Délibération en cours",
        tone: "warning",
      });
      expect(
        attestationStatusLabel(status, { locked: true }).link,
        String(status),
      ).toBeUndefined();
    }
  });

  it("ne promet jamais de lien, même pour un document ouvert", () => {
    for (const status of ["VALIDATED", "CLAIMED", "REVOKED", "AUTRE"]) {
      expect(attestationStatusLabel(status).link).toBeUndefined();
    }
  });

  it("un statut inconnu reste explicite et neutre", () => {
    expect(attestationStatusLabel("EN_ATTENTE_DE_QUELQUE_CHOSE")).toEqual({
      label: "Statut inconnu",
      tone: "neutral",
    });
    expect(attestationStatusLabel(null)).toEqual({
      label: "Statut inconnu",
      tone: "neutral",
    });
  });
});

describe("examSessionStatusLabel", () => {
  it("harmonise les statuts de session et leurs alias historiques", () => {
    const cases: Array<[string, StatusLabel]> = [
      ["IN_PROGRESS", { label: "En cours", tone: "info" }],
      ["PENDING", { label: "En cours", tone: "info" }],
      ["PENDING_REVIEW", { label: "En correction", tone: "warning" }],
      ["GRADED", { label: "Corrigée", tone: "positive" }],
      ["COMPLETED", { label: "Corrigée", tone: "positive" }],
      ["EXPIRED", { label: "Expirée", tone: "negative" }],
      ["ARCHIVED", { label: "Archivée", tone: "neutral" }],
    ];
    for (const [status, expected] of cases) {
      expect(examSessionStatusLabel(status), status).toEqual(expected);
    }
  });

  it("ne confond pas une session en correction avec une session corrigée", () => {
    expect(examSessionStatusLabel("PENDING_REVIEW").label).not.toBe(
      examSessionStatusLabel("GRADED").label,
    );
    expect(examSessionStatusLabel(undefined)).toEqual({
      label: "Statut inconnu",
      tone: "neutral",
    });
  });
});

describe("examDisplayStatusLabel — liste Mes examens", () => {
  it("couvre les statuts d'affichage avec le vocabulaire de la refonte", () => {
    const cases: Array<[string, StatusLabel]> = [
      ["AVAILABLE", { label: "Disponible", tone: "info" }],
      ["PENDING", { label: "À venir", tone: "neutral" }],
      ["IN_PROGRESS", { label: "En cours", tone: "info" }],
      ["SUBMITTED", { label: "En correction", tone: "warning" }],
      ["COMPLETED", { label: "Terminé", tone: "positive" }],
      ["EXPIRED", { label: "Expirée", tone: "negative" }],
      ["ARCHIVED", { label: "Archivée", tone: "neutral" }],
    ];
    for (const [status, expected] of cases) {
      expect(examDisplayStatusLabel(status), status).toEqual(expected);
    }
  });

  it("ne confond pas les états de liste avec les statuts de session", () => {
    expect(examDisplayStatusLabel("PENDING").label).toBe("À venir");
    expect(examSessionStatusLabel("PENDING").label).toBe("En cours");
    expect(examDisplayStatusLabel(null).label).toBe("Statut inconnu");
  });
});

describe("identityStatusLabel", () => {
  it("distingue vérifiée, en attente et refusée", () => {
    expect(identityStatusLabel("VERIFIED")).toEqual({
      label: "Vérifiée",
      tone: "positive",
    });
    expect(identityStatusLabel("PENDING")).toEqual({
      label: "En attente",
      tone: "warning",
    });
    expect(identityStatusLabel("REJECTED")).toEqual({
      label: "Refusée",
      tone: "negative",
    });
    expect(identityStatusLabel(null)).toEqual({
      label: "Statut inconnu",
      tone: "neutral",
    });
  });
});
