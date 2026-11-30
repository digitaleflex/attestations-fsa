import { prisma } from "@/lib/prisma";
import { getSealSecret, verifyCertificateSeal } from "@/lib/crypto/seal";
import { attestationSealPayload } from "@/lib/attestations/proof";
import { MAX_REMINDERS, runFsaCodeReminders } from "@/lib/accounts/fsa-code-reminders";
import { MAX_VERIFY_REMINDERS, runEmailVerificationReminders } from "@/lib/accounts/email-verification-reminders";
import { nextScheduledRun, type SealCounts } from "@/lib/admin/fsa-overview-calc";

/** Lignes détaillées affichées par tableau (le reste se trouve dans la liste des candidats). */
export const OVERVIEW_ROWS = 15;
/** Garde-fou : le contrôle des sceaux relit les attestations, on le borne. */
const SEAL_SCAN_LIMIT = 2000;

export interface AccountRow {
  id: string;
  name: string | null;
  email: string | null;
  /** Date de référence (inscription ou envoi du code). */
  since: Date | null;
  remindersSent: number;
  lastReminderAt: Date | null;
  emailVerified: boolean;
  fsaCode: string | null;
  fsaCodeSentAt: Date | null;
  fsaCodeConfirmedAt: Date | null;
  createdAt: Date | null;
}

export interface FsaOverview {
  generatedAt: Date;
  /** `null` = comptage impossible (jamais affiché comme un faux zéro). */
  totals: {
    candidates: number | null;
    verified: number | null;
    unverified: number | null;
    withCode: number | null;
    codeSent: number | null;
    codeUsed: number | null;
    withAttestation: number | null;
  };
  codes: { awaitingFirstEmail: number | null; inReminders: number | null; exhausted: number | null; maxReminders: number };
  verification: { inReminders: number | null; exhausted: number | null; neverReminded: number | null; maxReminders: number };
  nextRun: { at: Date; firstCodes: number | null; codeReminders: number | null; verification: number | null };
  attention: {
    unverified: AccountRow[] | null;
    codes: AccountRow[] | null;
    unverifiedTotal: number | null;
    codesTotal: number | null;
  };
  seals: SealCounts & { stageMismatching: number };
}

const CANDIDATE = { role: { not: "admin" } } as const;
const NO_ATTESTATION = { attestations: { none: {} } } as const;

async function safely<T>(label: string, run: () => Promise<T>): Promise<T | null> {
  try {
    return await run();
  } catch (error) {
    console.error(`[admin/fsa-overview] ${label}`, error);
    return null;
  }
}

const count = (label: string, where: Record<string, unknown>) =>
  safely(label, () => prisma.user.count({ where: { ...CANDIDATE, ...where } }));

async function scanSeals(): Promise<FsaOverview["seals"]> {
  const empty = { available: false, checked: 0, mismatching: 0, stageMismatching: 0 };
  if (!getSealSecret()) return empty;
  const rows = await safely("seals", () =>
    prisma.attestation.findMany({
      where: { deletedAt: null, status: { in: ["VALIDATED", "CLAIMED"] }, sealHash: { not: null } },
      include: { formation: { select: { name: true } } },
      take: SEAL_SCAN_LIMIT,
    }),
  );
  if (!rows) return empty;
  let mismatching = 0;
  let stageMismatching = 0;
  for (const row of rows) {
    const verdict = verifyCertificateSeal(attestationSealPayload(row as unknown as Record<string, unknown>));
    if (!verdict.valid) {
      mismatching++;
      if (row.type === "STAGE") stageMismatching++;
    }
  }
  return { available: true, checked: rows.length, mismatching, stageMismatching };
}

/**
 * Vue d'ensemble du dispositif « code FSA personnel + rappels » pour
 * l'administration. Lecture seule. Le prochain envoi est calculé par les
 * MÊMES fonctions que le cron, en simulation : ce qui est affiché est ce qui
 * partira réellement.
 */
export interface FsaOverviewOptions {
  now?: Date;
  q?: string;
  codesPage?: number;
  verifyPage?: number;
  pageSize?: number;
}

