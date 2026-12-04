/**
 * Helpers de test partagés.
 *
 * `makeRequest` construit une fausse requête compatible avec le sous-ensemble
 * d'API utilisé par nos routes (`req.json()` et `req.headers.get(...)`).
 * Le type `NextRequest` est utilisé car certaines routes déclarent ce type
 * (les autres acceptent `Request`, dont `NextRequest` est un sous-type).
 */
import type { NextRequest } from "next/server";

export function makeRequest(
  body: unknown,
  headers: Record<string, string> = {},
  url = "http://localhost/",
): NextRequest {
  return {
    json: async () => body,
    url,
    headers: {
      get: (name: string) => headers[name.toLowerCase()] ?? null,
    },
  } as unknown as NextRequest;
}
