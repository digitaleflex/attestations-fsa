import { describe, it, expect } from "vitest";
import { ApiError } from "@/lib/api-client";
import {
  formatRetryDelay,
  identitySubmitErrorMessage,
} from "@/lib/submit-feedback";

describe("formatRetryDelay", () => {
  it("quelques secondes sous 45 s", () => {
    expect(formatRetryDelay(new ApiError("x", 429, null, "RATE_LIMIT_EXCEEDED", undefined, 20))).toBe(
      "dans quelques secondes",
    );
  });

  it("minutes arrondies au-dessus", () => {
    expect(formatRetryDelay(new ApiError("x", 429, null, "RATE_LIMIT_EXCEEDED", undefined, 150))).toBe(
      "dans 3 minutes",
    );
    expect(formatRetryDelay(new ApiError("x", 429, null, "RATE_LIMIT_EXCEEDED", undefined, 60))).toBe(
      "dans 1 minute",
    );
  });

  it("repli depuis l'échéance ISO", () => {
    const iso = new Date(Date.now() + 120_000).toISOString();
    expect(formatRetryDelay(new ApiError("x", 429, null, "RATE_LIMIT_EXCEEDED", iso))).toBe(
      "dans 2 minutes",
    );
  });

  it("repli sans information", () => {
    expect(formatRetryDelay(new ApiError("x", 429))).toBe("dans quelques minutes");
  });
});

describe("identitySubmitErrorMessage", () => {
  it("429 : délai + conseil, sans jargon", () => {
    const message = identitySubmitErrorMessage(
      new ApiError("Trop de requêtes.", 429, null, "RATE_LIMIT_EXCEEDED", undefined, 150),
      2,
    );
    expect(message).toContain("tentative 2");
    expect(message).toContain("dans 3 minutes");
    expect(message).not.toContain("429");
  });

  it("ne préfixe pas la première tentative", () => {
    const message = identitySubmitErrorMessage(new ApiError("Erreur serveur", 500), 1);
    expect(message).not.toContain("tentative");
    expect(message).toContain("rien n'est perdu");
  });

  it("409 doublon : marche à suivre", () => {
    const message = identitySubmitErrorMessage(
      new ApiError("Doublon détecté", 409, null, "IDENTITY_DUPLICATE"),
      1,
    );
    expect(message).toContain("autre dossier");
  });

  it("400 : champs manquants nommés en clair", () => {
    const details = [
      { path: ["addressCity"], message: "requis" },
      { path: ["identityDocKey"], message: "requis" },
    ];
    const message = identitySubmitErrorMessage(new ApiError("Données invalides", 400, details), 1);
    expect(message).toContain("la ville");
    expect(message).toContain("le fichier de la pièce");
  });

  it("400 : photo trop lourde avec conseil", () => {
    const message = identitySubmitErrorMessage(
      new ApiError("Fichier trop volumineux (max 5 Mo)", 400),
      3,
    );
    expect(message).toContain("tentative 3");
    expect(message).toContain("5 Mo maximum");
    expect(message).toContain("compressez");
  });

  it("401 : reconnexion", () => {
    const message = identitySubmitErrorMessage(new ApiError("Non autorisé", 401), 1);
    expect(message).toContain("Reconnectez-vous");
  });

  it("panne réseau : rassure et conserve", () => {
    const message = identitySubmitErrorMessage(new TypeError("Failed to fetch"), 2);
    expect(message).toContain("Connexion interrompue");
  });
});