export async function getFsaOverview(arg: Date | FsaOverviewOptions = {}): Promise<FsaOverview> {
  const options: FsaOverviewOptions = arg instanceof Date ? { now: arg } : arg;
  const now = options.now ?? new Date();
  const q = (options.q || "").trim();
  const pageSize = Math.min(Math.max(options.pageSize ?? OVERVIEW_ROWS, 5), 50);
  const codesPage = Math.max(options.codesPage ?? 1, 1);
  const verifyPage = Math.max(options.verifyPage ?? 1, 1);
  const searchWhere = q ? { OR: [{ name: { contains: q, mode: "insensitive" as const } }, { email: { contains: q, mode: "insensitive" as const } }] } : {};
  const unverifiedWhere = { ...CANDIDATE, emailVerified: null, ...searchWhere };
  const codesWhere = { ...CANDIDATE, fsaCode: { not: null }, fsaCodeConfirmedAt: null, ...NO_ATTESTATION, ...searchWhere };

  const [
    candidates, verified, unverified, withCode, codeSent, codeUsed, withAttestation,
    awaitingFirstEmail, codesInReminders, codesExhausted,
    verifyInReminders, verifyExhausted, verifyNever,
    codeRun, verifyRun, unverifiedRows, codeRows, unverifiedTotal, codesTotal, seals,
  ] = await Promise.all([
    count("candidates", {}),
    count("verified", { emailVerified: { not: null } }),
    count("unverified", { emailVerified: null }),
    count("withCode", { fsaCode: { not: null } }),
    count("codeSent", { fsaCodeSentAt: { not: null } }),
    count("codeUsed", { fsaCodeConfirmedAt: { not: null } }),
    count("withAttestation", { attestations: { some: {} } }),
    count("awaitingFirstEmail", { fsaCode: { not: null }, fsaCodeSentAt: null, emailVerified: { not: null }, ...NO_ATTESTATION }),
    count("codesInReminders", { fsaCodeSentAt: { not: null }, fsaCodeConfirmedAt: null, fsaCodeRemindersSent: { lt: MAX_REMINDERS }, ...NO_ATTESTATION }),
    count("codesExhausted", { fsaCodeSentAt: { not: null }, fsaCodeConfirmedAt: null, fsaCodeRemindersSent: { gte: MAX_REMINDERS }, ...NO_ATTESTATION }),
    count("verifyInReminders", { emailVerified: null, emailVerifyRemindersSent: { gt: 0, lt: MAX_VERIFY_REMINDERS } }),
    count("verifyExhausted", { emailVerified: null, emailVerifyRemindersSent: { gte: MAX_VERIFY_REMINDERS } }),
    count("verifyNever", { emailVerified: null, emailVerifyRemindersSent: 0 }),
    safely("next-run codes", () => runFsaCodeReminders({ now, dryRun: true })),
    safely("next-run verification", () => runEmailVerificationReminders({ now, dryRun: true })),
    safely("rows unverified", () =>
      prisma.user.findMany({
        where: unverifiedWhere,
        select: { id: true, name: true, email: true, createdAt: true, emailVerifyRemindersSent: true, emailVerifyLastReminderAt: true, fsaCode: true, fsaCodeSentAt: true, fsaCodeConfirmedAt: true },
        orderBy: { createdAt: "desc" },
        take: pageSize,
        skip: (verifyPage - 1) * pageSize,
      }),
    ),
    safely("rows codes", () =>
      prisma.user.findMany({
        where: codesWhere,
        select: { id: true, name: true, email: true, emailVerified: true, createdAt: true, fsaCode: true, fsaCodeSentAt: true, fsaCodeConfirmedAt: true, fsaCodeRemindersSent: true, fsaCodeLastReminderAt: true },
        orderBy: { fsaCodeSentAt: "asc" },
        take: pageSize,
        skip: (codesPage - 1) * pageSize,
      }),
    ),
    safely("unverified total", () => prisma.user.count({ where: unverifiedWhere })),
    safely("codes total", () => prisma.user.count({ where: codesWhere })),
    scanSeals(),
  ]);

  return {
    generatedAt: now,
    totals: { candidates, verified, unverified, withCode, codeSent, codeUsed, withAttestation },
    codes: { awaitingFirstEmail, inReminders: codesInReminders, exhausted: codesExhausted, maxReminders: MAX_REMINDERS },
    verification: { inReminders: verifyInReminders, exhausted: verifyExhausted, neverReminded: verifyNever, maxReminders: MAX_VERIFY_REMINDERS },
    nextRun: {
      at: nextScheduledRun(now),
      firstCodes: codeRun?.initial ?? null,
      codeReminders: codeRun?.reminders ?? null,
      verification: verifyRun?.sent ?? null,
    },
    attention: {
      unverified: unverifiedRows
        ? unverifiedRows.map((u) => ({
            id: u.id, name: u.name, email: u.email, since: u.createdAt,
            remindersSent: u.emailVerifyRemindersSent, lastReminderAt: u.emailVerifyLastReminderAt, emailVerified: false,
            fsaCode: u.fsaCode, fsaCodeSentAt: u.fsaCodeSentAt, fsaCodeConfirmedAt: u.fsaCodeConfirmedAt, createdAt: u.createdAt,
          }))
        : null,
      codes: codeRows
        ? codeRows.map((u) => ({
            id: u.id, name: u.name, email: u.email, since: u.fsaCodeSentAt,
            remindersSent: u.fsaCodeRemindersSent, lastReminderAt: u.fsaCodeLastReminderAt, emailVerified: Boolean(u.emailVerified),
            fsaCode: u.fsaCode, fsaCodeSentAt: u.fsaCodeSentAt, fsaCodeConfirmedAt: u.fsaCodeConfirmedAt, createdAt: u.createdAt,
          }))
        : null,
      unverifiedTotal,
      codesTotal,
    },
    seals,
  };
}
