/**
 * Source unique des statuts affichés dans l'administration.
 *
 * Toute page admin DOIT passer par `getStatusMeta` / `<StatusBadge>` plutôt que
 * de redéfinir ses propres libellés et couleurs : les mêmes statuts avaient des
 * couleurs différentes selon la page et REVOKED/CLAIMED retombaient sur
 * « En attente ».
 */
export type StatusTone = "success" | "warning" | "danger" | "info" | "neutral";

export type StatusDomain =
  | "attestation"
  | "reclamation"
  | "internship"
  | "correction"
  | "exam";

export interface StatusMeta {
  label: string;
  tone: StatusTone;
}

export const STATUS_TONE_CLASSES: Record<StatusTone, string> = {
  success:
    "bg-emerald-100 text-emerald-700 border-emerald-200 dark:bg-emerald-950 dark:text-emerald-300 dark:border-emerald-900",
  warning:
    "bg-amber-100 text-amber-800 border-amber-200 dark:bg-amber-950 dark:text-amber-300 dark:border-amber-900",
  danger:
    "bg-rose-100 text-rose-700 border-rose-200 dark:bg-rose-950 dark:text-rose-300 dark:border-rose-900",
  info:
    "bg-blue-100 text-blue-700 border-blue-200 dark:bg-blue-950 dark:text-blue-300 dark:border-blue-900",
  neutral:
    "bg-slate-100 text-slate-700 border-slate-200 dark:bg-slate-800 dark:text-slate-300 dark:border-slate-700",
};

export const STATUS_META: Record<StatusDomain, Record<string, StatusMeta>> = {
  attestation: {
    PENDING: { label: "En attente", tone: "warning" },
    VALIDATED: { label: "Validée", tone: "success" },
    REJECTED: { label: "Rejetée", tone: "danger" },
    CLAIMED: { label: "Récupérée", tone: "info" },
    REVOKED: { label: "Révoquée", tone: "danger" },
  },
  reclamation: {
    PENDING: { label: "En attente", tone: "warning" },
    RESOLVED: { label: "Traitée", tone: "success" },
  },
  internship: {
    PENDING: { label: "Nouveau", tone: "info" },
    REVIEWING: { label: "En cours", tone: "warning" },
    ACCEPTED: { label: "Accepté", tone: "success" },
    REJECTED: { label: "Refusé", tone: "danger" },
    ARCHIVED: { label: "Archivé", tone: "neutral" },
  },
  correction: {
    PENDING: { label: "En attente", tone: "warning" },
    APPROVED: { label: "Approuvée", tone: "success" },
    REJECTED: { label: "Rejetée", tone: "danger" },
  },
  exam: {
    DRAFT: { label: "Brouillon", tone: "neutral" },
    PUBLISHED: { label: "En ligne", tone: "success" },
    SCHEDULED: { label: "Programmé", tone: "info" },
    ARCHIVED: { label: "Archivé", tone: "warning" },
  },
};

/** Statut inconnu : neutre et affiché tel quel (jamais déguisé en « En attente »). */
export function getStatusMeta(domain: StatusDomain, status: string): StatusMeta {
  return STATUS_META[domain][status] ?? { label: status, tone: "neutral" };
}
