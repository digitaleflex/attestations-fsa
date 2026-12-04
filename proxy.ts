import { type NextRequest, NextResponse } from "next/server";
import { randomUUID } from "node:crypto";
// `lib/rate-limit` est volontairement autonome (ni Prisma, ni Better Auth) :
// il est chargé par le proxy. L'identité client vient de là, pas de
// `lib/api-auth` (qui tirerait `lib/auth` dans le bundle du proxy).
import {
  applyRateLimit,
  applyRateLimitByUser,
  getSessionBucket,
} from "@/lib/rate-limit";
import { isAllowedMutationOrigin } from "@/lib/origin-guard";

// #287 — Rate limit des endpoints d'authentification.
/**
 * `/api/auth/*` (Better Auth : sign-in, sign-up, request-password-reset…) est
 * exclu de tout pré-filtre de session : rien n'y était limité, et
 * `lib/auth.ts` n'est volontairement pas touché. La protection est donc posée
 * ici, en amont du gestionnaire : double comptage IP (via le proxy de
 * confiance) + seau de session (haché, non forgeable).
 *
 * `/api/auth/fsa-login` est laissé de côté : la route applique déjà son propre
 * quota (par IP, et par IP+code sur la vérification d'OTP).
 */
const AUTH_RATE_LIMIT_PREFIX = "/api/auth";
const AUTH_RATE_LIMIT_EXCLUDED = [
  "/api/auth/fsa-login",
  "/api/auth/logout",
  // Lecture seule, appelée à CHAQUE chargement de page (Better Auth). La
  // compter épuise le quota `authEndpoint` partagé par IP et finit par refuser
  // les connexions légitimes : constaté en E2E (429 sur get-session, puis
  // sign-in bloqué). Rien à deviner ici — l'exclure ne retire aucune protection
  // anti-force-brute, qui reste portée par sign-in/sign-up/reset.
  "/api/auth/get-session",
  "/api/auth/session",
];

type AuthRateLimitType = "login" | "register" | "authEndpoint";

/**
 * #385 — Budgets distincts par point d'entrée :
 *  - connexion (`sign-in/*`) : `login`, 5 / 15 min par IP ;
 *  - inscription (`sign-up/*`) : `register`, 3 / 1 h par IP ;
 *  - le reste de `/api/auth/*` : `authEndpoint`, 20 / 5 min (+ seau session).
 *
 * L'admin login passe par le même `sign-in/email` que le login candidat : il
 * hérite donc du budget strict `login`, et `adminLogin` (mort) a été retiré.
 */
function getAuthRateLimitType(pathname: string): AuthRateLimitType | null {
  if (!pathname.startsWith(AUTH_RATE_LIMIT_PREFIX)) return null;
  if (AUTH_RATE_LIMIT_EXCLUDED.some((prefix) => pathname.startsWith(prefix))) {
    return null;
  }
  if (pathname.startsWith("/api/auth/sign-in")) return "login";
  if (pathname.startsWith("/api/auth/sign-up")) return "register";
  return "authEndpoint";
}

// Routes protégées
const ADMIN_ROUTES = ["/admin", "/api/admin"];

/**
 * Pages d'authentification admin accessibles SANS cookie de session.
 *
 * `/admin/2fa/verify` en fait partie : quand la 2FA est en attente, Better Auth
 * a SUPPRIMÉ le cookie de session et n'a émis qu'un cookie `two_factor`
 * (prefixé `better-auth.`). Exiger une session ici renvoie l'administrateur
 * vers `/admin/login` en boucle et le verrouille hors de son compte dès qu'il
 * active la 2FA. C'est le second facteur lui-même qui protège cette page : les
 * endpoints `POST /api/auth/two-factor/*` exigent le cookie `two_factor`.
 */
const ADMIN_UNAUTHENTICATED_PAGES = [
  "/admin/login",
  "/admin/register",
  "/admin/signup",
  "/admin/2fa/verify",
];

function isAdminUnauthenticatedPage(pathname: string): boolean {
  return ADMIN_UNAUTHENTICATED_PAGES.some(
    (route) => pathname === route || pathname.startsWith(`${route}/`),
  );
}
/**
 * Routes `/api/user/*` qui doivent rester accessibles SANS session :
 * le lien de confirmation d'e-mail est ouvert depuis la boîte mail, souvent
 * dans un navigateur où aucune session n'existe. La route valide elle-même
 * le jeton (usage unique, expiration, rate limit) et redirige vers les pages
 * de succès/erreur ; le proxy ne doit pas la court-circuiter en 401 JSON.
 */
