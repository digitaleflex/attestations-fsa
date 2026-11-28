import { describe, it, expect } from "vitest";
import { getStatusMeta, STATUS_META, STATUS_TONE_CLASSES } from "@/lib/admin/status";
import { formatDate, formatDateTime } from "@/lib/admin/format";

describe("getStatusMeta", () => {
  it("distingue REVOKED et CLAIMED de PENDING pour les attestations", () => {
    const pending = getStatusMeta("attestation", "PENDING");
    const revoked = getStatusMeta("attestation", "REVOKED");
    const claimed = getStatusMeta("attestation", "CLAIMED");
    expect(revoked.label).toBe("Révoquée");
    expect(revoked.tone).not.toBe(pending.tone);
    expect(claimed.label).toBe("Récupérée");
    expect(claimed.label).not.toBe(pending.label);
  });

  it("renvoie un statut inconnu tel quel, en ton neutre", () => {
    expect(getStatusMeta("exam", "WHATEVER")).toEqual({ label: "WHATEVER", tone: "neutral" });
  });

  it("couvre chaque ton utilisé par une classe", () => {
    for (const domain of Object.values(STATUS_META)) {
      for (const meta of Object.values(domain)) {
        expect(STATUS_TONE_CLASSES[meta.tone]).toBeTruthy();
      }
    }
  });
});

describe("formatDate / formatDateTime", () => {
  it("formate en fr-FR", () => {
    expect(formatDate("2026-11-28T10:30:00Z")).toBe(new Date("2026-11-28T10:30:00Z").toLocaleDateString("fr-FR"));
    expect(formatDateTime("2026-11-28T10:30:00Z")).toBe(new Date("2026-11-28T10:30:00Z").toLocaleString("fr-FR"));
  });

  it("renvoie le repli pour une valeur vide ou invalide", () => {
    expect(formatDate(null)).toBe("—");
    expect(formatDate("")).toBe("—");
    expect(formatDateTime("pas une date", "n/a")).toBe("n/a");
    expect(formatDate(undefined)).toBe("—");
  });

  it("accepte un Date et un timestamp", () => {
    const d = new Date(2026, 10, 28);
    expect(formatDate(d)).toBe(d.toLocaleDateString("fr-FR"));
    expect(formatDate(d.getTime())).toBe(d.toLocaleDateString("fr-FR"));
  });
});
