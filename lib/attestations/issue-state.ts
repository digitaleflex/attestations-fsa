// #476 — État d'émission explicite, journalisé et rejouable.
//
// Le hub `issueExamAttestation()` retourne un résultat (il n'échoue pas
// nécessairement par une exception). Ce module est le SEUL endroit où ce
// résultat est interprété : il produit un état stable, l'écrit dans `AuditLog`
// avec les champs existants (aucune migration Prisma), notifie sans jamais
// exposer le message technique, et offre une reprise idempotente.
import { prisma } from "@/lib/prisma";
import { createAuditLog } from "@/lib/audit";
import { createNotification, notifyAllAdmins } from "@/lib/notifications";
import { issueExamAttestation } from "@/lib/attestations/issue";
import { isPassed } from "@/lib/exams/scoring";
import {
  ATTESTATION_ISSUE_RETRY_ACTION,
  ATTESTATION_ISSUE_STATE_ACTION,
  legacyIssueReason,
  reasonFromIssueMessage,
  type AttestationIssueReason,
  type AttestationIssueResult,
} from "@/lib/attestations/issue-codes";

export type AttestationIssueCategory = "SUCCESS" | "BUSINESS" | "TECHNICAL";

export type AttestationIssueState =
  | "ISSUED"
  | "UPDATED"
  | "REVOKED"
  | "UP_TO_DATE"
  | "NOT_PASSED"
  | "WAITING_IDENTITY"
  | "NOT_ELIGIBLE"
  | "REISSUE_REFUSED"
  | "PENDING_RETRY";

export type AttestationIssueOrigin = "SUBMIT" | "ADMIN" | "CRON";

export interface IssueClassification {
  state: AttestationIssueState;
  reason: AttestationIssueReason;
  category: AttestationIssueCategory;
  /** Vrai uniquement pour une erreur technique : seul ce cas est rejouable. */
  retryable: boolean;
  /** Alias de `retryable`, consommé par la route de soumission. */
  pending: boolean;
  /** Code grossier historique pour les notifications admin existantes. */
  legacyReason: string;
}

const STATE_BY_REASON: Record<AttestationIssueReason, AttestationIssueState> = {
  ISSUED: "ISSUED",
  UPDATED: "UPDATED",
  REVOKED: "REVOKED",
  ALREADY_VALID: "UP_TO_DATE",
  NOT_PASSED: "NOT_PASSED",
  IDENTITY_NOT_VERIFIED: "WAITING_IDENTITY",
  IDENTITY_INCOMPLETE: "WAITING_IDENTITY",
  NOT_ELIGIBLE: "NOT_ELIGIBLE",
  REISSUE_REFUSED: "REISSUE_REFUSED",
  FORMATION_MISSING: "PENDING_RETRY",
  SEAL_KEY_MISSING: "PENDING_RETRY",
  PDF_GENERATION_FAILED: "PENDING_RETRY",
  PDF_STORAGE_FAILED: "PENDING_RETRY",
  TECHNICAL: "PENDING_RETRY",
};

const BUSINESS_REASONS = new Set<AttestationIssueReason>([
  "NOT_PASSED",
  "IDENTITY_NOT_VERIFIED",
  "IDENTITY_INCOMPLETE",
  "NOT_ELIGIBLE",
  "REISSUE_REFUSED",
]);

const SUCCESS_REASONS = new Set<AttestationIssueReason>([
  "ISSUED",
  "UPDATED",
  "REVOKED",
  "ALREADY_VALID",
]);

const RETRY_MESSAGES: Record<AttestationIssueState, string> = {
  ISSUED: "Attestation émise.",
  UPDATED: "Attestation mise à jour, sans nouveau document émis.",
  REVOKED: "Attestation non délivrée : le résultat est insuffisant.",
  UP_TO_DATE: "Attestation déjà à jour : aucune réémission nécessaire.",
  NOT_PASSED: "Session non admissible : aucune attestation à émettre.",
  WAITING_IDENTITY: "Identité du candidat à vérifier avant émission.",
  NOT_ELIGIBLE: "Session non admissible à l'émission.",
  REISSUE_REFUSED: "Document déjà émis, récupéré ou retiré : réémission refusée.",
  PENDING_RETRY: "Échec technique : la reprise est possible sans doublon.",
};

/**
 * Interprète le résultat du hub. `thrown` couvre le cas où un appelant
 * enveloppe le hub dans son propre try/catch : une exception est toujours un
 * échec technique générique, jamais une raison métier déduite d'un message.
 */
