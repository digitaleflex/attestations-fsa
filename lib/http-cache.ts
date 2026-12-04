/**
 * Politique HTTP des réponses privées (issue #489).
 *
 * Les Route Handlers GET de Next.js ne sont pas mis en cache par Next, mais
 * les réponses contenant profil, identité, examens, résultats ou documents
 * doivent porter une politique explicite contre les caches navigateur et
 * intermédiaires. Ne jamais appliquer un cache partagé à une réponse qui
 * dépend d'une session.
 */
export function privateNoStoreHeaders(): Record<string, string> {
  return { "Cache-Control": "private, no-store, max-age=0" };
}
