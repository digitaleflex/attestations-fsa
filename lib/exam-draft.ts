import { getRedis, isRedisReady } from "@/lib/redis";

/**
 * Brouillon d'examen (candidat).
 *
 * `revision` est un compteur MONOTONE produit par le client à chaque
 * modification. Le serveur ne stocke une version que si sa révision est
 * >= celle déjà stockée : deux sauvegardes qui finissent dans l'ordre
 * inverse ne peuvent pas écraser la plus récente. Les brouillons historiques
 * (sans révision) sont traités comme révision 0.
 *
 * `lastSync` porte l'horodatage de la DERNIÈRE MODIFICATION DU CANDIDAT
 * (et non l'heure de réception serveur, désormais dans `syncedAt`) : c'est
 * cette valeur qui sert de départage déterministe à la restauration.
 */
export interface ExamDraft {
  answers: Record<string, string>;
  timeRemaining: number;
  currentPart: number;
  lastSync: string;
  revision?: number;
  updatedAt?: string;
  syncedAt?: string;
}

export const DRAFT_TTL_SECONDS = 86_400; // 24 h
export const MAX_DRAFT_BYTES = 256_000;
export const MAX_DRAFT_ENTRIES = 1_000;
export const MAX_DRAFT_TEXT_LENGTH = 20_000;

/** Révision d'un brouillon, bornée et normalisée (0 pour l'historique). */
export function draftRevision(draft: unknown): number {
  const value = (draft as { revision?: unknown } | null)?.revision;
  if (
    typeof value !== "number" ||
    !Number.isSafeInteger(value) ||
    value < 0
  ) {
    return 0;
  }
  return value;
}

export function isValidExamDraft(value: unknown): value is ExamDraft {
  if (value === null || typeof value !== "object" || Array.isArray(value)) {
    return false;
  }
  const draft = value as Partial<ExamDraft>;
  if (
    typeof draft.timeRemaining !== "number" ||
    !Number.isFinite(draft.timeRemaining) ||
    draft.timeRemaining < 0 ||
    typeof draft.currentPart !== "number" ||
    !Number.isInteger(draft.currentPart) ||
    draft.currentPart < 1 ||
    draft.currentPart > 100 ||
    typeof draft.lastSync !== "string" ||
    Number.isNaN(Date.parse(draft.lastSync)) ||
    draft.answers === null ||
    typeof draft.answers !== "object" ||
    Array.isArray(draft.answers)
  ) {
    return false;
  }

  if (
    draft.revision !== undefined &&
    (!Number.isSafeInteger(draft.revision) || draft.revision < 0)
  ) {
    return false;
  }
  if (
    draft.updatedAt !== undefined &&
    (typeof draft.updatedAt !== "string" ||
      Number.isNaN(Date.parse(draft.updatedAt)))
  ) {
    return false;
  }
  if (
    draft.syncedAt !== undefined &&
    (typeof draft.syncedAt !== "string" ||
      Number.isNaN(Date.parse(draft.syncedAt)))
  ) {
    return false;
  }

  const entries = Object.entries(draft.answers);
  if (entries.length > MAX_DRAFT_ENTRIES) return false;
  if (
    entries.some(
      ([key, answer]) =>
        key.length === 0 ||
        key.length > 128 ||
        typeof answer !== "string" ||
        answer.length > MAX_DRAFT_TEXT_LENGTH,
    )
  ) {
    return false;
  }
  try {
    // `Buffer.byteLength` compte les accents/Unicode en UTF-8 réel : une
    // réponse de 20 000 caractères accents inclus peut dépasser 20 000 octets.
    return Buffer.byteLength(JSON.stringify(draft), "utf8") <= MAX_DRAFT_BYTES;
  } catch {
    return false;
  }
}

function draftKey(examId: string, userId: string): string {
  return `exam:draft:${examId}:${userId}`;
}

/**
 * Écriture conditionnelle ATOMIQUE : `SET ... EX <ttl>` uniquement si la
 * révision entrante n'est pas plus ancienne que celle stockée. Le script
 * Lua tourne aussi bien sur Upstash HTTP que sur un Redis natif
 * (`adaptNativeClient` retire le shebang Upstash avant `eval`).
 */
const CONDITIONAL_SET_SCRIPT = `
local raw = redis.call('GET', KEYS[1])
local incoming = tonumber(ARGV[2]) or 0
if raw then
  local ok, decoded = pcall(cjson.decode, raw)
  if ok and type(decoded) == 'table' then
    local stored = tonumber(decoded.revision) or 0
    if stored > incoming then
      return {0, tostring(stored)}
    end
  end
end
redis.call('SET', KEYS[1], ARGV[1], 'EX', tonumber(ARGV[3]) or 86400)
return {1, tostring(incoming)}
`;