export function classifyIssueResult(
  result?: AttestationIssueResult | null,
  thrown?: unknown,
): IssueClassification {
  let reason: AttestationIssueReason;
  if (thrown !== undefined || !result) {
    reason = "TECHNICAL";
  } else if (result.reason) {
    reason = result.reason;
  } else if (result.error) {
    // Compatibilité avec les résultats historiques sans `reason`.
    reason = reasonFromIssueMessage(result.error);
  } else if (result.created) {
    reason = "ISSUED";
  } else if (result.updated) {
    reason = "UPDATED";
  } else if (result.revoked) {
    reason = "REVOKED";
  } else {
    reason = "ALREADY_VALID";
  }

  const category: AttestationIssueCategory = SUCCESS_REASONS.has(reason)
    ? "SUCCESS"
    : BUSINESS_REASONS.has(reason)
      ? "BUSINESS"
      : "TECHNICAL";
  const retryable = category === "TECHNICAL";
  return {
    state: STATE_BY_REASON[reason],
    reason,
    category,
    retryable,
    pending: retryable,
    legacyReason: legacyIssueReason(reason, thrown !== undefined),
  };
}

/**
 * Écrit l'état dans `AuditLog` (resource `ATTESTATION`, resourceId = session).
 * `userId` est le CANDIDAT : son état est consultable via
 * `GET /api/user/attestations/issue-state?sessionId=…` et, côté admin, via
 * `GET /api/users/[id]/audit-logs`. Aucun message interne n'est persisté.
 */
export async function recordIssueState({
  sessionId,
  candidateUserId,
  origin,
  classification,
  actorId = null,
  ipAddress = null,
  attestationCode,
}: {
  sessionId: string;
  candidateUserId: string;
  origin: AttestationIssueOrigin;
  classification: IssueClassification;
  actorId?: string | null;
  ipAddress?: string | null;
  attestationCode?: string;
}): Promise<void> {
  await createAuditLog({
    userId: candidateUserId,
    action: ATTESTATION_ISSUE_STATE_ACTION,
    resource: "ATTESTATION",
    resourceId: sessionId,
    newValue: {
      origin,
      state: classification.state,
      reason: classification.reason,
      legacyReason: classification.legacyReason,
      category: classification.category,
      retryable: classification.retryable,
      sessionId,
      candidateUserId,
      actorId,
      attestationCode: attestationCode ?? null,
      recordedAt: new Date().toISOString(),
    },
    ipAddress,
  });
}

/**
 * Traitement unique de l'émission automatique à la soumission.
 * Retourne la classification : la route n'a plus qu'à poser `attestationPending`
 * et `attestationState` dans sa réponse, sans jamais réexaminer `error`.
 */
export async function handleSubmissionIssue({
  sessionId,
  userId,
  examId,
  ipAddress = null,
  issue,
}: {
  sessionId: string;
  userId: string;
  examId?: string;
  ipAddress?: string | null;
  issue?: () => Promise<AttestationIssueResult>;
}): Promise<IssueClassification> {
  let result: AttestationIssueResult | undefined;
  let thrown: unknown;
  try {
    result = await (issue ?? (() => issueExamAttestation(sessionId)))();
  } catch (error: unknown) {
    // Une panne du hub ne transforme pas une soumission acceptée en 500.
    thrown = error;
  }

  const classification = classifyIssueResult(result, thrown);
  await recordIssueState({
    sessionId,
    candidateUserId: userId,
    origin: "SUBMIT",
    classification,
    ipAddress,
    attestationCode: result?.code,
  });

  if (classification.category === "TECHNICAL") {
    // Journal serveur SANS le message brut (déjà journalisé par le hub),
    // et notification candidat/admin sans chemin ni identifiant interne.
    console.error(
      "[ATTESTATION_ISSUE]",
      JSON.stringify({
        sessionId,
        examId: examId ?? null,
        state: classification.state,
        reason: classification.reason,
      }),
    );
    // #474 — les notifications sont post-commit : leur panne ne doit jamais
    // faire échouer une soumission déjà enregistrée, ni masquer l'état
    // PENDING_RETRY dans la réponse au candidat.
    try {
      await createNotification({
        userId,
        type: "GENERAL",
        title: "Attestation en attente",
        message:
          "Votre réussite est enregistrée. Votre attestation sera disponible dans votre espace candidat dès que les conditions de délivrance seront réunies.",
        link: "/attestations",
        metadata: {
          sessionId,
          state: classification.state,
          reason: classification.reason,
        },
      });
      await notifyAllAdmins({
        type: "GENERAL",
        title: "Émission d'attestation en échec",
        message: `L'émission de l'attestation a échoué pour une session réussie (${sessionId}).`,
        link: "/admin/attestations",
        // Contrat historique conservé : reason est le code grossier.
        metadata: { sessionId, reason: classification.legacyReason },
      });
    } catch (error: unknown) {
      console.error("[ATTESTATION_NOTIFICATION_PENDING]", {
        sessionId,
        reason: classification.reason,
        error: String(error),
      });
    }
  }

  return classification;
}

