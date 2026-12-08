import { toast } from "sonner";

export class ApiError extends Error {
  status: number;
  details?: unknown;
  code?: string;
  /** Échéance ISO après laquelle réessayer (réponses 429). */
  retryAfter?: string;
  /** Délai d'attente en secondes (réponses 429). */
  retryAfterSeconds?: number;

  constructor(
    message: string,
    status: number,
    details?: unknown,
    code?: string,
    retryAfter?: string,
    retryAfterSeconds?: number,
  ) {
    super(message);
    this.name = "ApiError";
    this.status = status;
    this.details = details;
    this.code = code;
    this.retryAfter = retryAfter;
    this.retryAfterSeconds = retryAfterSeconds;
  }
}

export async function apiFetch<T = unknown>(
  url: string,
  options: RequestInit = {},
  notify: boolean = true,
): Promise<T> {
  // #142 A1 — couche CSRF factice retirée : le cookie csrf_token n'était
  // jamais posé ni validé côté serveur. La protection réelle est double :
  // allowlist `trustedOrigins` (en-tête Origin, contrôlé par Better Auth sur
  // /api/auth/*) et SameSite=Lax du cookie de session. Voir #285 et
  // lib/auth.ts (trustedOrigins) et lib/origin-guard.ts (mutations d'API).
  const headers: Record<string, string> = {
    "Content-Type": "application/json",
    ...((options.headers as Record<string, string>) || {}),
  };

  try {
    const res = await fetch(url, {
      ...options,
      headers,
    });

    let data: unknown = {};
    const contentType = res.headers.get("content-type");
    if (contentType && contentType.includes("application/json")) {
      data = await res.json();
    }

    if (!res.ok) {
      const errorData = data as {
        message?: string;
        error?: string;
        details?: unknown;
        code?: string;
        retryAfter?: string;
        retryAfterSeconds?: number;
      };
      const errorMsg =
        errorData.message || errorData.error || `Erreur ${res.status}`;
      const errorDetails = errorData.details ?? null;
      const errorCode = errorData.code ?? undefined;
      const retryAfter =
        typeof errorData.retryAfter === "string" ? errorData.retryAfter : undefined;
      const retryAfterSeconds =
        typeof errorData.retryAfterSeconds === "number"
          ? errorData.retryAfterSeconds
          : undefined;

      if (notify) {
        toast.error(errorMsg, {
          description: errorCode ? `Code: ${errorCode}` : undefined,
        });
      }

      throw new ApiError(
        errorMsg,
        res.status,
        errorDetails,
        errorCode ?? undefined,
        retryAfter,
        retryAfterSeconds,
      );
    }

    return data as T;
  } catch (error: unknown) {
    if (error instanceof ApiError) {
      throw error;
    }
    const msg =
      error instanceof Error
        ? error.message
        : "Une erreur inattendue est survenue";
    if (notify) toast.error(msg);
    throw new ApiError(msg, 500);
  }
}
