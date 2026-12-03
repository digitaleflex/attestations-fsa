import Link from "next/link";

import type { HomeSession } from "@/components/home/types";

const FOCUS_RING =
  "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand focus-visible:ring-offset-2";

/** Sessions réelles : les détails (durée) restent masqués avant ouverture. */
export function SessionsList({ sessions }: { sessions: HomeSession[] }) {
  return (
    <section
      aria-labelledby="sessions-title"
      className="bg-brand-line/30 px-5 py-12 sm:px-6 sm:py-16"
    >
      <div className="mx-auto max-w-6xl">
        <h2
          id="sessions-title"
          className="text-2xl font-semibold text-brand-ink sm:text-3xl"
        >
          Prochaines sessions d'examen
        </h2>
        <p className="mt-3 max-w-2xl text-sm leading-relaxed text-brand-muted">
          Les épreuves programmées par la FSA, leur date, leur heure et leurs
          conditions d'accès.
        </p>

        {sessions.length === 0 ? (
          <div className="mt-8 rounded-2xl border border-brand-line bg-white p-6 text-sm text-brand-ink">
            <p>Aucune session publiée pour le moment.</p>
            <Link
              href="/contact"
              className={`mt-4 inline-flex min-h-11 items-center justify-center rounded-xl bg-brand px-5 font-semibold text-white ${FOCUS_RING}`}
            >
              Contacter la FSA
            </Link>
          </div>
        ) : (
          <ul className="mt-8 grid grid-cols-1 gap-5 lg:grid-cols-3">
            {sessions.map((session) => (
              <li
                key={session.id}
                className="flex h-full flex-col rounded-2xl border border-brand-line bg-white p-5 shadow-sm"
              >
                <p className="text-sm font-semibold text-brand">
                  {session.formationName ?? "Formation non précisée"}
                </p>
                <h3 className="mt-2 text-lg font-semibold text-brand-ink">
                  {session.examName}
                </h3>
                {session.title ? (
                  <p className="mt-1 text-sm text-brand-ink">{session.title}</p>
                ) : null}
                {session.sessionLabel ? (
                  <p className="mt-1 text-sm text-brand-muted">
                    Session : {session.sessionLabel}
                  </p>
                ) : null}

                <dl className="mt-4 space-y-2 text-sm">
                  <div>
                    <dt className="font-semibold text-brand-ink">Date et heure</dt>
                    <dd className="text-brand-muted">
                      {session.dateLabel} · {session.timeLabel} (
                      {session.timeZoneLabel})
                    </dd>
                  </div>
                  <div>
                    <dt className="font-semibold text-brand-ink">Durée</dt>
                    <dd className="text-brand-muted">
                      {session.durationLabel ?? "Durée communiquée à l'ouverture"}
                    </dd>
                  </div>
                  <div>
                    <dt className="font-semibold text-brand-ink">Statut</dt>
                    <dd className="flex flex-wrap items-center gap-2">
                      <span className="inline-flex items-center rounded-xl bg-brand-line/30 px-3 py-1 text-sm font-semibold text-brand-ink">
                        {session.statusLabel}
                      </span>
                      <span
                        className={`text-sm font-semibold ${
                          session.availabilityLabel === "Session ouverte"
                            ? "text-brand"
                            : "text-brand-muted"
                        }`}
                      >
                        {session.availabilityLabel}
                      </span>
                    </dd>
                  </div>
                  <div>
                    <dt className="font-semibold text-brand-ink">Type</dt>
                    <dd className="text-brand-muted">{session.typeLabel}</dd>
                  </div>
                </dl>

                <p className="mt-4 text-sm leading-relaxed text-brand-ink">
                  {session.accessLabel}
                </p>
              </li>
            ))}
          </ul>
        )}

        <div className="mt-8 flex flex-col items-start gap-4 border-t border-brand-line pt-6 sm:flex-row sm:items-center sm:justify-between">
          <p className="max-w-2xl text-sm leading-relaxed text-brand-muted">
            La vérification d'identité est demandée pour recevoir une attestation, pas pour passer l'épreuve.
          </p>
          <Link
            href="/examens"
            className={`inline-flex min-h-11 items-center justify-center rounded-xl border border-brand px-5 text-sm font-semibold text-brand ${FOCUS_RING}`}
          >
            Voir toutes les sessions
          </Link>
        </div>
      </div>
    </section>
  );
}
