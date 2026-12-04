// #474 — Atomicité et récupérabilité de la soumission d'examen.
//
// Périmètre volontairement LIMITÉ à la persistance : aucune notation, aucune
// émission d'attestation, aucune notification ici. Ces étapes restent dans la
// route et sont exécutées APRÈS le commit (aucun appel réseau / PDF long dans
// une transaction DB).
//
// Invariants portés par ce module :
//   1. `ExamSession` soumise ⟺ `submittedAt != null` ET statut dans
//      {PENDING_REVIEW, GRADED}. Les deux statuts sont les seuls résultats
//      d'une soumission réussie (QCM seul → GRADED, correction manuelle →
//      PENDING_REVIEW).
//   2. La bascule conditionnelle de la session ET le journal d'audit DB sont
//      dans la MÊME transaction Prisma : jamais de session soumise sans trace.
//      Le journal est strict (`createAuditLog(..., { strict: true })`) : une
//      panne d'écriture fait rollback au lieu d'être avalée.
//   3. Le brouillon est un cache Redis, donc extérieur à la transaction. Sa
//      suppression est retentée après commit ; en dernier recours il reste
//      inerte car `/api/exams/[id]/draft` refuse tout accès dès que `canDraft`
//      est faux (statut non ouvert). Ce n'est jamais une source de vérité.
//   4. Une soumission déjà commitée est récupérable par un simple re-POST :
//      la lecture `loadSubmittedSubmission` renvoie la session persistée, sans
//      seconde écriture ni seconde trace.
import { Prisma } from "@prisma/client";
import { createAuditLog, type AuditAction } from "@/lib/audit";
import { deleteDraft } from "@/lib/exam-draft";
import { prisma } from "@/lib/prisma";

type TransactionClient = Prisma.TransactionClient;

/** Statuts encore soumettables (garde SQL, identique à `canSubmit`). */
export const SUBMITTABLE_STATUSES = ["IN_PROGRESS", "PENDING"] as const;

/** Statuts issue d'une soumission acceptée et donc rejouables. */
export const REPLAYABLE_SUBMITTED_STATUSES = ["PENDING_REVIEW", "GRADED"] as const;

export type SubmittedStatus = (typeof REPLAYABLE_SUBMITTED_STATUSES)[number];

export function isReplayableSubmittedStatus(
  status: string | null | undefined,
): boolean {
  return (
    typeof status === "string" &&
    (REPLAYABLE_SUBMITTED_STATUSES as readonly string[]).includes(status)
  );
}

export interface SubmissionScores {
  scorePart1: number;
  /** Alias legacy de `scorePart1`, conservé pour les lecteurs historiques. */
  score: number;
  totalScore: number;
  finalScore: number;
}

export interface SubmissionAuditInput {
  newValue: Prisma.InputJsonValue;
  ipAddress: string | null;
  action?: AuditAction;
}

export interface CommitSubmissionInput {
  sessionId: string;
  examId: string;
  userId: string;
  status: SubmittedStatus;
  submittedAt: Date;
  gradedAt: Date | null;
  answers: Prisma.InputJsonValue;
  scores: SubmissionScores;
  audit: SubmissionAuditInput;
}

/** Projections stables servant à reconstruire la réponse candidat. */
export interface PersistedSubmission {
  id: string;
  status: string;
  scorePart1: number;
  totalScore: number;
  finalScore: number;
  submittedAt: Date | null;
}

export type SubmissionCommitResult =
  | {
      committed: true;
      session: PersistedSubmission;
      /** Échec définitif d'une livraison externe (jamais un rollback). */
      auditDeliveryFailed: boolean;
    }
  | { committed: false; session: null; auditDeliveryFailed: false };

/**
 * Entrée d'un audit externe éventuel. Le journal DB reste écrit dans la
 * transaction et sert d'outbox durable : la livraison externe est tentée
 * APRÈS le commit, avec retry borné.
 */
export interface SubmissionAuditEntry {
  userId: string;
  action: AuditAction;
  resource: string;
  resourceId: string;
  sessionId: string;
  newValue: Prisma.InputJsonValue;
  ipAddress: string | null;
}

export interface SubmissionAuditDelivery {
  deliver(entry: SubmissionAuditEntry): Promise<void>;
}

export interface CommitSubmissionOptions {
  /**
   * Point d'extension pour un journal externe. `undefined` par défaut :
   * l'audit DB.transactionnel suffit aujourd'hui. Ne jamais appeler `deliver`
   * dans la transaction.
   */
  auditDelivery?: SubmissionAuditDelivery;
  auditDeliveryAttempts?: number;
  /** Client Prisma injectable pour les tests de panne. */
  client?: PrismaClientLike;
}

/** Forme minimale dont le helper a besoin (le clientétendu de `lib/prisma`). */
export interface PrismaClientLike {
  $transaction<T>(fn: (tx: TransactionClient) => Promise<T>): Promise<T>;
  examSession: {
    findFirst(args: {
      where: { examId: string; userId: string; submittedAt: { not: null }; status: { in: SubmittedStatus[] } };
      select: {
        id: true;
        status: true;
        scorePart1: true;
        totalScore: true;
        finalScore: true;
        submittedAt: true;
      };
    }): Promise<PersistedSubmission | null>;
  };
}

/**
 * Écrit la session ET son audit dans une seule transaction. Le contrôle
 * anti-double-soumission reste SQL (`status` + `submittedAt IS NULL`), donc
 * concurrentiellement sûr : deux appels ne peuvent pas tous deux écrire.
 *
 * Une panne d'audit (strict) ou de `updateMany` fait lever : la route renvoie
 * alors une erreur technique, ce qui est CORRECT car rien n'a été commité.
 */
