/**
 * #477 — Supervision des sessions actives (lecture admin des brouillons).
 *
 * Ce module est la SEULE interface de lecture du brouillon Redis côté admin :
 *
 *   readDraftSync(examId, userId, status, expiresAt)
 *       → métadonnées de synchronisation (jamais les réponses) pour la liste ;
 *   readAdminDraftView(examId, userId, status, expiresAt)
 *       → réponses de la dernière version SYNCHRONISÉE, uniquement pour une
 *         session encore ouverte, et uniquement après `canAdminViewLiveDrafts`.
 *
 * Contrat pour les autres chantiers (draft #479 / submit #474-#480) :
 * - l'appelant transmet TOUJOURS l'`examId` et le `userId` résolus depuis la
 *   ligne `ExamSession` sélectionnée en base, jamais depuis la query string ;
 * - la clé Redis (`exam:draft:<examId>:<userId>`) reste encapsulée dans
 *   `lib/exam-draft.ts` et n'est ni retournée ni journalisée ici ;
 * - le résultat ne contient ni note, ni barème, ni bonne réponse, ni
 *   observation : la route de correction reste l'unique source de ces données.
 */

import { loadDraft, type ExamDraft } from "@/lib/exam-draft";
import { isRedisReady } from "@/lib/redis";
import { canDraft } from "@/lib/exams/session-status";

/** Catégories canoniques affichées à l'administration. */
export const LIVE_SESSION_STATUSES = [
  "DRAFT",
  "IN_PROGRESS",
  "PENDING_REVIEW",
  "GRADED",
  "EXPIRED",
  "ABANDONED",
] as const;

export type LiveSessionStatus = (typeof LIVE_SESSION_STATUSES)[number];

export type DraftSyncReason =
  | "NO_DRAFT"
  | "REDIS_UNAVAILABLE"
  | "SESSION_LOCKED";

/** Au-delà de ce délai, on signale que des réponses peuvent ne pas être visibles. */
export const DRAFT_STALE_AFTER_MS = 2 * 60_000;

export const UNSYNCED_WARNING =
  "Les réponses non synchronisées peuvent ne pas être visibles.";

export interface DraftSyncInfo {
  /** Une version valide a été réellement synchronisée dans Redis. */
  synced: boolean;
  /** Horodatage de la dernière sauvegarde réussie (jamais une date de soumission). */
  lastSync: string | null;
  currentPart: number | null;
  /** Clés de questions/parties avec une réponse non vide — jamais les valeurs. */
  answeredKeys: string[];
  answeredCount: number;
  /** Dernière synchro absente ou trop ancienne. */
  stale: boolean;
  reason: DraftSyncReason | null;
  warning: string | null;
}

export interface DraftAnswersView {
  answers: Record<string, string>;
  currentPart: number;
  timeRemaining: number;
  lastSync: string;
}

export interface AdminDraftReadResult {
  available: boolean;
  reason: DraftSyncReason | null;
  draft: DraftAnswersView | null;
}

export interface LiveSessionSource {
  status: string;
  expiresAt?: Date | string | null;
}

export interface PartProgress {
  order: number;
  answered: number;
  total: number;
}

const ACTIVE_STATUSES = ["IN_PROGRESS", "PENDING"] as const;

function isExpired(
  session: LiveSessionSource,
  now: Date,
): boolean {
  if (session.status === "EXPIRED") return true;
  if (!session.expiresAt) return false;
  const deadline =
    session.expiresAt instanceof Date
      ? session.expiresAt.getTime()
      : Date.parse(session.expiresAt);
  return Number.isFinite(deadline) && now.getTime() > deadline;
}

function isLiveDraftable(session: LiveSessionSource, now: Date): boolean {
  return (
    canDraft(session.status) &&
    ACTIVE_STATUSES.includes(session.status as (typeof ACTIVE_STATUSES)[number]) &&
    !isExpired(session, now)
  );
}

function nonEmptyAnswerKeys(answers: Record<string, string>): string[] {
  return Object.entries(answers)
    .filter(([, value]) => typeof value === "string" && value.trim().length > 0)
    .map(([key]) => key);
}

function emptySync(reason: DraftSyncReason, warning: string | null): DraftSyncInfo {
  return {
    synced: false,
    lastSync: null,
    currentPart: null,
    answeredKeys: [],
    answeredCount: 0,
    stale: reason !== "SESSION_LOCKED",
    reason,
    warning,
  };
}

/**
 * Lis Redis pour la LISTE : métadonnées uniquement. Une panne Redis dégrade
 * l'affichage (avertissement) mais ne fait jamais échouer la supervision.
 */
export async function readDraftSync(
  examId: string,
  userId: string,
  session: LiveSessionSource,
  now: Date = new Date(),
): Promise<DraftSyncInfo> {
  if (!isLiveDraftable(session, now)) {
    return emptySync("SESSION_LOCKED", null);
  }
  if (!isRedisReady()) {
    return emptySync("REDIS_UNAVAILABLE", UNSYNCED_WARNING);
  }

  let draft: ExamDraft | null = null;
  try {
    // `loadDraft` valide le contenu et applique le TTL Redis : un brouillon
    // expiré ou corrompu revient null et n'est jamais présenté comme synchronisé.
    draft = await loadDraft(examId, userId);
  } catch (error) {
    console.error("[ADMIN DRAFT SYNC ERROR]", error);
    return emptySync("NO_DRAFT", UNSYNCED_WARNING);
  }
  if (!draft) {
    return emptySync("NO_DRAFT", UNSYNCED_WARNING);
  }

  const answeredKeys = nonEmptyAnswerKeys(draft.answers);
  const lastSyncMs = Date.parse(draft.lastSync);
  const stale =
    !Number.isFinite(lastSyncMs) ||
    now.getTime() - lastSyncMs > DRAFT_STALE_AFTER_MS;

  return {
    synced: true,
    lastSync: draft.lastSync,
    currentPart: draft.currentPart,
    answeredKeys,
    answeredCount: answeredKeys.length,
    stale,
    reason: null,
    warning: stale ? UNSYNCED_WARNING : null,
  };
}

