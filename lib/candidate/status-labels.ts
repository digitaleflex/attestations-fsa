/**
 * Table unique des libellés de statut candidat.
 *
 * Le libellé porte toujours l'information : la couleur (`tone`) ne fait que
 * l'accompagner. Aucune décision d'affichage (lien, action) n'est prise ici :
 * `link` est réservé aux appelants qui disposent d'une destination sûre. La
 * table ne fabrique jamais d'URL vers une ressource dont elle n'a pas
 * l'identifiant.
 */

export type StatusTone = "positive" | "neutral" | "info" | "warning" | "negative";

export type StatusLabel = { label: string; tone: StatusTone; link?: string };

const UNKNOWN: StatusLabel = { label: "Statut inconnu", tone: "neutral" };

/** Statut d'une attestation. Un document verrouillé reste en délibération. */
export function attestationStatusLabel(
  status: string | null | undefined,
  options?: { locked?: boolean; lockReason?: string | null },
): StatusLabel {
  if (options?.locked) {
    // Un document verrouillé n'est pas toujours « en délibération » : le
    // motif doit être lisible, sinon le candidat ne sait pas où agir.
    switch (options.lockReason) {
      case "IDENTITY_NOT_VERIFIED":
        return { label: "Identité à vérifier", tone: "warning" };
      case "RESULTS_NOT_PUBLISHED":
        return { label: "Résultats en attente de publication", tone: "warning" };
      case "ATTESTATION_NOT_READY":
        return { label: "Attestation en cours d'émission", tone: "warning" };
      default:
        return { label: "Délibération en cours", tone: "warning" };
    }
  }

  switch (status) {
    case "VALIDATED":
      return { label: "Validée", tone: "positive" };
    case "CLAIMED":
      return { label: "Récupérée", tone: "positive" };
    case "PENDING":
      return { label: "En validation", tone: "warning" };
    case "REJECTED":
      return { label: "Refusée", tone: "negative" };
    case "REVOKED":
      return { label: "Révoquée", tone: "negative" };
    default:
      return { ...UNKNOWN };
  }
}

/**
 * Statuts d'AFFICHAGE renvoyés par `/api/user/exams` (page « Mes examens »).
 * Ce sont des états de liste, pas des statuts de session : `AVAILABLE` et
 * `PENDING` n'ont pas d'équivalent dans `examSessionStatusLabel`.
 */
export function examDisplayStatusLabel(status: string | null | undefined): StatusLabel {
  switch (status) {
    case "AVAILABLE":
      return { label: "Disponible", tone: "info" };
    case "PENDING":
      return { label: "À venir", tone: "neutral" };
    case "IN_PROGRESS":
      return { label: "En cours", tone: "info" };
    case "SUBMITTED":
      return { label: "En correction", tone: "warning" };
    case "COMPLETED":
      return { label: "Terminé", tone: "positive" };
    case "EXPIRED":
      return { label: "Expirée", tone: "negative" };
    case "ARCHIVED":
      return { label: "Archivée", tone: "neutral" };
    default:
      return { ...UNKNOWN };
  }
}

/** Statut d'une session d'examen (les alias historiques sont couverts). */
export function examSessionStatusLabel(status: string | null | undefined): StatusLabel {
  switch (status) {
    case "IN_PROGRESS":
    case "PENDING":
      return { label: "En cours", tone: "info" };
    case "PENDING_REVIEW":
      return { label: "En correction", tone: "warning" };
    case "GRADED":
    case "COMPLETED":
      return { label: "Corrigée", tone: "positive" };
    case "EXPIRED":
      return { label: "Expirée", tone: "negative" };
    case "ARCHIVED":
      return { label: "Archivée", tone: "neutral" };
    default:
      return { ...UNKNOWN };
  }
}

/** Statut de la vérification d'identité. */
export function identityStatusLabel(status: string | null | undefined): StatusLabel {
  switch (status) {
    case "VERIFIED":
      return { label: "Vérifiée", tone: "positive" };
    case "PENDING":
      return { label: "En attente", tone: "warning" };
    case "REJECTED":
      return { label: "Refusée", tone: "negative" };
    default:
      return { ...UNKNOWN };
  }
}
