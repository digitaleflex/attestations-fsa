/**
 * Logique PARTAGÉE (pure, sans React) de l'autosauvegarde candidat.
 *
 * -révision monotone : une réponse plus ancienne ne peut pas écraser une
 *  réponse plus récente, côté client (file sérialisée) ET côté serveur.
 * -décision de restauration déterministe entre brouillon local et serveur.
 * -sérialisation JSON intacte : aucun trim, NFKC, ni découpage des textes.
 */

export interface DraftSnapshot {
  answers: Record<string, string>;
  timeRemaining: number;
  currentPart: number;
  /** Compteur monotone (horodatage + incrément en cas de même milliseconde). */
  revision: number;
  /** Date ISO de la dernière modification du candidat. */
  lastSync: string;
  syncedAt?: string;
}

export const DRAFT_DEBOUNCE_MS = 600;
export const DRAFT_FALLBACK_INTERVAL_MS = 15_000;
export const DRAFT_LOCAL_KEY_PREFIX = "exam-";
export const DRAFT_LOCAL_KEY_SUFFIX = "-draft";

export function localDraftKey(examId: string): string {
  return `${DRAFT_LOCAL_KEY_PREFIX}${examId}${DRAFT_LOCAL_KEY_SUFFIX}`;
}

export function normalizeRevision(value: unknown): number {
  return typeof value === "number" && Number.isSafeInteger(value) && value >= 0
    ? value
    : 0;
}

/** Révision strictement croissante, même pour deux frappes dans la même ms. */
export function nextRevision(previous: unknown, nowMs: number = Date.now()): number {
  return Math.max(normalizeRevision(previous) + 1, Math.trunc(nowMs));
}

function validTime(value: unknown): number {
  return typeof value === "string" && !Number.isNaN(Date.parse(value))
    ? Date.parse(value)
    : 0;
}

export function isValidDraftSnapshot(value: unknown): value is DraftSnapshot {
  if (value === null || typeof value !== "object" || Array.isArray(value)) {
    return false;
  }
  const draft = value as Partial<DraftSnapshot>;
  if (
    draft.answers === null ||
    typeof draft.answers !== "object" ||
    Array.isArray(draft.answers) ||
    typeof draft.timeRemaining !== "number" ||
    !Number.isFinite(draft.timeRemaining) ||
    typeof draft.currentPart !== "number" ||
    !Number.isFinite(draft.currentPart) ||
    typeof draft.lastSync !== "string" ||
    Number.isNaN(Date.parse(draft.lastSync))
  ) {
    return false;
  }
  return Object.values(draft.answers).every((answer) => typeof answer === "string");
}

export function parseLocalDraft(raw: string | null): DraftSnapshot | null {
  if (!raw) return null;
  try {
    const parsed: unknown = JSON.parse(raw);
    if (!isValidDraftSnapshot(parsed)) return null;
    return {
      answers: Object.fromEntries(Object.entries(parsed.answers)),
      timeRemaining: parsed.timeRemaining,
      currentPart: parsed.currentPart,
      revision: normalizeRevision(parsed.revision),
      lastSync: parsed.lastSync,
      ...(parsed.syncedAt ? { syncedAt: parsed.syncedAt } : {}),
    };
  } catch {
    return null;
  }
}

export function serializeLocalDraft(draft: DraftSnapshot): string {
  return JSON.stringify(draft);
}

export function sameAnswers(a: DraftSnapshot | null, b: DraftSnapshot | null): boolean {
  if (!a || !b) return a === b;
  const aKeys = Object.keys(a.answers);
  const bKeys = Object.keys(b.answers);
  if (aKeys.length !== bKeys.length) return false;
  return aKeys.every((key) => a.answers[key] === b.answers[key]);
}

export interface DraftChoice {
  chosen: DraftSnapshot;
  source: "local" | "server";
  /** Le brouillon retenu doit être poussé au serveur. */
  needsPush: boolean;
  /** Révisions égales mais contenus divergents : départage par date. */
  tieBreak: boolean;
}