export interface SaveDraftOutcome {
  saved: boolean;
  /** Une version plus récente existe déjà : ne pas l'écraser. */
  stale: boolean;
  /** Version actuellement stockée (utile au client pour se resynchroniser). */
  draft: ExamDraft | null;
}

const NOT_SAVED: SaveDraftOutcome = { saved: false, stale: false, draft: null };

export async function saveDraft(
  examId: string,
  userId: string,
  draft: ExamDraft,
): Promise<SaveDraftOutcome> {
  // Validation AVANT toute écriture : un payload invalide ne détruit jamais
  // le dernier brouillon valide.
  if (!isValidExamDraft(draft)) return NOT_SAVED;

  const redis = isRedisReady() ? getRedis() : null;
  if (!redis) return NOT_SAVED;

  const incoming: ExamDraft = {
    ...draft,
    answers: Object.fromEntries(Object.entries(draft.answers)),
    revision: draftRevision(draft),
    lastSync: draft.lastSync,
    syncedAt: new Date().toISOString(),
  };
  // La validation porte sur la valeur exacte qui sera stockée (ajout de
  // `syncedAt` compris).
  if (!isValidExamDraft(incoming)) return NOT_SAVED;

  const key = draftKey(examId, userId);
  const payload = JSON.stringify(incoming);

  try {
    if (typeof redis.eval === "function") {
      const result = await redis.eval(
        CONDITIONAL_SET_SCRIPT,
        [key],
        [payload, String(incoming.revision), String(DRAFT_TTL_SECONDS)],
      );
      const accepted = Array.isArray(result)
        ? Number(result[0]) >= 1 || result[0] === true
        : Number(result) >= 1 || result === true;
      if (accepted) {
        return { saved: true, stale: false, draft: incoming };
      }
      // Refus atomique : on renvoie la version qui a gagné, sans l'écraser.
      const current = await loadDraft(examId, userId);
      return { saved: false, stale: true, draft: current };
    }

    // Repli pour un client Redis minimal (sans `eval`) : contrôle puis
    // écriture. La file côté client et la révision garantissent l'essentiel.
    const current = await loadDraft(examId, userId);
    if (current && draftRevision(current) > (incoming.revision ?? 0)) {
      return { saved: false, stale: true, draft: current };
    }
    await redis.set(key, payload, { ex: DRAFT_TTL_SECONDS });
    return { saved: true, stale: false, draft: incoming };
  } catch (error) {
    console.error("[DRAFT SAVE ERROR]", error);
    return NOT_SAVED;
  }
}

export interface DraftLoadOutcome {
  draft: ExamDraft | null;
  /** Redis injoignable/non configuré : distinguer « vide » de « indisponible ». */
  available: boolean;
}

export async function loadDraftWithStatus(
  examId: string,
  userId: string,
): Promise<DraftLoadOutcome> {
  const redis = isRedisReady() ? getRedis() : null;
  if (!redis) return { draft: null, available: false };
  try {
    const raw = await redis.get(draftKey(examId, userId));
    // Upstash désérialise automatiquement le JSON, ioredis renvoie une
    // chaîne : accepter les deux formes sans jamais tronquer le texte.
    const parsed =
      typeof raw === "string" ? (JSON.parse(raw) as ExamDraft) : (raw as ExamDraft | null);
    const draft = parsed ?? null;
    // Une valeur corrompue est ignorée, mais elle n'est PAS supprimée : on
    // ne détruit pas une donnée même invalide sans accord explicite.
    return { draft: isValidExamDraft(draft) ? draft : null, available: true };
  } catch (error) {
    console.error("[DRAFT LOAD ERROR]", error);
    return { draft: null, available: false };
  }
}

export async function loadDraft(
  examId: string,
  userId: string,
): Promise<ExamDraft | null> {
  return (await loadDraftWithStatus(examId, userId)).draft;
}

export async function deleteDraft(
  examId: string,
  userId: string,
): Promise<boolean> {
  const redis = isRedisReady() ? getRedis() : null;
  if (!redis) return false;
  try {
    await redis.del(draftKey(examId, userId));
    return true;
  } catch (error) {
    console.error("[DRAFT DELETE ERROR]", error);
    return false;
  }
}
