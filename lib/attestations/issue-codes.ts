// Codes STABLES d'émission d'attestation (#476).
//
// `lib/attestations/issue.ts` intercepte ses erreurs et retourne un objet au
// lieu de lever : le hub ne doit jamais obliger un appelant à analyser un
// message français pour savoir s'il doit rejouer. Ce module définit donc le
// contrat public — un `reason` court, sans chemin, sans secret et sans donnée
// civile — partagé par l'émission initiale, le journal et la reprise.
//
// `code` (dans `AttestationIssueResult`) reste le code d'attestation
// `FSA-…` : ne PAS le confondre avec `reason`.

export const ATTESTATION_ISSUE_STATE_ACTION = "ATTESTATION_ISSUE_STATE";
export const ATTESTATION_ISSUE_RETRY_ACTION = "ATTESTATION_ISSUE_RETRY";

export type AttestationIssueReason =
  // Succès / non-événements
  | "ISSUED"
  | "UPDATED"
  | "REVOKED"
  | "ALREADY_VALID"
  // Refus métier normaux (aucune reprise technique automatique)
  | "NOT_PASSED"
  | "IDENTITY_NOT_VERIFIED"
  | "IDENTITY_INCOMPLETE"
  | "NOT_ELIGIBLE"
  | "REISSUE_REFUSED"
  // Erreurs techniques rejouables
  | "FORMATION_MISSING"
  | "SEAL_KEY_MISSING"
  | "PDF_GENERATION_FAILED"
  | "PDF_STORAGE_FAILED"
  | "TECHNICAL";

export interface AttestationIssueResult {
  created: boolean;
  updated?: boolean;
  revoked?: boolean;
  skipped?: boolean;
  /** Code d'attestation FSA-…, PAS un code de raison. */
  code?: string;
  /** Détail technique interne : ne jamais exposer au candidat. */
  error?: string;
  notified?: boolean;
  /** Raison stable, ajoutée en #476 (optionnelle pour les anciens appelants). */
  reason?: AttestationIssueReason;
}

/**
 * Classifie un message d'erreur historique (résultat sans `reason`, ou erreur
 * capturée par le hub). L'ordre des tests est significatif : un message de
 * stockage peut mentionner le PDF, mais c'est bien le stockage qui a échoué.
 */
export function reasonFromIssueMessage(message?: string): AttestationIssueReason {
  const value = (message ?? "").toLowerCase();
  if (!value) return "TECHNICAL";

  if (value.includes("identity_not_verified")) return "IDENTITY_NOT_VERIFIED";
  if (
    value.includes("identité incomplète") ||
    value.includes("identite incomplete")
  ) {
    return "IDENTITY_INCOMPLETE";
  }
  if (
    value.includes("émission refusée") ||
    value.includes("emission refusee") ||
    value.includes("récupérée") ||
    value.includes("recuperee") ||
    value.includes("révoquée") ||
    value.includes("revoquee")
  ) {
    return "REISSUE_REFUSED";
  }
  if (
    value.includes("émission interdite") ||
    value.includes("emission interdite") ||
    value.includes("session non trouvée") ||
    value.includes("session d'examen obligatoire") ||
    value.includes("mock")
  ) {
    return "NOT_ELIGIBLE";
  }
  if (value.includes("formation")) return "FORMATION_MISSING";
  if (
    value.includes("scellement") ||
    value.includes("seal") ||
    value.includes("cert_seal_secret")
  ) {
    return "SEAL_KEY_MISSING";
  }
  if (
    value.includes("stockage") ||
    value.includes("storage") ||
    value.includes("bucket") ||
    value.includes("s3") ||
    value.includes("r2") ||
    value.includes("write failed")
  ) {
    return "PDF_STORAGE_FAILED";
  }
  if (value.includes("pdf") || value.includes("générateur")) {
    return "PDF_GENERATION_FAILED";
  }
  return "TECHNICAL";
}

/**
 * Ancien code grossier transmis aux admins dans `notifyAllAdmins`.
 * Conservé pour ne pas casser les tableaux de bord / tests existants ; le code
 * fin reste disponible dans `reason` et dans le journal d'audit.
 */
export function legacyIssueReason(
  reason: AttestationIssueReason,
  thrown = false,
): string {
  if (thrown) return "TECHNICAL";
  switch (reason) {
    case "SEAL_KEY_MISSING":
      return "SEAL";
    case "PDF_GENERATION_FAILED":
      return "PDF_GENERATION";
    case "PDF_STORAGE_FAILED":
      return "PDF_STORAGE";
    case "FORMATION_MISSING":
      return "FORMATION";
    case "IDENTITY_INCOMPLETE":
      return "IDENTITY_INCOMPLETE";
    case "IDENTITY_NOT_VERIFIED":
      return "IDENTITY_NOT_VERIFIED";
    case "REISSUE_REFUSED":
      return "REISSUE_REFUSED";
    case "NOT_ELIGIBLE":
      return "NOT_ELIGIBLE";
    default:
      return "TECHNICAL";
  }
}
