import { describe, it, expect } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import React from "react";
import { JourneyStepper } from "@/components/candidate/JourneyStepper";
import { buildJourney, type JourneyStep } from "@/lib/candidate/dashboard";

const journey = buildJourney({
  hasAccount: true,
  fsaCode: true,
  exams: [{ status: "COMPLETED" }, { status: "COMPLETED" }],
  past: [{ status: "SUBMITTED" }],
  attestations: [],
  identityVerified: false,
  nextExamAction: null,
  hasScheduled: false,
});

const html = (steps: JourneyStep[] = journey) =>
  renderToStaticMarkup(React.createElement(JourneyStepper, { steps }));

describe("carte Votre parcours", () => {
  it("affiche les cinq étapes numérotées, y compris l'étape 2 Code FSA", () => {
    const out = html();
    expect(out.match(/<li\b/g)).toHaveLength(5);
    expect(out).toContain("Inscription");
    expect(out).toContain("Code FSA");
    expect(out).toContain("Examen");
    expect(out).toContain("Résultat");
    expect(out).toContain("Attestation");
    // Le numéro reste dans le disque quelle que soit l'état de l'étape.
    expect(out).toMatch(/>2<\/span>/);
  });

  it("garde l'étape 2 visible quand le code n'est pas encore attribué", () => {
    const steps = buildJourney({
      hasAccount: true,
      fsaCode: false,
      exams: [],
      past: [],
      attestations: [],
      identityVerified: false,
      nextExamAction: "resume",
      hasScheduled: false,
    });
    const out = html(steps);
    expect(out).toContain("Code FSA");
    expect(out).toMatch(/>2<\/span>/);
    expect(out).toContain("Disponible");
  });

  it("compte les étapes terminées et expose la progression aux lecteurs d'écran", () => {
    const out = html();
    expect(out).toContain("3 étapes sur 5 terminées");
    expect(out).toContain('role="progressbar"');
    expect(out).toContain('aria-valuenow="3"');
    expect(out).toContain('aria-valuemax="5"');
    expect(out).toContain('aria-current="step"');
  });

  it("conserve l'indication Identité à vérifier sur l'attestation", () => {
    expect(html()).toContain("Identité à vérifier");
    expect(journey.find((s) => s.id === "attestation")).toMatchObject({
      state: "blocked",
      hint: "Identité à vérifier",
    });
  });

});
