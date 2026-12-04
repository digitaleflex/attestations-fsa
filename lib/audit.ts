import { prisma } from "@/lib/prisma";
import { Prisma } from "@prisma/client";

export type AuditAction =
  | "GRADE_EXAM"
  | "UPDATE_GRADE"
  | "RECLAMATION_REPLY"
  | "DELETE_SUBMISSION"
  | "SETTINGS_CHANGE"
  | "SETTINGS_UPDATED"
  | "USER_MANAGEMENT"
  | "USER_PORTFOLIO_UPDATED"
  | "EXAM_SUBMITTED"
  | "EXAM_CREATED"
  | "EXAM_UPDATED"
  | "EXAM_DELETED"
  | "EXAM_STARTED"
  | "EXAM_AUTO_OPENED"
  | "EXAM_SESSION_EXPIRED"
  // #T-EXT — prolongation de l'échéance d'une session par un administrateur.
  | "EXAM_SESSION_TIME_EXTENDED"
  // Publication des résultats d'une copie corrigée par l'administrateur.
  | "PUBLISH_RESULTS"
  | "CORRECTION_APPROVED"
  | "CORRECTION_REJECTED"
  | "ATTESTATION_REVOKED"
  | "ATTESTATION_VALIDATED"
  | "ATTESTATION_UPDATED"
  // Rescellement d'un document dont le sceau ne correspondait plus aux données
  // enregistrées (correctif du 2026-11-29). Les données du document ne changent pas.
  | "ATTESTATION_RESEALED"
  | "ATTESTATION_DELETED"
  | "USER_RETROGRADED"
  | "BULK_ACTION"
  | "RESOURCE_CREATED"
  | "RESOURCE_UPDATED"
  | "RESOURCE_DELETED"
  | "INTERNSHIP_ATTESTATION_GENERATED"
  | "ACCOUNT_BLOCKED"
  | "ACCOUNT_UNBLOCKED"
  // #291 — Effacement de compte traçable. L'action est portée par le journal
  // d'audit et non par la seule disparition d'une ligne `User` : l'anonymisation
  // laisse volontairement la ligne `User` en place (clé étrangère de référence
  // par `ExamSession`, `AuditLog`, `CorrectionRequest` et `Reclamation`, toutes
  // en `ON DELETE RESTRICT`), c'est donc le journal qui constitue la preuve de
  // l'effacement. `newValue` décrit l'avant/après et l'identité du compte
  // concerné ; `userId` reste l'ADMIN qui a procédé, jamais le compte effacé.
  | "ACCOUNT_ANONYMIZED"
  // #153 — Purge de rétention RGPD. Ligne unique écrite par le cron
  // `lib/jobs/retention-purge.ts` à chaque passage EFFECTIF (zéro purge =
  // silence) : `newValue` porte les compteurs (`storedObjects`, `auditLogs`).
  | "RETENTION_PURGED"
  | "ADMIN_UPDATE_PROFILE"
  | "IDENTITY_SUBMIT"
  | "IDENTITY_VERIFY"
  | "IDENTITY_REJECT"
  | "IDENTITY_INVALIDATED"
  // Révélation du Code FSA personnel par le candidat lui-même : la valeur
  // n'est jamais journalisée, seulement le fait de l'avoir révélée.
  | "FSA_CODE_REVEALED"
  | "AVATAR_UPDATED"
  | "AVATAR_DELETED";

/**
 * Enregistre une action administrative dans le journal d'audit
 */
export async function createAuditLog({
  userId,
  action,
  resource,
  resourceId,
  oldValue = null,
  newValue = null,
  ipAddress = null
}: {
  userId: string;
  action: AuditAction;
  resource: string;
  resourceId: string;
  oldValue?: unknown;
  newValue?: unknown;
  ipAddress?: string | null;
}, tx?: Prisma.TransactionClient): Promise<void | Prisma.AuditLogGetPayload<object>> {
  try {
    const client = tx || prisma;
    return await client.auditLog.create({
      data: {
        userId,
        action,
        resource,
        resourceId,
        oldValue: oldValue ? JSON.parse(JSON.stringify(oldValue)) : null,
        newValue: newValue ? JSON.parse(JSON.stringify(newValue)) : null,
        ipAddress
      }
    });
  } catch (error) {
    console.error("[AUDIT_LOG_ERROR]", error);
  }
}
