import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { getAdminUser } from "@/lib/auth";
import { SUBMIT_GRACE_MS } from "@/lib/exams/time";

/**
 * Éléments « à traiter » par file de travail, pour les badges de la sidebar
 * admin. Lecture seule : uniquement des compteurs, aucune donnée personnelle.
 *
 * Une file en échec renvoie `null` (et non 0) : afficher « 0 à traiter » alors
 * que le comptage a échoué serait faux, le badge est alors simplement masqué.
 */
export type PendingCounts = {
  corrections: number | null;
  reclamations: number | null;
  contacts: number | null;
  internships: number | null;
  submissions: number | null;
  attestations: number | null;
  identities: number | null;
  /** Sessions encore ouvertes alors que leur échéance (+ grâce) est passée :
   * le cron d'expiration aurait dû les basculer. */
  sessionsOverdue: number | null;
};

async function safeCount(
  label: string,
  run: () => Promise<number>,
): Promise<number | null> {
  try {
    return await run();
  } catch (error) {
    console.error(`[ADMIN_PENDING_COUNTS] ${label}`, error);
    return null;
  }
}

export async function GET(request: Request) {
  const adminUser = await getAdminUser(request);
  if (!adminUser) {
    return NextResponse.json({ error: "Non autorisé" }, { status: 401 });
  }

  const [corrections, reclamations, contacts, internships, submissions, attestations, identities, sessionsOverdue] =
    await Promise.all([
      safeCount("corrections", () =>
        prisma.correctionRequest.count({ where: { status: "PENDING" } }),
      ),
      safeCount("reclamations", () =>
        prisma.reclamation.count({ where: { type: "RECLAMATION", status: "PENDING" } }),
      ),
      safeCount("contacts", () => prisma.contact.count({ where: { status: "UNREAD" } })),
      safeCount("internships", () =>
        prisma.internshipRequest.count({ where: { status: "PENDING" } }),
      ),
      safeCount("submissions", () =>
        prisma.examSession.count({ where: { status: "PENDING_REVIEW" } }),
      ),
      safeCount("attestations", () =>
        prisma.attestation.count({ where: { status: "PENDING", deletedAt: null } }),
      ),
      // File d'identités = onglets « À vérifier » + « Non soumis » : on
      // compte les deux, qui forment les deux moitiés de PENDING.
      safeCount("identities", () =>
        prisma.user.count({ where: { identityStatus: "PENDING" } }),
      ),
      // Sessions en retard : encore IN_PROGRESS/PENDING alors que
      // expiresAt + grâce est dépassé. Zéro attendu en régime normal.
      safeCount("sessionsOverdue", () =>
        prisma.examSession.count({
          where: {
            status: { in: ["IN_PROGRESS", "PENDING"] },
            expiresAt: { lt: new Date(Date.now() - SUBMIT_GRACE_MS) },
          },
        }),
      ),
    ]);

  const body: PendingCounts = {
    corrections,
    reclamations,
    contacts,
    internships,
    submissions,
    attestations,
    identities,
    sessionsOverdue,
  };
  return NextResponse.json(body, { headers: { "Cache-Control": "private, no-store" } });
}