const USER_UNAUTHENTICATED_API_ROUTES = ["/api/user/verify-email"];

const USER_ROUTES = [
  "/dashboard",
  "/exams",
  "/attestations",
  "/results",
  "/profile",
  "/internships",
  "/notifications",
  "/api/user",
];

/**
 * Middleware d'authentification (Architecture Senior / Optimistic Auth + garde-fous)
 *
 * Le middleware Edge ne peut pas interroger la DB (Prisma incompatible Edge sur Vercel),
 * donc il fait un pré-filtre rapide SANS DB :
 *  1. Présence du cookie de session Better Auth
 *  2. Plausibilité de sa VALEUR (non vide, longueur minimale, pas de placeholder)
 * S'il est absent ou manifestement invalide -> 401 JSON pour /api/*, redirection sinon.
 * S'il semble valide -> on laisse passer. Le Layout serveur / la route API
 * (via `@/lib/api-auth` -> `getAdminUser` / `getCurrentUser`) validera RÉELLEMENT
 * la session et le rôle en base de données.
 */

function getSessionCookieValue(request: NextRequest): string | null {
  const cookie =
    request.cookies.get("better-auth.session_token") ??
    request.cookies.get("__Secure-better-auth.session_token");
  return cookie?.value ?? null;
}

/**
 * Vérifie que la valeur du cookie ressemble à un vrai token de session.
 * Ne remplace PAS la validation DB, mais bloque les cookies vides/forgés
 * sans coût (0ms, pas de DB).
 */
export function isPlausibleSessionToken(
  value: string | null | undefined,
): boolean {
  if (!value) return false;
  const trimmed = value.trim();
  if (trimmed.length < 10) return false;
  if (trimmed === "null" || trimmed === "undefined") return false;
  return true;
}

