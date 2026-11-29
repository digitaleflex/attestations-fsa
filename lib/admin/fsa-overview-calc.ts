/**
 * Calculs PURS du tableau de suivi « Codes FSA et rappels » (aucun accès base).
 */

/** Heure du passage quotidien (workflow `fsa-code-reminders.yml` : `0 8 * * *`, UTC). */
export const SCHEDULED_HOUR_UTC = 8;

/** Prochain passage planifié, strictement après `now`. */
export function nextScheduledRun(now: Date): Date {
  const next = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate(), SCHEDULED_HOUR_UTC, 0, 0, 0));
  if (next.getTime() <= now.getTime()) next.setUTCDate(next.getUTCDate() + 1);
  return next;
}

/** Pourcentage entier borné à 0–100 ; 0 si le total est nul ou inconnu. */
export function percentOf(part: number | null, total: number | null): number {
  if (part === null || total === null || total <= 0) return 0;
  return Math.max(0, Math.min(100, Math.round((part / total) * 100)));
}

export interface FunnelCounts {
  candidates: number | null;
  verified: number | null;
  withCode: number | null;
  codeSent: number | null;
  codeUsed: number | null;
}

export interface FunnelStep {
  key: "candidates" | "verified" | "withCode" | "codeSent" | "codeUsed";
  label: string;
  count: number | null;
  /** Part du total des candidats (les étapes ne sont pas strictement emboîtées : un compte avec attestation n'a pas besoin de code). */
  percent: number;
}

export function buildFunnel(counts: FunnelCounts): FunnelStep[] {
  const total = counts.candidates;
  const step = (key: FunnelStep["key"], label: string, count: number | null): FunnelStep => ({
    key,
    label,
    count,
    percent: key === "candidates" ? (count === null ? 0 : 100) : percentOf(count, total),
  });
  return [
    step("candidates", "Candidats inscrits", counts.candidates),
    step("verified", "E-mail confirmé", counts.verified),
    step("withCode", "Code FSA attribué", counts.withCode),
    step("codeSent", "Code envoyé par e-mail", counts.codeSent),
    step("codeUsed", "Code utilisé pour se connecter", counts.codeUsed),
  ];
}

/** « 2 / 6 » ; « – » si le plafond est inconnu. */
export function reminderProgress(sent: number, max: number): string {
  return max > 0 ? `${Math.min(sent, max)} / ${max}` : "–";
}

export interface SealCounts {
  available: boolean;
  checked: number;
  mismatching: number;
}

export type SealHealth = "unavailable" | "ok" | "attention" | "empty";

export function sealHealth(seals: SealCounts): SealHealth {
  if (!seals.available) return "unavailable";
  if (seals.checked === 0) return "empty";
  return seals.mismatching > 0 ? "attention" : "ok";
}
