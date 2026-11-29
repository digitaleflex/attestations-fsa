"use client";

/**
 * Téléchargement du PDF officiel depuis le navigateur (#258).
 *
 * Aucun PDF n'est fabriqué côté client : le document est généré et scellé par
 * le serveur, stocké sous une clé versionnée, et le navigateur ne fait que
 * suivre la redirection vers l'URL signée de très courte durée de vie.
 *
 * La navigation est de premier niveau (et non un `fetch`) : le bucket est
 * privé et sans CORS, seul le téléchargement par le navigateur est garanti.
 */
import {
  attestationVerificationPath,
  isAttestationCode,
  officialPdfDownloadPath,
} from "@/lib/attestations/verification-url";

export { attestationVerificationPath, isAttestationCode, officialPdfDownloadPath };

/** Un document officiel n'est téléchargeable qu'une fois validé ou récupéré. */
export function isOfficialPdfDownloadable(status: string | null | undefined): boolean {
  return status === "VALIDATED" || status === "CLAIMED";
}

/**
 * Ouvre le téléchargement dans un nouvel onglet.
 *
 * On passe par un lien `<a target="_blank">` cliqué par programme, et non par
 * `window.open(..., "noopener,noreferrer")` : avec `noopener`, `window.open`
 * renvoie TOUJOURS `null` (norme HTML), même quand l'onglet s'est ouvert. Le
 * code prenait ce `null` pour un blocage et affichait « autorisez les pop-ups »
 * à tort, quel que soit le réglage du navigateur. Un clic de lien déclenché par
 * un geste de l'utilisateur n'est de toute façon pas traité comme un pop-up.
 *
 * @returns `false` uniquement si le code d'attestation est invalide. Un
 *          blocage éventuel du navigateur n'est pas détectable ici.
 */
export function startOfficialPdfDownload(code: string): boolean {
  if (!isAttestationCode(code)) return false;
  const link = document.createElement("a");
  link.href = officialPdfDownloadPath(code);
  link.target = "_blank";
  link.rel = "noopener noreferrer";
  link.style.display = "none";
  document.body.appendChild(link);
  try {
    link.click();
  } finally {
    link.remove();
  }
  return true;
}
