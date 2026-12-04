"use client";

/**
 * Le code FSA complet n'est jamais renvoyé par les endpoints de lecture :
 * on le demande explicitement, au moment où le candidat révèle ou copie.
 */
export async function revealFsaCode(): Promise<string> {
  const res = await fetch("/api/user/fsa-code/reveal", { method: "POST" });
  if (!res.ok) throw new Error("Révélation refusée");
  const data: unknown = await res.json();
  const code =
    typeof data === "object" && data !== null && "fsaCode" in data
      ? (data as { fsaCode?: unknown }).fsaCode
      : null;
  if (typeof code !== "string" || !code) throw new Error("Code indisponible");
  return code;
}
