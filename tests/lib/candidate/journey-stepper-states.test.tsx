import { describe, it, expect } from "vitest";
import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { JourneyStepper } from "@/components/candidate/JourneyStepper";
import { buildJourney, type JourneyStep } from "@/lib/candidate/dashboard";

/**
 * États visuels du stepper : ce test vérifie que le composant expose bien,
 * pour les lecteurs d'écran et en CSS, la distinction entre « en cours »,
 * « en attente », « refusé » et « terminé ». Les règles de transition sont
 * testées séparément dans `dashboard.test.ts`.
 */
const base = {
  hasAccount: true,
  fsaCode: true,
  exams: [] as { status: string }[],
  past: [] as { status: string }[],
  attestations: [] as { status: string }[],
  identityVerified: true,
  nextExamAction: null as "start" | "resume" | null,
  hasScheduled: false,
};

const html = (steps: JourneyStep[]) =>
  renderToStaticMarkup(React.createElement(JourneyStepper, { steps }));

describe("états visuels du stepper candidat", () => {
  it("une copie en correction annonce Résultat en cours, pas terminé", () => {
    const out = html(buildJourney({ ...base, past: [{ status: "SUBMITTED" }] }));
    expect(out).toContain('aria-label="Étape 4 : Résultat — En cours — En correction"');
    expect(out).toMatch(
      /<li[^>]*aria-label="Étape 4 : Résultat — En cours — En correction"[^>]*data-state="current"/,
    );
    expect(out).toContain("En correction");
    expect(out).not.toContain('aria-label="Étape 4 : Résultat — Terminée"');
  });

  it("un résultat corrigé et publié marque Résultat terminé", () => {
    const out = html(buildJourney({ ...base, past: [{ status: "GRADED" }] }));
    expect(out).toContain('aria-label="Étape 4 : Résultat — Terminée"');
    expect(out).not.toContain('aria-label="Étape 4 : Résultat — En cours"');
  });

  it("un résultat corrigé mais non publié reste en attente", () => {
    const out = html(
      buildJourney({ ...base, past: [{ status: "GRADED", resultsHidden: true }] }),
    );
    expect(out).toContain('aria-label="Étape 4 : Résultat — En attente — En délibération"');
    expect(out).toContain("En délibération");
    expect(out).not.toContain('aria-label="Étape 4 : Résultat — Terminée"');
  });

  it("une attestation verrouillée affiche la délibération, pas « en validation »", () => {
    const out = html(
      buildJourney({
        ...base,
        attestations: [{ status: "VALIDATED", isLocked: true }],
      }),
    );
    expect(out).toContain("Délibération en cours");
    expect(out).not.toContain("En validation");
    expect(out).toContain('aria-label="Étape 5 : Attestation — En cours — Délibération en cours"');
    expect(out).not.toContain('aria-label="Étape 5 : Attestation — Terminée"');
  });

  it("une attestation refusée est visuellement distincte d'une attente", () => {
    const out = html(
      buildJourney({ ...base, attestations: [{ status: "REVOKED" }] }),
    );
    expect(out).toContain('aria-label="Étape 5 : Attestation — Refusée — Révoquée"');
    expect(out).toMatch(
      /<li[^>]*aria-label="Étape 5 : Attestation — Refusée — Révoquée"[^>]*data-state="rejected"/,
    );
    expect(out).toContain("border-rose-600");
    expect(out).toContain("Révoquée");
    expect(out).not.toContain('aria-label="Étape 5 : Attestation — En attente"');
  });

  it("le compteur de terminées suit les états dérivés des statuts", () => {
    const out = html(
      buildJourney({
        ...base,
        past: [{ status: "SUBMITTED" }],
        attestations: [{ status: "CLAIMED" }],
      }),
    );
    // Inscription, Code FSA, Examen et Attestation ; Résultat reste en cours.
    expect(out).toContain("4 étapes sur 5 terminées");
  });

  it("cinq étapes restent exposées avec leur libellé de glossaire", () => {
    const out = html(buildJourney(base));
    expect(out.match(/<li\b/g)).toHaveLength(5);
    for (const label of ["Inscription", "Code FSA", "Examen", "Résultat", "Attestation"]) {
      expect(out).toContain(label);
    }
  });
});
