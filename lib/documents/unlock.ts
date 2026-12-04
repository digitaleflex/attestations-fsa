/**
 * Déverrouillage des documents probants du candidat.
 *
 * Règle métier retenue (août 2026) : un document n'est accessible au candidat
 * que si SON identité a été vérifiée par l'admin ET si les notes de l'épreuve
 * ont été publiées (`showResults !== false` après correction définitive).
 *
 * Le relevé de notes est un document dérivé de la session corrigée ; son
 * contenu est donc masqué tant que l'une des deux conditions manque. Une
 * attestation déjà émise mais verrouillée ne dévoile ni son code, ni son
 * score, ni son PDF tant que la règle n'est pas satisfaite.
 */

export type DocumentLockReason =
  | "IDENTITY_NOT_VERIFIED"
  | "RESULTS_NOT_PUBLISHED"
  | "ATTESTATION_NOT_READY"
  | null;

export interface DocumentAccessInput {
  identityStatus?: string | null;
  /** Vrai uniquement si la copie est corrigée ET `showResults !== false`. */
  resultsPublished?: boolean;
  attestationStatus?: string | null;
}

export interface DocumentAccess {
  identityVerified: boolean;
  resultsPublished: boolean;
  attestation: { unlocked: boolean; reason: DocumentLockReason };
  transcript: { unlocked: boolean; reason: DocumentLockReason };
}

function attestationReady(status: string | null | undefined): boolean {
  return status === "VALIDATED" || status === "CLAIMED";
}

/** Évalue les deux documents sans effet de bord (route API + UI + tests). */
export function evaluateDocumentAccess(input: DocumentAccessInput): DocumentAccess {
  const identityVerified = input.identityStatus === "VERIFIED";
  const resultsPublished = input.resultsPublished === true;

  const baseReason: DocumentLockReason = !identityVerified
    ? "IDENTITY_NOT_VERIFIED"
    : !resultsPublished
      ? "RESULTS_NOT_PUBLISHED"
      : null;

  const attestationReason: DocumentLockReason =
    baseReason ?? (attestationReady(input.attestationStatus) ? null : "ATTESTATION_NOT_READY");

  return {
    identityVerified,
    resultsPublished,
    attestation: { unlocked: attestationReason === null, reason: attestationReason },
    transcript: { unlocked: baseReason === null, reason: baseReason },
  };
}

/** Message candidat stable, sans détail interne ni statut techniques. */
export function documentLockMessage(reason: DocumentLockReason): string {
  switch (reason) {
    case "IDENTITY_NOT_VERIFIED":
      return "Faites vérifier votre identité depuis votre profil pour déverrouiller vos documents.";
    case "RESULTS_NOT_PUBLISHED":
      return "Vos documents seront disponibles après la publication des résultats par l'équipe FSA.";
    case "ATTESTATION_NOT_READY":
      return "Votre attestation n'est pas encore disponible. Si le problème persiste, contactez l'équipe FSA.";
    default:
      return "";
  }
}
