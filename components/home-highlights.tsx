import Link from "next/link";
import { ArrowRight, CalendarDays, GraduationCap } from "lucide-react";
import { getPublicFormations, getPublicUpcomingExams } from "@/lib/data-public";
import {
  selectHomeFormations,
  toHomeExamHighlights,
} from "@/lib/public/home-highlights";

const linkClass =
  "inline-flex min-h-11 items-center gap-2 self-start text-sm font-bold text-brand underline-offset-4 transition hover:text-brand-dark hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand focus-visible:ring-offset-4";

/**
 * Bandeau d'accueil ajouté par #473 : données publiques réelles uniquement.
 * Composant serveur asynchrone — aucun client, aucun état local, aucune
 * horloge côté navigateur : le rendu reste compatible avec le cache ISR.
 */
export default async function HomeHighlights() {
  const [formations, exams] = await Promise.all([
    getPublicFormations(),
    getPublicUpcomingExams(),
  ]);

  const formationHighlights = selectHomeFormations(formations);
  const examHighlights = toHomeExamHighlights(exams);

  return (
    <section
      className="w-full bg-brand-line/20 px-5 py-14 sm:px-6 md:py-20"
      aria-labelledby="home-highlights-title"
    >
      <div className="mx-auto max-w-6xl">
        <div className="max-w-2xl">
          <p className="text-xs font-bold text-brand">À découvrir</p>
          <h2
            id="home-highlights-title"
            className="mt-3 text-2xl font-bold tracking-tight text-brand-ink sm:text-3xl"
          >
            Formations au catalogue et prochaines sessions.
          </h2>
          <p className="mt-4 text-sm font-medium leading-relaxed text-brand-muted md:text-base">
            Les informations ci-dessous proviennent du catalogue public et du
            calendrier des examens.
          </p>
        </div>

        <div className="mt-10 grid items-start gap-8 lg:grid-cols-2">
          <div aria-labelledby="home-formations-title">
            <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2">
              <h3
                id="home-formations-title"
                className="flex items-center gap-2 text-xl font-bold text-brand-ink"
              >
                <GraduationCap className="h-5 w-5 text-brand" aria-hidden="true" />
                Formations au catalogue
              </h3>
              <Link href="/formations" className={linkClass}>
                Toutes les formations
                <ArrowRight className="h-4 w-4" aria-hidden="true" />
              </Link>
            </div>

            {formationHighlights.length === 0 ? (
              <p className="mt-4 rounded-2xl border border-dashed border-brand-line bg-white p-5 text-sm font-medium leading-relaxed text-brand-muted">
                Aucune formation n&apos;est encore publiée dans le catalogue. La
                page des formations sera mise à jour dès leur publication.
              </p>
            ) : (
              <ul className="mt-4 grid gap-3">
                {formationHighlights.map((formation) => (
                  <li
                    key={formation.id}
                    className="rounded-2xl border border-brand-line bg-white p-5 shadow-sm"
                  >
                    {formation.category && (
                      <p className="text-xs font-bold text-brand">
                        {formation.category}
                      </p>
                    )}
                    <h4 className="mt-1 text-base font-bold leading-snug text-brand-ink">
                      <Link
                        href={`/formations/${formation.id}`}
                        className="inline-flex min-h-11 items-center rounded underline-offset-4 transition hover:text-brand hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand focus-visible:ring-offset-2"
                      >
                        {formation.name}
                      </Link>
                    </h4>
                    {formation.description && (
                      <p className="mt-2 line-clamp-2 text-sm font-medium leading-relaxed text-brand-muted">
                        {formation.description}
                      </p>
                    )}
                  </li>
                ))}
              </ul>
            )}
          </div>

          <div aria-labelledby="home-sessions-title">
            <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2">
              <h3
                id="home-sessions-title"
                className="flex items-center gap-2 text-xl font-bold text-brand-ink"
              >
                <CalendarDays className="h-5 w-5 text-brand" aria-hidden="true" />
                Prochaines sessions
              </h3>
              <Link href="/examens" className={linkClass}>
                Toutes les sessions
                <ArrowRight className="h-4 w-4" aria-hidden="true" />
              </Link>
            </div>

            {examHighlights.length === 0 ? (
              <p className="mt-4 rounded-2xl border border-dashed border-brand-line bg-white p-5 text-sm font-medium leading-relaxed text-brand-muted">
                Aucune session n&apos;est encore publiée. La page des examens
                présentera les prochaines dates dès leur publication.
              </p>
            ) : (
              <ul className="mt-4 grid gap-3">
                {examHighlights.map((exam) => (
                  <li
                    key={exam.id}
                    className="rounded-2xl border border-brand-line bg-white p-5 shadow-sm"
                  >
                    <div className="flex flex-wrap items-start justify-between gap-2">
                      <h4 className="text-base font-bold leading-snug text-brand-ink">
                        <Link
                          href="/examens"
                          className="inline-flex min-h-11 items-center rounded underline-offset-4 transition hover:text-brand hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand focus-visible:ring-offset-2"
                        >
                          {exam.label}
                        </Link>
                      </h4>
                      {exam.statusLabel && (
                        <span className="rounded-full border border-brand-line bg-brand-line/40 px-3 py-1 text-xs font-bold text-brand-muted">
                          {exam.statusLabel}
                        </span>
                      )}
                    </div>
                    {exam.openingLabel && (
                      <p className="mt-2 flex items-center gap-2 text-sm font-bold text-brand">
                        <CalendarDays className="h-4 w-4 shrink-0" aria-hidden="true" />
                        {exam.openingLabel}
                      </p>
                    )}
                    {exam.startLabel && (
                      <p className="mt-1 text-xs font-medium text-brand-muted">
                        {exam.startLabel}
                      </p>
                    )}
                  </li>
                ))}
              </ul>
            )}
          </div>
        </div>
      </div>
    </section>
  );
}
