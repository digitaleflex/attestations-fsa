import { prisma } from "@/lib/prisma";
import { sortOldestFirst, type WorkItem, type WorkQueueKey } from "@/lib/admin/worklist";

/** Éléments affichés par file : la liste complète vit dans la page dédiée. */
export const WORKLIST_PER_QUEUE = 3;

export interface WorkQueue {
  key: WorkQueueKey;
  label: string;
  href: string;
  /** Total en attente ; `null` si le comptage a échoué (jamais un faux 0). */
  total: number | null;
  /** `null` si la lecture a échoué : la file est signalée indisponible. */
  items: WorkItem[] | null;
}

async function safely<T>(label: string, run: () => Promise<T>): Promise<T | null> {
  try {
    return await run();
  } catch (error) {
    console.error(`[admin/worklist] ${label}`, error);
    return null;
  }
}

const take = WORKLIST_PER_QUEUE;
const oldest = { createdAt: "asc" as const };

/**
 * Les éléments qui attendent depuis le plus longtemps dans chaque file de
 * travail. Ne renvoie que des libellés courts : aucun message complet, aucun
 * contact (email, téléphone) n'est sorti de la base pour cet écran.
 */
export async function getWorkQueues(): Promise<WorkQueue[]> {
  const [corr, recl, cont, intern, subm] = await Promise.all([
    safely("corrections", async () => ({
      total: await prisma.correctionRequest.count({ where: { status: "PENDING" } }),
      rows: await prisma.correctionRequest.findMany({
        where: { status: "PENDING" },
        orderBy: oldest,
        take,
        select: { id: true, field: true, createdAt: true, user: { select: { name: true } } },
      }),
    })),
    safely("reclamations", async () => ({
      total: await prisma.reclamation.count({ where: { type: "RECLAMATION", status: "PENDING" } }),
      rows: await prisma.reclamation.findMany({
        where: { type: "RECLAMATION", status: "PENDING" },
        orderBy: oldest,
        take,
        select: { id: true, subject: true, createdAt: true, user: { select: { name: true } } },
      }),
    })),
    safely("contacts", async () => ({
      total: await prisma.contact.count({ where: { status: "UNREAD" } }),
      rows: await prisma.contact.findMany({
        where: { status: "UNREAD" },
        orderBy: oldest,
        take,
        select: { id: true, name: true, subject: true, createdAt: true },
      }),
    })),
    safely("internships", async () => ({
      total: await prisma.internshipRequest.count({ where: { status: "PENDING" } }),
      rows: await prisma.internshipRequest.findMany({
        where: { status: "PENDING" },
        orderBy: oldest,
        take,
        select: { id: true, fullName: true, position: true, createdAt: true },
      }),
    })),
    safely("submissions", async () => ({
      total: await prisma.examSession.count({ where: { status: "PENDING_REVIEW" } }),
      rows: await prisma.examSession.findMany({
        where: { status: "PENDING_REVIEW" },
        orderBy: { submittedAt: "asc" },
        take,
        select: {
          id: true,
          submittedAt: true,
          startedAt: true,
          candidate: { select: { name: true } },
          exam: { select: { title: true } },
        },
      }),
    })),
  ]);

  return [
    {
      key: "submissions",
      label: "Copies à corriger",
      href: "/admin/submissions",
      total: subm?.total ?? null,
      items: subm
        ? sortOldestFirst(
            subm.rows.map((r) => ({
              id: r.id,
              title: r.candidate?.name || "Candidat",
              subtitle: r.exam?.title,
              since: r.submittedAt ?? r.startedAt,
              href: `/admin/submissions/${r.id}`,
            })),
          )
        : null,
    },
    {
      key: "corrections",
      label: "Demandes de correction",
      href: "/admin/corrections",
      total: corr?.total ?? null,
      items: corr
        ? sortOldestFirst(
            corr.rows.map((r) => ({
              id: r.id,
              title: r.user?.name || "Candidat",
              subtitle: `Champ : ${r.field}`,
              since: r.createdAt,
              href: "/admin/corrections",
            })),
          )
        : null,
    },
    {
      key: "reclamations",
      label: "Réclamations",
      href: "/admin/reclamations",
      total: recl?.total ?? null,
      items: recl
        ? sortOldestFirst(
            recl.rows.map((r) => ({
              id: r.id,
              title: r.user?.name || "Candidat",
              subtitle: r.subject ?? undefined,
              since: r.createdAt,
              href: "/admin/reclamations",
            })),
          )
        : null,
    },
    {
      key: "internships",
      label: "Demandes de stage",
      href: "/admin/internships",
      total: intern?.total ?? null,
      items: intern
        ? sortOldestFirst(
            intern.rows.map((r) => ({
              id: r.id,
              title: r.fullName,
              subtitle: r.position,
              since: r.createdAt,
              href: "/admin/internships",
            })),
          )
        : null,
    },
    {
      key: "contacts",
      label: "Demandes non lues",
      href: "/admin/contacts",
      total: cont?.total ?? null,
      items: cont
        ? sortOldestFirst(
            cont.rows.map((r) => ({
              id: r.id,
              title: r.name || "Anonyme",
              subtitle: r.subject ?? undefined,
              since: r.createdAt,
              href: "/admin/contacts",
            })),
          )
        : null,
    },
  ];
}