export interface AttestationIssueRetryOutcome extends IssueClassification {
  created: boolean;
  updated: boolean;
  /** Vrai si une attestation existait déjà : aucun code ni doublon créé. */
  alreadyIssued: boolean;
  message: string;
  candidateUserId?: string;
}

/**
 * Reprise IDEMPOTENTE. Vérifie l'éligibilité AVANT d'appeler le hub, refuse
 * tout réétiquetage d'un document déjà émis, journalise l'état et ne renvoie
 * qu'un message générique. Sécurisée par l'action admin (ou le cron) qui
 * l'appelle — cette fonction ne s'authentifie pas elle-même.
 */
export async function retryAttestationIssue({
  sessionId,
  actorId,
  origin = "ADMIN",
  issue,
}: {
  sessionId: string;
  actorId: string;
  origin?: "ADMIN" | "CRON";
  issue?: () => Promise<AttestationIssueResult>;
}): Promise<AttestationIssueRetryOutcome> {
  const refuse = async (
    reason: AttestationIssueReason,
    candidateUserId?: string,
  ): Promise<AttestationIssueRetryOutcome> => {
    const classification = classifyIssueResult({ created: false, reason });
    if (candidateUserId) {
      await recordIssueState({
        sessionId,
        candidateUserId,
        origin,
        classification,
        actorId,
      });
    }
    return {
      ...classification,
      created: false,
      updated: false,
      alreadyIssued: reason === "ALREADY_VALID",
      message: RETRY_MESSAGES[classification.state],
      candidateUserId,
    };
  };

  if (!sessionId?.trim()) return await refuse("NOT_ELIGIBLE");

  const session = await prisma.examSession.findUnique({
    where: { id: sessionId },
    select: {
      id: true,
      userId: true,
      status: true,
      submittedAt: true,
      finalScore: true,
      exam: { select: { type: true, passingScore: true } },
      candidate: { select: { identityStatus: true } },
    },
  });

  if (!session) return await refuse("NOT_ELIGIBLE");
  if (
    session.exam.type !== "OFFICIAL" ||
    session.status !== "GRADED" ||
    !session.submittedAt ||
    !isPassed(session.finalScore, session.exam.passingScore)
  ) {
    return await refuse("NOT_ELIGIBLE", session.userId);
  }
  if (session.candidate.identityStatus !== "VERIFIED") {
    return await refuse("IDENTITY_NOT_VERIFIED", session.userId);
  }

  // Garde anti-doublon : le `@@unique([sessionId])` de Prisma protège la base,
  // ce contrôle protège SURTOUT le numéro de séquence : une simple reprise ne
  // doit jamais consommer un nouveau code FSA ni réécrire un PDF probant.
  const existing = await prisma.attestation.findFirst({
    where: { sessionId },
    select: { id: true, code: true, deletedAt: true },
  });
  if (existing?.deletedAt) return await refuse("REISSUE_REFUSED", session.userId);
  if (existing) return await refuse("ALREADY_VALID", session.userId);

  let result: AttestationIssueResult | undefined;
  let thrown: unknown;
  try {
    result = await (issue ?? (() => issueExamAttestation(sessionId)))();
  } catch (error: unknown) {
    thrown = error;
  }
  // Concurrence : deux reprises simultanées passent le `findFirst` mais une
  // seule insertion gagne (`@@unique([sessionId])`). Si le perdant lève ici,
  // on RECONTRÔLE la base avant de journaliser : sinon l'état ISSUED du
  // gagnant serait écrasé par PENDING_RETRY et l'admin recevrait un 503 alors
  // que le document existe déjà.
  if (thrown) {
    const winner = await prisma.attestation.findFirst({
      where: { sessionId },
      select: { id: true, code: true, deletedAt: true },
    });
    if (winner && !winner.deletedAt) {
      const classification = classifyIssueResult({ created: false, reason: "ALREADY_VALID" });
      await recordIssueState({
        sessionId,
        candidateUserId: session.userId,
        origin,
        classification,
        actorId,
        attestationCode: winner.code,
      });
      return {
        ...classification,
        created: false,
        updated: false,
        alreadyIssued: true,
        message: RETRY_MESSAGES[classification.state],
        candidateUserId: session.userId,
      };
    }
  }

  const classification = classifyIssueResult(result, thrown);
  await recordIssueState({
    sessionId,
    candidateUserId: session.userId,
    origin,
    classification,
    actorId,
    attestationCode: result?.code,
  });

  return {
    ...classification,
    created: result?.created === true,
    updated: result?.updated === true,
    alreadyIssued: false,
    message: RETRY_MESSAGES[classification.state],
    candidateUserId: session.userId,
  };
}

export { ATTESTATION_ISSUE_RETRY_ACTION, ATTESTATION_ISSUE_STATE_ACTION };