/**
 * Règle déterministe :
 *   1. révision la plus haute ;
 *   2. à révision égale, `lastSync` (modification candidat) la plus tardive ;
 *   3. à date égale, le local gagne (il peut contenir une frappe non encore
 *      synchronisée) et est immédiatement repoussé au serveur.
 *
 * Un serveur « plus ancien » ne remplace jamais des réponses plus récentes.
 */
export function chooseDraft(
  local: DraftSnapshot | null,
  server: DraftSnapshot | null,
): DraftChoice | null {
  if (!local && !server) return null;
  if (!local) return { chosen: server!, source: "server", needsPush: false, tieBreak: false };
  if (!server) return { chosen: local, source: "local", needsPush: true, tieBreak: false };

  const localRevision = normalizeRevision(local.revision);
  const serverRevision = normalizeRevision(server.revision);
  let source: "local" | "server";
  let tieBreak = false;

  if (localRevision !== serverRevision) {
    source = localRevision > serverRevision ? "local" : "server";
  } else {
    const localTime = validTime(local.lastSync);
    const serverTime = validTime(server.lastSync);
    source = localTime >= serverTime ? "local" : "server";
    tieBreak = localTime === serverTime && !sameAnswers(local, server);
  }

  const needsPush =
    source === "local" &&
    (serverRevision < localRevision ||
      !sameAnswers(local, server) ||
      validTime(local.lastSync) > validTime(server.lastSync));

  return { chosen: source === "local" ? local : server, source, needsPush, tieBreak };
}

export interface SaveAck {
  saved: boolean;
  revision: number;
  code?: string;
}

export type DraftQueueState = "saving" | "saved" | "error";

export interface DraftQueueOptions {
  send: (snapshot: DraftSnapshot) => Promise<SaveAck>;
  onState?: (state: DraftQueueState, ack?: SaveAck, snapshot?: DraftSnapshot) => void;
  onStale?: (ack: SaveAck) => void;
}

/**
 * File d'écriture SÉRIALISÉE. Une seule requête en vol à la fois, et les
 * modifications survenues pendant un vol sont fusionnées dans une écriture
 * unique (la plus récente). Même si deux envois sont déclenchés en ordre
 * inverse, la version ancienne ne peut plus être envoyée après la récente.
 */
export class DraftSyncQueue {
  private tail: Promise<void> = Promise.resolve();
  private pending: DraftSnapshot | null = null;
  private stopped = false;
  private readonly options: DraftQueueOptions;

  constructor(options: DraftQueueOptions) {
    this.options = options;
  }

  get hasPending(): boolean {
    return this.pending !== null;
  }

  /** Remplace toute attente par la version la plus récente. */
  enqueue(snapshot: DraftSnapshot): Promise<void> {
    if (this.stopped) return Promise.resolve();
    this.pending = snapshot;
    this.tail = this.tail.then(() => this.drain());
    return this.tail;
  }

  private async drain(): Promise<void> {
    while (this.pending && !this.stopped) {
      const snapshot = this.pending;
      this.pending = null;
      this.options.onState?.("saving", undefined, snapshot);
      try {
        const ack = await this.options.send(snapshot);
        if (!ack.saved) {
          if (ack.code === "DRAFT_STALE") this.options.onStale?.(ack);
          this.options.onState?.("error", ack, snapshot);
          // On ne remplace une version plus récente survenue pendant l'envoi :
          // sinon une frappe récente serait écrasée par une copie périmée.
          if (this.pending === null) this.pending = snapshot;
          return;
        }
        const superseded = this.pending !== null;
        if (!superseded && ack.revision === snapshot.revision) {
          this.options.onState?.("saved", ack, snapshot);
        }
      } catch {
        this.options.onState?.("error", undefined, snapshot);
        if (this.pending === null) this.pending = snapshot;
        return;
      }
    }
  }

  /** Appelé après une soumission réussie : plus aucune écriture ne doit ressusciter le brouillon. */
  stop(): void {
    this.stopped = true;
    this.pending = null;
  }

  resume(): void {
    this.stopped = false;
  }
}
