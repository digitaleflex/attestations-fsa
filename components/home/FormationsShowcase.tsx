import Link from "next/link";
import { GraduationCap } from "lucide-react";

import type { HomeFormation } from "@/components/home/types";

const FOCUS_RING =
  "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand focus-visible:ring-offset-2";

/** Vitrine du catalogue réel : pas d'image de formation n'existe dans les données. */
export function FormationsShowcase({
  formations,
}: {
  formations: HomeFormation[];
}) {
  return (
    <section
      aria-labelledby="formations-title"
      className="bg-white px-5 py-12 sm:px-6 sm:py-16"
    >
      <div className="mx-auto max-w-6xl">
        <h2
          id="formations-title"
          className="text-2xl font-semibold text-brand-ink sm:text-3xl"
        >
          Nos formations
        </h2>
        <p className="mt-3 max-w-2xl text-sm leading-relaxed text-brand-muted">
          Découvrez les formations proposées par la FSA à Abomey-Calavi et
          consultez le programme de chaque fiche.
        </p>

        {formations.length === 0 ? (
          <div className="mt-8 rounded-2xl border border-brand-line bg-brand-line/30 p-6 text-sm text-brand-ink">
            <p>Aucune formation n'est disponible pour le moment.</p>
            <Link
              href="/contact"
              className={`mt-4 inline-flex min-h-11 items-center justify-center rounded-xl bg-brand px-5 font-semibold text-white ${FOCUS_RING}`}
            >
              Contacter la FSA
            </Link>
          </div>
        ) : (
          <ul className="mt-8 grid grid-cols-1 gap-5 sm:grid-cols-2 lg:grid-cols-3">
            {formations.map((formation) => (
              <li
                key={formation.id}
                className="flex h-full flex-col rounded-2xl border border-brand-line bg-white p-5 shadow-sm"
              >
                <div className="flex items-start justify-between gap-3">
                  {/* Pictogramme, pas une photo : aucune image de formation n'existe. */}
                  <div
                    aria-hidden="true"
                    className="flex h-12 w-12 shrink-0 items-center justify-center rounded-xl bg-brand/10 text-brand"
                  >
                    <GraduationCap className="h-6 w-6" aria-hidden="true" />
                  </div>
                  <span className="inline-flex items-center rounded-xl bg-brand-line/30 px-3 py-1.5 text-sm font-semibold text-brand-ink">
                    {formation.category}
                  </span>
                </div>

                <h3 className="mt-4 text-lg font-semibold text-brand-ink">
                  {formation.name}
                </h3>

                {formation.description ? (
                  <p className="mt-2 line-clamp-3 text-sm leading-relaxed text-brand-muted">
                    {formation.description}
                  </p>
                ) : null}

                {formation.skills.length > 0 ? (
                  <ul aria-label="Compétences" className="mt-4 flex flex-wrap gap-2">
                    {formation.skills.map((skill) => (
                      <li
                        key={skill}
                        className="rounded-xl bg-brand-line/30 px-3 py-1.5 text-sm text-brand-ink"
                      >
                        {skill}
                      </li>
                    ))}
                  </ul>
                ) : null}

                <Link
                  href={formation.href}
                  className={`mt-auto inline-flex min-h-11 items-center justify-center self-start rounded-xl border border-brand px-5 text-sm font-semibold text-brand ${FOCUS_RING}`}
                >
                  Voir la fiche
                </Link>
              </li>
            ))}
          </ul>
        )}
      </div>
    </section>
  );
}