export async function commitSubmission(
  input: CommitSubmissionInput,
  options: CommitSubmissionOptions = {},
): Promise<SubmissionCommitResult> {
  const db = (options.client ?? prisma) as unknown as {
    $transaction<T>(fn: (tx: TransactionClient) => Promise<T>): Promise<T>;
  };

  const committed = await db.$transaction(async (tx) => {
    const update = await tx.examSession.updateMany({
      where: {
        id: input.sessionId,
        status: { in: [...SUBMITTABLE_STATUSES] },
        submittedAt: null,
      },
      data: {
        status: input.status,
        submittedAt: input.submittedAt,
        gradedAt: input.gradedAt,
        answers: input.answers,
        scorePart1: input.scores.scorePart1,
        score: input.scores.score,
        scorePart2: null,
        scorePart3: null,
        totalScore: input.scores.totalScore,
        finalScore: input.scores.finalScore,
      },
    });

    // Concurrence perdue : AUCUNE écriture, AUCUN audit. Le rejeu est géré par
    // la route via `loadSubmittedSubmission`.
    if (update.count === 0) return null;

    await createAuditLog(
      {
        userId: input.userId,
        action: input.audit.action ?? "EXAM_SUBMITTED",
        resource: "EXAM",
        resourceId: input.examId,
        newValue: input.audit.newValue,
        ipAddress: input.audit.ipAddress,
      },
      tx,
      { strict: true },
    );

    return {
      id: input.sessionId,
      status: input.status,
      scorePart1: input.scores.scorePart1,
      totalScore: input.scores.totalScore,
      finalScore: input.scores.finalScore,
      submittedAt: input.submittedAt,
    } satisfies PersistedSubmission;
  });

  if (!committed) {
    return { committed: false, session: null, auditDeliveryFailed: false };
  }

  // Audit externe : la trace DB est déjà durable (outbox). Les tentatives de
  // livraison sont Post-commit et bornées : aucun réseau dans la transaction.
  let auditDeliveryFailed = false;
  if (options.auditDelivery) {
    auditDeliveryFailed = !(await deliverSubmissionAuditWithRetry(
      options.auditDelivery,
      {
        userId: input.userId,
        action: input.audit.action ?? "EXAM_SUBMITTED",
        resource: "EXAM",
        resourceId: input.examId,
        sessionId: input.sessionId,
        newValue: input.audit.newValue,
        ipAddress: input.audit.ipAddress,
      },
      options.auditDeliveryAttempts,
    ));
    if (auditDeliveryFailed) {
      console.error("[SUBMISSION_AUDIT_DELIVERY_PENDING]", {
        sessionId: input.sessionId,
        resourceId: input.examId,
      });
    }
  }

  return { committed: true, session: committed, auditDeliveryFailed };
}

/**
 * Rejoue une livraison d'audit externe après commit. Renvoie `false` après
 * épuisement des tentatives : le journal DB reste la preuve durable, et
 * l'appelant peut remonter l'incident sans transformer la soumission en échec.
 */
export async function deliverSubmissionAuditWithRetry(
  delivery: SubmissionAuditDelivery,
  entry: SubmissionAuditEntry,
  attempts = 3,
): Promise<boolean> {
  const total = Math.max(1, attempts);
  for (let attempt = 1; attempt <= total; attempt++) {
    try {
      await delivery.deliver(entry);
      return true;
    } catch (error) {
      console.error("[SUBMISSION_AUDIT_DELIVERY_ERROR]", {
        attempt,
        sessionId: entry.sessionId,
        error,
      });
    }
  }
  return false;
}

/**
 * Retrouve la soumission déjà persistée après une réponse perdue. Le filtre
 * est aussi applicatif que SQL afin de ne jamais rejouer une session
 * `COMPLETED`/`ARCHIVED`/`EXPIRED` ou une session encore ouverte.
 */
export async function loadSubmittedSubmission(
  examId: string,
  userId: string,
  client: Pick<PrismaClientLike, "examSession"> = prisma,
): Promise<PersistedSubmission | null> {
  const session = await client.examSession.findFirst({
    where: {
      examId,
      userId,
      submittedAt: { not: null },
      status: { in: [...REPLAYABLE_SUBMITTED_STATUSES] },
    },
    select: {
      id: true,
      status: true,
      scorePart1: true,
      totalScore: true,
      finalScore: true,
      submittedAt: true,
    },
  });
  if (!session?.submittedAt || !isReplayableSubmittedStatus(session.status)) {
    return null;
  }
  return session;
}

type DeleteDraftFunction = (
  examId: string,
  userId: string,
) => Promise<boolean>;

/**
 * Suppression du brouillon Redis APRÈS commit, avec retry borné. Ne lève
 * jamais : un brouillon résiduel est sans effet (la route `/draft` refuse les
 * lectures/écritures dès que la session n'est plus ouverte).
 */
export async function deleteDraftAfterCommit(
  examId: string,
  userId: string,
  options: { deleteFn?: DeleteDraftFunction; attempts?: number } = {},
): Promise<boolean> {
  const remove = options.deleteFn ?? deleteDraft;
  const attempts = Math.max(1, options.attempts ?? 2);
  for (let attempt = 1; attempt <= attempts; attempt++) {
    try {
      if (await remove(examId, userId)) return true;
    } catch (error) {
      console.error("[SUBMISSION_DRAFT_DELETE_ERROR]", {
        attempt,
        examId,
        error,
      });
    }
  }
  // Trace d'exploitation : le cache résiduel expirera tout seul (TTL 24 h) et
  // restera invisible côté candidat grâce à `canDraft`.
  console.warn("[SUBMISSION_DRAFT_CLEANUP_PENDING]", { examId, userId });
  return false;
}
