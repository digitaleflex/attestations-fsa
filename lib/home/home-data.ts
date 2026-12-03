import { unstable_cache } from "next/cache";

import type { HomeFormation, HomeSession } from "@/components/home/types";
import { getPublicFormations } from "@/lib/data-public";
import { getExamOpensOn, VISIBLE_EXAM_STATUSES } from "@/lib/exams/availability";
import {
  APP_TIMEZONE_LABEL,
  formatAppDate,
  formatDurationMinutes,
  formatInAppTimezone,
  getScheduleView,
} from "@/lib/exams/schedule-ui";
import { hasOpened } from "@/lib/exams/time";
import { prisma } from "@/lib/prisma";

/** Textes d'accès alignés sur `lib/exams/eligibility.ts` et `lib/attestations/issue.ts`. */
const ACCESS_LABELS: Record<HomeSession["type"], string> = {
  OFFICIAL:
    "Accès : compte candidat et inscription active à l'épreuve, attribuée par l'équipe FSA.",
  MOCK: "Accès : compte candidat. Examen d'entraînement, sans attestation.",
};

/** Catalogue réel : aucune formation, image ou durée inventée. */
export async function getHomeFormations(): Promise<HomeFormation[]> {
  const formations = await getPublicFormations();

  return formations.map((formation) => ({
    id: formation.id,
    name: formation.name,
    category: formation.category,
    description: formation.description ?? null,
    skills: Array.isArray(formation.skills) ? formation.skills : [],
    href: `/formations/${formation.id}`,
  }));
}

/**
 * Prochaines sessions publiables. L'identité de la session est publique ; la
 * durée ne sort que lorsque `getScheduleView()` autorise les détails (jour J).
 * Ni `getPublicAllExams()` (fuite de durée), ni `getPublicStats()` (chiffres
 * fictifs) ne sont utilisés ici.
 */
export async function getHomeSessions(limit = 3): Promise<HomeSession[]> {
  // `unstable_cache` n'accepte que des `string[]` : la limite fait partie de la
  // clé, chaque valeur distincte ayant sa propre entrée de cache.
  const loadSessions = unstable_cache(
    async (): Promise<HomeSession[]> => {
      const rows = await prisma.exam.findMany({
        where: { status: { in: [...VISIBLE_EXAM_STATUSES] } },
        include: { formation: { select: { name: true } } },
        orderBy: { scheduledAt: "asc" },
        take: limit,
      });

      const now = new Date();

      return rows.map((row): HomeSession => {
        const schedule = getScheduleView(
          {
            opensOn: row.opensOn,
            scheduledAt: row.scheduledAt,
            status: row.status,
          },
          now,
        );

        // Ouverture effective (minuit APP_TIMEZONE ou repli sur scheduledAt) :
        // jamais de minuit recalculé à la main ici.
        const effectiveOpensOn = getExamOpensOn({
          opensOn: row.opensOn,
          scheduledAt: row.scheduledAt,
          status: row.status,
        });

        const dateSource = row.scheduledAt ?? effectiveOpensOn;
        const opened = hasOpened(
          {
            status: row.status,
            scheduledAt: row.scheduledAt,
            opensOn: row.opensOn,
          },
          now,
        );

        // Le filtre `where` ne garantit pas le type au compilateur : on borne
        // explicitement aux deux statuts publics.
        const status: HomeSession["status"] =
          row.status === "PUBLISHED" ? "PUBLISHED" : "SCHEDULED";
        const type: HomeSession["type"] = row.type === "MOCK" ? "MOCK" : "OFFICIAL";

        return {
          id: row.id,
          formationName: row.formation?.name ?? null,
          examName: row.name,
          title: row.title ?? null,
          sessionLabel: row.session ?? null,
          scheduledAt: row.scheduledAt?.toISOString() ?? null,
          opensOn: effectiveOpensOn?.toISOString() ?? null,
          dateLabel: dateSource ? formatAppDate(dateSource) : "—",
          timeLabel: dateSource
            ? formatInAppTimezone(dateSource, {
                hour: "2-digit",
                minute: "2-digit",
              })
            : "—",
          timeZoneLabel: APP_TIMEZONE_LABEL,
          durationLabel: schedule.revealDetails
            ? formatDurationMinutes(
                typeof row.duration === "number" ? row.duration : null,
              )
            : null,
          status,
          statusLabel: status === "PUBLISHED" ? "Publiée" : "Programmée",
          availabilityLabel: opened ? "Session ouverte" : "À venir",
          type,
          typeLabel:
            type === "OFFICIAL" ? "Examen officiel" : "Examen d'entraînement",
          accessLabel: ACCESS_LABELS[type],
          revealDetails: schedule.revealDetails,
        };
      });
    },
    ["home-sessions", String(limit)],
    { revalidate: 900, tags: ["exams"] },
  );

  try {
    return await loadSessions();
  } catch (error) {
    console.error("[HOME_SESSIONS_ERROR]", error);
    return [];
  }
}
