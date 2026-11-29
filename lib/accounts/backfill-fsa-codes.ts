import { prisma } from "@/lib/prisma";
import { ensureUserFsaCode } from "@/lib/accounts/fsa-code";

/**
 * Attribue un code FSA personnel aux comptes EXISTANTS qui n'en ont pas.
 *
 * N'ENVOIE AUCUN E-MAIL : le code est seulement attribué. Il sera envoyé, avec
 * ses rappels, par le cron `/api/internal/fsa-code-reminders` (qui traite les
 * codes « jamais envoyés ») : l'envoi reste donc un acte distinct et visible
 * (simulation possible avant). Même périmètre que les rappels : compte actif,
 * non administrateur, non banni, e-mail confirmé, sans attestation déjà émise.
 */
export const BACKFILL_BATCH = 500;

export interface BackfillReport {
  dryRun: boolean;
  /** Comptes éligibles sans code. */
  eligible: number;
  assigned: number;
  failed: number;
}

const ELIGIBLE = {
  fsaCode: null,
  emailVerified: { not: null },
  email: { not: null },
  status: "ACTIVE" as const,
  role: { not: "admin" },
  NOT: { banned: true },
  // Un compte qui possède déjà une attestation garde son code officiel : un second
  // code lui serait inutile et pourrait le troubler.
  attestations: { none: {} },
};

export async function backfillUserFsaCodes(options: { apply?: boolean; limit?: number; now?: Date } = {}): Promise<BackfillReport> {
  const apply = options.apply === true;
  const limit = Math.min(options.limit ?? BACKFILL_BATCH, BACKFILL_BATCH);
  const eligible = await prisma.user.count({ where: ELIGIBLE });
  const report: BackfillReport = { dryRun: !apply, eligible, assigned: 0, failed: 0 };
  if (!apply || eligible === 0) return report;

  const users = await prisma.user.findMany({
    where: ELIGIBLE,
    select: { id: true },
    orderBy: { createdAt: "asc" },
    take: limit,
  });
  for (const user of users) {
    try {
      const code = await ensureUserFsaCode(user.id, options.now);
      if (code) report.assigned++;
      else report.failed++;
    } catch (error) {
      console.error("[FSA CODE BACKFILL] échec pour un compte:", error);
      report.failed++;
    }
  }
  return report;
}
