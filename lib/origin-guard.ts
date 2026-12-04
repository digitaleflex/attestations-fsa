/**
 * Contrôle d'ORIGINE pour les mutations d'API hors `/api/auth/*`.
 *
 * Better Auth valide déjà l'origine sur ses propres routes via
 * `trustedOrigins`. Les autres routes (`/api/user`, `/api/admin`,
 * `/api/internal`…) ne reposaient que sur `SameSite=Lax`. Ce garde-fou
 * applique la même idée sans charger `lib/auth` (Prisma/Better Auth) dans le
 * middleware : une origine présente mais hostile est rejetée en 403, une
 * requête SANS en-tête Origin (client serveur, cron, tests) passe — le cookie
 * de session reste protégé par `SameSite`.
 */

export type OriginGuardEnv = {
  NODE_ENV?: string;
  APP_URL?: string;
  BETTER_AUTH_URL?: string;
  NEXT_PUBLIC_APP_URL?: string;
  BETTER_AUTH_TRUSTED_ORIGINS?: string;
  AUTH_TRUSTED_ORIGINS?: string;
};

function canonicalOrigin(raw: string | undefined | null): string | null {
  if (!raw) return null;
  const value = raw.trim();
  if (!value || value.includes("*") || /\s/.test(value)) return null;
  try {
    const url = new URL(value);
    if (url.protocol !== "http:" && url.protocol !== "https:") return null;
    if (!url.hostname) return null;
    return url.origin;
  } catch {
    return null;
  }
}

function splitOrigins(value: string | undefined): string[] {
  return value ? value.split(",").map((entry) => entry.trim()).filter(Boolean) : [];
}

function isLoopbackOrigin(origin: string): boolean {
  return /^https?:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/.test(origin);
}

/**
 * `true` si la mutation peut être acceptée. Une origine invalide ou hors
 * allowlist est refusée. En production, le HTTP en clair est interdit sans
 * exception ; en développement, localhost/127.0.0.1 sont tolérés sur tous
 * les ports (dev server, E2E sur 3100, proxy local).
 */
export function isAllowedMutationOrigin(
  originHeader: string | null | undefined,
  env: OriginGuardEnv = process.env as OriginGuardEnv,
  requestHost: string | null | undefined = null,
): boolean {
  if (!originHeader) return true;
  const origin = canonicalOrigin(originHeader);
  if (!origin) return false;

  const isProduction = env.NODE_ENV === "production";
  if (!isProduction && isLoopbackOrigin(origin)) return true;
  if (isProduction && origin.startsWith("http://")) return false;

  // Même origine que l'hôte visé : protège contre un décalage entre le
  // domaine configuré et le domaine effectivement servi (#305), sans ouvrir
  // quoi que ce soit à un tiers (un navigateur envoie toujours Host = site
  // visité, et les cookies de session sont liés à ce site).
  if (requestHost) {
    const scheme = origin.startsWith("https:") ? "https" : "http";
    if (canonicalOrigin(`${scheme}://${requestHost}`) === origin) return true;
  }

  const configured = [
    env.APP_URL,
    env.BETTER_AUTH_URL,
    env.NEXT_PUBLIC_APP_URL,
    ...splitOrigins(env.BETTER_AUTH_TRUSTED_ORIGINS),
    ...splitOrigins(env.AUTH_TRUSTED_ORIGINS),
  ]
    .map(canonicalOrigin)
    .filter((value): value is string => value !== null);

  return configured.includes(origin);
}
