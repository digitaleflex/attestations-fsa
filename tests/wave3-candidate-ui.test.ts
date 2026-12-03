import { describe, it, expect } from "vitest";
import fs from "node:fs";
import path from "node:path";

/**
 * Vague 3 — cohérence des écrans candidat (lecture de source).
 *
 * Le dépôt n'embarque pas de moteur de rendu React (`tests/attestations-ui-a11y.test.ts`
 * documente ce choix) : ces invariants sont donc vérifiés dans la source des
 * composants concernés. Ils verrouillent les décisions prises en Vague 3 :
 * retrait des onglets « relevé » (arbitrage D5), statut verrouillé sans lien,
 * libellé REVOKED et textes d'identité conformes au backend.
 */
const ROOT = process.cwd();

function read(...segments: string[]): string {
  return fs.readFileSync(path.join(ROOT, ...segments), "utf8");
}

const ATTESTATIONS = read("app", "(user)", "attestations", "page.tsx");
const DASHBOARD = read("app", "(user)", "dashboard", "page.tsx");
const RESULT_DETAIL = read("app", "(user)", "results", "[id]", "page.tsx");
const IDENTITY_CARD = read("components", "profile", "IdentityVerificationCard.tsx");
const OFFICIAL_DOCUMENT = read("components", "OfficialDocument.tsx");
const STEPPER = read("components", "candidate", "JourneyStepper.tsx");

describe("/attestations — plus d'onglet placeholder « relevé de notes »", () => {
  it("ne promet ni relevé ni détail de résultats dans un onglet", () => {
    expect(ATTESTATIONS).not.toMatch(/relevé/i);
    expect(ATTESTATIONS).not.toContain("Détail de mes Résultats");
    expect(ATTESTATIONS).not.toMatch(/TabsTrigger[^>]*>\s*(Mes )?Relevés?/i);
  });

  it("renvoie explicitement les candidats vers /results", () => {
    expect(ATTESTATIONS).toContain("Voir mes résultats");
    expect(ATTESTATIONS).toMatch(/href="\/results"/);
  });

  it("le compteur « Rejetées » inclut REVOKED", () => {
    expect(ATTESTATIONS).toContain("Rejetées");
    expect(ATTESTATIONS).toMatch(
      /att\.status === "REJECTED" \|\| att\.status === "REVOKED"/,
    );
    expect(ATTESTATIONS).toContain('(["VALIDATED", "CLAIMED", "PENDING", "REJECTED", "REVOKED"] as const)');
  });

  it("les badges de la liste viennent de la table unique", () => {
    expect(ATTESTATIONS).toMatch(/from "@\/lib\/candidate\/status-labels"/);
    expect(ATTESTATIONS).toContain("attestationStatusLabel(status).label");
  });
});

describe("dashboard — une attestation verrouillée n'a pas de lien", () => {
  it("le libellé et le ton viennent de la table, avec isLocked en priorité", () => {
    expect(DASHBOARD).toMatch(/from "@\/lib\/candidate\/status-labels"/);
    expect(DASHBOARD).toContain(
      "attestationStatusLabel(att.status, { locked: att.isLocked })",
    );
  });

  it("le lien d'ouverture est conditionné à l'absence de verrou", () => {
    expect(DASHBOARD).toMatch(/const canOpen =\s*\n\s*!att\.isLocked &&/);
    expect(DASHBOARD).not.toContain("Disponible");
  });
});

describe("document officiel et parcours — un seul vocabulaire", () => {
  it("le document officiel connaît REVOKED", () => {
    expect(OFFICIAL_DOCUMENT).toMatch(/REVOKED:\s*\{/);
    expect(OFFICIAL_DOCUMENT).not.toMatch(/ANTI-FORGERY/);
    expect(OFFICIAL_DOCUMENT).toMatch(/Identifiant visuel — vérification en ligne/);
  });

  it("le stepper garde cinq étapes et le glossaire Examen / Résultat / Attestation", () => {
    expect(STEPPER).toContain('exam: "Examen"');
    expect(STEPPER).toContain('result: "Résultat"');
    expect(STEPPER).toContain('attestation: "Attestation"');
    expect(STEPPER).toContain("attestationStatusLabel");
    expect(STEPPER).toContain("examSessionStatusLabel");
  });
});

describe("identité — vérifiée pour recevoir, pas pour passer", () => {
  it("la carte d'identité tient un seul discours", () => {
    expect(IDENTITY_CARD).toContain(
      "La vérification d'identité est requise pour recevoir vos attestations. Vous pouvez passer vos épreuves sans attendre.",
    );
    expect(IDENTITY_CARD).not.toMatch(/[Oo]bligatoire pour passer/);
  });

  it("le bandeau de résultat couvre l'identité non vérifiée ET l'échec d'émission", () => {
    expect(RESULT_DETAIL).toContain("const awaitingAttestation = !isMock && passed && !data.attestation");
    expect(RESULT_DETAIL).toContain(
      "Faites vérifier votre identité pour recevoir votre attestation.",
    );
    expect(RESULT_DETAIL).toContain(
      "Votre attestation n'est pas encore disponible. Si le problème persiste, contactez l'équipe FSA.",
    );
    expect(RESULT_DETAIL).toContain("identityStatusLabel(data.identityStatus)");
  });
});
