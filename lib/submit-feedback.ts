import { ApiError } from "@/lib/api-client";

/**
 * Messages d'erreur lisibles pour les dépôts qui échouent (pièce
 * d'identité, envois candidats). Chaque tentative reçoit un message
 * explicite et actionnable : cause probable + marche à suivre, jamais un
 * code brut.
 */

const FIELD_LABELS: Record<string, string> = {
  addressStreet: "la rue et le numéro",
  addressCity: "la ville",
  addressCountry: "le pays",
  identityDocType: "le type de pièce",
  identityDocKey: "le fichier de la pièce",
  file: "le fichier",
};

/** "dans 3 minutes" / "dans quelques secondes" à partir du 429 serveur. */
export function formatRetryDelay(error: ApiError): string {
  const seconds =
    typeof error.retryAfterSeconds === "number"
      ? error.retryAfterSeconds
      : error.retryAfter
        ? Math.max(0, Math.ceil((Date.parse(error.retryAfter) - Date.now()) / 1000))
        : null;
  if (seconds == null || Number.isNaN(seconds)) return "dans quelques minutes";
  if (seconds <= 45) return "dans quelques secondes";
  const minutes = Math.ceil(seconds / 60);
  return `dans ${minutes} minute${minutes > 1 ? "s" : ""}`;
}

function invalidFields(details: unknown): string[] {
  if (!Array.isArray(details)) return [];
  const labels = new Set<string>();
  for (const issue of details) {
    if (typeof issue !== "object" || issue === null) continue;
    const path = (issue as { path?: unknown }).path;
    const first = Array.isArray(path) ? path[0] : undefined;
    if (typeof first === "string" && FIELD_LABELS[first]) {
      labels.add(FIELD_LABELS[first]);
    }
  }
  return [...labels];
}

/**
 * Message clair pour un échec de dépôt de pièce d'identité (upload + PATCH),
 * avec le numéro de la tentative. Toujours actionnable.
 */
export function identitySubmitErrorMessage(error: unknown, attempt: number): string {
  const prefix = attempt > 1 ? `Échec d'envoi (tentative ${attempt}) : ` : "";
  if (error instanceof ApiError) {
    if (error.status === 429) {
      return (
        `${prefix}Trop de tentatives rapprochées, patientez ${formatRetryDelay(error)}. ` +
        `Astuce : préparez photo + adresse avant de recommencer, et évitez les connexions partagées (cybercafé) au moment de l'envoi.`
      );
    }
    if (error.status === 409 || error.code === "IDENTITY_DUPLICATE") {
      return (
        `${prefix}Cette pièce semble déjà liée à un autre dossier. ` +
        `Reprenez une photo différente (ou contactez l'administration) puis recommencez.`
      );
    }
    if (error.status === 401) {
      return `${prefix}Votre session a expiré. Reconnectez-vous puis recommencez l'envoi.`;
    }
    if (error.status === 403) {
      return `${prefix}${error.message} Passez par « Demander une correction » depuis votre profil.`;
    }
    if (error.status === 400) {
      const fields = invalidFields(error.details);
      if (/volumineux|5 Mo|taille/i.test(error.message)) {
        return (
          `${prefix}Photo trop lourde (5 Mo maximum). ` +
          `Reprenez la photo en qualité réduite ou compressez-la, puis recommencez.`
        );
      }
      if (/format|PDF|JPG|PNG|WebP/i.test(error.message)) {
        return `${prefix}Format accepté uniquement : PDF, JPG, PNG ou WebP. Convertissez le fichier puis recommencez.`;
      }
      if (fields.length > 0) {
        return `${prefix}Vérifiez ${fields.join(", ")} puis recommencez l'envoi.`;
      }
      return `${prefix}${error.message} Vérifiez chaque champ puis recommencez.`;
    }
    if (error.status >= 500) {
      return (
        `${prefix}Problème technique temporaire, rien n'est perdu. ` +
        `Attendez une minute puis recommencez.`
      );
    }
    return `${prefix}${error.message}`;
  }
  if (error instanceof Error) {
    // Erreurs clientes (fichier manquant, trop lourd, format refusé).
    if (/volumineux|5 Mo/i.test(error.message)) {
      return (
        `${prefix}Photo trop lourde (5 Mo maximum). ` +
        `Reprenez la photo en qualité réduite ou compressez-la, puis recommencez.`
      );
    }
    if (/Format accepté/i.test(error.message)) {
      return `${prefix}${error.message} Convertissez le fichier puis recommencez.`;
    }
    if (/réseau|connexion|fetch|Network|Failed to fetch/i.test(error.message)) {
      return (
        `${prefix}Connexion interrompue pendant l'envoi. ` +
        `Vérifiez votre connexion puis recommencez (votre brouillon est conservé).`
      );
    }
    return `${prefix}${error.message}`;
  }
  return `${prefix}Envoi impossible pour le moment. Vérifiez votre connexion puis recommencez.`;
}