function unauthorizedApiResponse() {
  return NextResponse.json(
    { message: "Non autorisé", code: "UNAUTHORIZED" },
    { status: 401 },
  );
}
export default async function proxy(request: NextRequest) {
  const { pathname } = request.nextUrl;

  // Canonicalisation FQDN : `domaine.` (point final) === `domaine` en DNS,
  // mais PAS en origin. Sans ça, navigation sur l'URL pointée => document
  // `https://hôte./`, cookies et CSRF sur un autre hôte, et Better Auth
  // répond `Invalid origin` en 403 (constaté le 2026-10-29). On ramène tout
  // le monde sur l'hôte canonique AVANT tout traitement (308 = méthode
  // préservée pour les rares POST directs).
  // `hostname` + `port` séparés : `nextUrl` porte le port INTERNE (3000)
  // derrière Traefik — `url.host = ...` seul le conservait et produisait
  // `https://hôte:3000/...` (constaté le 2026-10-29).
  const host = request.headers.get("host") ?? "";
  const dotted = host.match(/^(.*)\.(?::(\d+))?$/);
  if (dotted) {
    const url = request.nextUrl.clone();
    url.hostname = dotted[1];
    if (!dotted[2]) url.port = "";
    return NextResponse.redirect(url, 308);
  }

  // #290 — Nonce CSP unique par requête.
  // Généré ici et passé en header pour que les Server Components puissent
  // l'injecter dans les balises <script> et <style> inline.
  const nonce = randomUUID().replace(/-/g, "");
  // `unsafe-eval` est requis par React UNIQUEMENT en développement (reconstruction
  // des piles d'appels, Fast Refresh). Sans lui, l'hydratation échoue par
  // intermittence : les formulaires repartent en soumission GET native
  // (`/auth?email=&password=`) et rendent l'E2E instable. Jamais en production.
  const devEval = process.env.NODE_ENV !== "production" ? " 'unsafe-eval'" : "";
  const cspHeader = [
    "default-src 'self'",
    `script-src 'self' 'nonce-${nonce}' 'strict-dynamic'${devEval}`,
    `style-src 'self' 'unsafe-inline'`,
    "img-src 'self' data: blob:",
    "font-src 'self' data:",
    "connect-src 'self' https://api.resend.com https://*.upstash.io wss:",
    "frame-ancestors 'none'",
    // Aperçus Vercel uniquement : la barre d'outils Vercel s'affiche dans un
    // iframe vercel.live. Jamais en production (VPS), où VERCEL_ENV est absent.
    ...(process.env.VERCEL_ENV === "preview" ? ["frame-src 'self' https://vercel.live"] : []),
    "base-uri 'self'",
    "form-action 'self'",
  ].join("; ");

  // #11 (AUDIT_COMPLET) — contrôle d'origine des mutations hors `/api/auth/*`.
  // Better Auth couvre déjà ses routes ; ici on comble le vide sur les autres
  // endpoints authentifiés, qui ne reposaient que sur `SameSite=Lax`.
  // Une requête sans en-tête Origin (cron, serveur, tests) reste autorisée.
  if (
    pathname.startsWith("/api/") &&
    !pathname.startsWith("/api/auth/") &&
    ["POST", "PUT", "PATCH", "DELETE"].includes(request.method) &&
    !isAllowedMutationOrigin(
      request.headers.get("origin"),
      process.env,
      request.headers.get("host"),
    )
  ) {
    return NextResponse.json({ error: "Origine non autorisée" }, { status: 403 });
  }

  // 0. Rate limit des endpoints d'authentification (#287).
  // Bloc autonome et strictement local : il ne touche ni à la classification
  // des routes, ni à la logique de session/compte qui suit.
  const authLimitType = getAuthRateLimitType(pathname);
  if (authLimitType) {
    // Double comptage IP + session uniquement sur le seau générique, et
    // seulement quand une session existe. Les buckets `login` / `register`
    // sont par IP : ils couvrent la connexion et l'inscription anonymes.
    const sessionBucket = getSessionBucket(request);
    const rateLimit =
      authLimitType === "authEndpoint" && sessionBucket
        ? await applyRateLimitByUser(request, sessionBucket, authLimitType)
        : await applyRateLimit(request, authLimitType);
    if (!rateLimit.allowed) return rateLimit.response;
  }

  // 1. Ignorer les routes internes et publiques (pas de CSP renforcé)
  if (
    pathname.startsWith("/_next") ||
    pathname.startsWith("/api/auth") ||
    pathname.startsWith("/api/public") ||
    pathname === "/favicon.ico"
  ) {
    return NextResponse.next();
  }

  const isAdminRoute = ADMIN_ROUTES.some((route) => pathname.startsWith(route));
  const isUserRoute =
    USER_ROUTES.some((route) => pathname.startsWith(route)) &&
    !USER_UNAUTHENTICATED_API_ROUTES.some(
      (route) => pathname === route || pathname.startsWith(`${route}/`),
    );

  // Création d'un header personnalisé pour passer le pathname aux Server Components
  const requestHeaders = new Headers(request.headers);
  requestHeaders.set("x-pathname", pathname);
  requestHeaders.set("x-nonce", nonce);

  /** Ajoute le CSP + nonce à toute réponse sortante. */
  function withCsp(response: NextResponse): NextResponse {
    response.headers.set("Content-Security-Policy", cspHeader);
    return response;
  }

  // Si c'est une route publique, on passe avec CSP
  if (!isAdminRoute && !isUserRoute) {
    return withCsp(NextResponse.next({
      request: { headers: requestHeaders },
    }));
  }

  // 2. Vérification optimiste renforcée (0ms latency, pas de DB)
  // On vérifie la PRÉSENCE ET la plausibilité de la valeur du cookie.
  // Un cookie présent mais vide/trop court est traité comme absent.
  const sessionCookieValue = getSessionCookieValue(request);
  const hasSessionCookie = isPlausibleSessionToken(sessionCookieValue);

  const isApiRoute = pathname.startsWith("/api/");

  // 3. Logique Admin
  if (isAdminRoute) {
    if (isAdminUnauthenticatedPage(pathname)) {
      return withCsp(NextResponse.next({ request: { headers: requestHeaders } }));
    }

    if (!hasSessionCookie) {
      if (isApiRoute) return unauthorizedApiResponse();
      const loginUrl = new URL("/admin/login", request.url);
      loginUrl.searchParams.set("callbackUrl", pathname);
      return withCsp(NextResponse.redirect(loginUrl));
    }
  }

  // 4. Logique Utilisateur
  if (isUserRoute) {
    if (!hasSessionCookie) {
      if (isApiRoute) return unauthorizedApiResponse();
      const loginUrl = new URL("/auth", request.url);
      loginUrl.searchParams.set("callbackUrl", pathname);
      return withCsp(NextResponse.redirect(loginUrl));
    }
  }

  // On laisse passer vers le Layout/Page qui fera la validation DB sécurisée
  return withCsp(NextResponse.next({
    request: { headers: requestHeaders },
  }));
}

export const config = {
  matcher: [
    "/((?!_next/static|_next/image|favicon.ico|.*\\.(?:svg|png|jpg|jpeg|gif|webp|ico|css|js)$).*)",
  ],
};