/**
 * Lis Redis pour le DÉTAIL : réponses de la dernière version synchronisée.
 * Refuse toute session soumise/expirée/archivée, même si une clé Redis
 * résiduelle existait encore (soumission concurrente ou suppression en échec).
 */
export async function readAdminDraftView(
  examId: string,
  userId: string,
  session: LiveSessionSource,
  now: Date = new Date(),
): Promise<AdminDraftReadResult> {
  if (!isLiveDraftable(session, now)) {
    return { available: false, reason: "SESSION_LOCKED", draft: null };
  }
  if (!isRedisReady()) {
    return { available: false, reason: "REDIS_UNAVAILABLE", draft: null };
  }

  let draft: ExamDraft | null = null;
  try {
    draft = await loadDraft(examId, userId);
  } catch (error) {
    console.error("[ADMIN DRAFT VIEW ERROR]", error);
    return { available: false, reason: "REDIS_UNAVAILABLE", draft: null };
  }
  if (!draft) {
    return { available: false, reason: "NO_DRAFT", draft: null };
  }

  return {
    available: true,
    reason: null,
    draft: {
      answers: draft.answers,
      currentPart: draft.currentPart,
      timeRemaining: draft.timeRemaining,
      lastSync: draft.lastSync,
    },
  };
}

/**
 * Politique d'accès : seuls les administrateurs peuvent consulter une copie
 * EN COURS (données personnelles en cours de saisie). Lorsque
 * `ADMIN_LIVE_DRAFT_VIEWER_IDS` est configuré, la consultation du contenu du
 * brouillon est réservée à cette liste d'IDs admin — les autres admins voient
 * la liste des sessions et les métadonnées, mais pas les réponses.
 * `getAdminUser` garantit déjà session valide, rôle admin/ID autorisé et
 * compte non bloqué : cette fonction est un garde-fou complémentaire.
 */
export function canAdminViewLiveDrafts(
  admin: { id: string; role?: unknown } | null | undefined,
): boolean {
  if (!admin) return false;
  const allowedIds = (process.env.ADMIN_LIVE_DRAFT_VIEWER_IDS ?? "")
    .split(",")
    .map((id) => id.trim())
    .filter(Boolean);
  // Fail-closed : sans politique explicite, PERSONNE ne lit le contenu d'une
  // copie en cours (le rôle admin seul ne suffit pas à l'ouvrir).
  if (allowedIds.length === 0) return false;
  return allowedIds.includes(admin.id);
}

/** Progression par partie, calculée à partir des clés de réponses uniquement. */
export function buildPartProgress(
  parts: Array<{ order: number; id: string; questions: Array<{ id: string }> }>,
  answeredKeys: string[],
): PartProgress[] {
  const keys = new Set(answeredKeys);
  return parts.map((part) => {
    const questionIds = part.questions.map((question) => question.id);
    const answered = questionIds.filter((id) => keys.has(id)).length;
    // Les parties rédactionnelles stockent leur texte sous `part<order>`.
    const freeTextKey = `part${part.order}`;
    return {
      order: part.order,
      answered: answered + (keys.has(freeTextKey) ? 1 : 0),
      total: questionIds.length || (keys.has(freeTextKey) ? 1 : 0),
    };
  });
}

/** Catégorie métier affichée : jamais une soumission pour un brouillon. */
export function classifyLiveSession(
  session: LiveSessionSource,
  sync: DraftSyncInfo,
  now: Date = new Date(),
): LiveSessionStatus {
  switch (session.status) {
    case "PENDING_REVIEW":
      return "PENDING_REVIEW";
    case "GRADED":
    case "COMPLETED":
      return "GRADED";
    case "ARCHIVED":
      return "ABANDONED";
    case "EXPIRED":
      return "EXPIRED";
    default:
      break;
  }
  if (isExpired(session, now)) return "EXPIRED";
  // Un brouillon Redis synchronisé caractérise une session en composition ;
  // sans brouillon, la session reste `IN_PROGRESS` avec avertissement.
  return sync.synced && sync.answeredCount > 0 ? "DRAFT" : "IN_PROGRESS";
}

/** Filtre `statut` → prédicat Prisma partiel (les catégories dépendant de Redis
 * sont affinées après la lecture du brouillon dans la route de liste). */
export function liveStatusToPrismaWhere(
  status: LiveSessionStatus,
  now: Date = new Date(),
): Record<string, unknown> {
  switch (status) {
    case "PENDING_REVIEW":
      return { status: "PENDING_REVIEW" };
    case "GRADED":
      return { status: { in: ["GRADED", "COMPLETED"] } };
    case "EXPIRED":
      return {
        OR: [
          { status: "EXPIRED" },
          { status: { in: [...ACTIVE_STATUSES] }, expiresAt: { lt: now } },
        ],
      };
    case "ABANDONED":
      return { status: "ARCHIVED" };
    default:
      return { status: { in: [...ACTIVE_STATUSES] } };
  }
}
