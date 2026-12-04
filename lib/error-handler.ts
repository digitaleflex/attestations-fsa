// lib/error-handler.ts
// Gestion centralisée et sécurisée des erreurs API
// Masque les détails sensibles en production
import { NextResponse } from "next/server";

interface ApiError {
  message: string;
  code?: string;
  details?: unknown;
}

interface ErrorContext {
  route?: string;
  userId?: string;
  operation?: string;
  ip?: string;
}

/**
 * Types d'erreurs connues avec codes HTTP associés
 *
 * Pas d'entrée `CSRF` : aucune validation de jeton n'existe dans ce dépôt
 * (le dépôt n'émet ni n'exige de jeton anti-CSRF). La protection contre les
 * requêtes cross-site est le contrôle d'origine `trustedOrigins` de Better
 * Auth sur `/api/auth/*`, qui rejette lui-même la requête en 403, plus
 * `SameSite=Lax`. Voir `lib/auth.ts` et `lib/origin-guard.ts`. Ne pas reintroduire
 * cette entrée : un code d'erreur pour une protection inexistante laisse
 * croire à un contrôle qui n'a pas lieu d'être.
 */
export const ErrorTypes = {
  VALIDATION: { code: "VALIDATION_ERROR", status: 400 },
  NOT_FOUND: { code: "NOT_FOUND", status: 404 },
  UNAUTHORIZED: { code: "UNAUTHORIZED", status: 401 },
  FORBIDDEN: { code: "FORBIDDEN", status: 403 },
  CONFLICT: { code: "CONFLICT", status: 409 },
  RATE_LIMIT: { code: "RATE_LIMIT_EXCEEDED", status: 429 },
  SERVER: { code: "INTERNAL_SERVER_ERROR", status: 500 },
} as const;

/**
 * Crée un objet d'erreur standardisé
 */
export function createError(
  type: keyof typeof ErrorTypes,
  message: string,
  details?: unknown,
): ApiError {
  return {
    message,
    code: ErrorTypes[type].code,
    details,
  };
}

/**
 * Message d'erreur générique pour le public
 */
const PUBLIC_ERROR_MESSAGE =
  "Une erreur est survenue. Veuillez réessayer plus tard.";

/**
 * Gère les erreurs de manière sécurisée
 * - Log les détails complets côté serveur
 * - Masque les informations sensibles en production
 * - Retourne un format d'erreur cohérent
 */
export function handleApiError(
  error: unknown,
  context?: ErrorContext,
): NextResponse {
  // Logger l'erreur complète (côté serveur uniquement) pour le debugging
  const isProduction = process.env.NODE_ENV === "production";
  const errorDetails = {
    timestamp: new Date().toISOString(),
    route: context?.route,
    operation: context?.operation,
    // En production, on masque les identifiants potentiellement sensibles.
    userId: isProduction ? undefined : context?.userId,
    ip: isProduction ? undefined : context?.ip,
    error: {
      message: error instanceof Error ? error.message : "Unknown error",
      name: error instanceof Error ? error.name : "Unknown",
      // Masque les stack traces en production.
      stack: isProduction ? undefined : (error instanceof Error ? error.stack : undefined),
    },
  };

  console.error("[API ERROR SEV-1]", JSON.stringify(errorDetails, null, 2));

  // Les erreurs 5xx sont journalisées ci-dessus (log serveur) — aucune
  // remontée vers un tiers.

  // 1. Erreurs métier connues (Toujours sécurisées à renvoyer)
  if (error instanceof ApiErrorImpl) {
    return NextResponse.json(
      {
        error: error.message,
        code: error.code,
        details: error.details,
      },
      { status: error.status },
    );
  }

  // 2. Gestion spécifique à l'environnement
  if (process.env.NODE_ENV === "development") {
    return NextResponse.json(
      {
        error: error instanceof Error ? error.message : PUBLIC_ERROR_MESSAGE,
        code: "INTERNAL_SERVER_ERROR_DEV",
        details: error instanceof Error ? error.stack : undefined,
        context,
      },
      { status: 500 },
    );
  }

  // 3. Fallback Production (Générique pour sécurité)
  return NextResponse.json(
    {
      error: PUBLIC_ERROR_MESSAGE,
      code: "INTERNAL_SERVER_ERROR",
    },
    { status: 500 },
  );
}

/**
 * Classe d'erreur API personnalisée
 * Permet de lever des erreurs métier avec statut HTTP
 */
export class ApiErrorImpl extends Error {
  code: string;
  status: number;
  details?: unknown;

  constructor(
    type: keyof typeof ErrorTypes,
    message: string,
    details?: unknown,
  ) {
    super(message);
    this.name = "ApiError";
    this.code = ErrorTypes[type].code;
    this.status = ErrorTypes[type].status;
    this.details = details;
  }
}

/**
 * Formatte une erreur de validation Zod
 */
export function formatValidationError(error: unknown): ApiError {
  // zod 4 expose les problèmes dans `issues` (l'alias `errors` de zod 3 a
  // disparu) ; on accepte les deux formes pour rester robuste.
  if (error && typeof error === "object" && ("issues" in error || "errors" in error)) {
    const zodError = error as {
      issues?: Array<{ path?: PropertyKey[]; message: string }>;
      errors?: Array<{ path?: PropertyKey[]; message: string }>;
    };
    const issues = zodError.issues ?? zodError.errors ?? [];
    return {
      message: "Validation échouée",
      code: "VALIDATION_ERROR",
      details: issues.map((e) => ({
        field: e.path?.map(String).join(".") || "unknown",
        message: e.message,
      })),
    };
  }

  return {
    message: "Entrée invalide",
    code: "VALIDATION_ERROR",
  };
}
