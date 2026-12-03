import type { JSX } from "react";
import Link from "next/link";

const focusRing =
  "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand focus-visible:ring-offset-2";

/** Présentation factuelle de l'établissement, sans installation inventée. */
export function FarmPresentation({ domains }: { domains: string[] }): JSX.Element {
  // Les catégories uniques viennent du catalogue ; aucun domaine n'est codé en dur.
  const visibleDomains = Array.from(
    new Set(domains.map((domain) => domain.trim()).filter(Boolean)),
  );

  return (
    <section
      aria-labelledby="farm-title"
      className="w-full bg-white px-5 py-14 sm:px-6 md:py-20"
    >
      <div className="mx-auto max-w-6xl">
        <h2
          id="farm-title"
          className="max-w-3xl text-3xl font-bold leading-tight text-brand-ink sm:text-4xl"
        >
          La Ferme Agro-Piscicole Saint André
        </h2>

        <div className="mt-8 grid gap-6 md:grid-cols-2">
          <div>
            <p className="text-base leading-relaxed text-brand-ink">
              La Ferme Agro-Piscicole Saint André est située à Abomey-Calavi, Bénin.
            </p>
            <p className="mt-4 flex flex-wrap gap-x-6 text-sm text-brand-ink">
              <a
                href="tel:+2290191076093"
                className={`inline-flex min-h-11 items-center underline-offset-4 hover:underline ${focusRing}`}
              >
                +229 01 91 07 60 93
              </a>
              <a
                href="mailto:contact@fermestandre.com"
                className={`inline-flex min-h-11 items-center underline-offset-4 hover:underline ${focusRing}`}
              >
                contact@fermestandre.com
              </a>
            </p>
            <p className="mt-4 text-sm leading-relaxed text-brand-muted">
              Les programmes sont décrits dans les fiches de formation.
            </p>
          </div>

          <div className="rounded-2xl border border-brand-line bg-brand-line/30 p-6">
            <h3 className="text-lg font-bold text-brand-ink">
              Domaines de formation
            </h3>
            {visibleDomains.length > 0 ? (
              <>
                <p className="mt-3 text-sm leading-relaxed text-brand-muted">
                  La FSA propose des formations dans les domaines suivants :
                </p>
                <ul className="mt-4 flex flex-wrap gap-2">
                  {visibleDomains.map((domain) => (
                    <li key={domain}>
                      <span className="inline-flex rounded-xl border border-brand-line bg-white px-3 py-2 text-sm font-semibold text-brand-ink">
                        {domain}
                      </span>
                    </li>
                  ))}
                </ul>
              </>
            ) : (
              <p className="mt-3 text-sm leading-relaxed text-brand-muted">
                Le catalogue des formations est en cours de publication.
              </p>
            )}
          </div>
        </div>

        <div className="mt-8 flex flex-wrap gap-3">
          <Link
            href="/formations"
            className={`inline-flex min-h-11 items-center rounded-xl bg-brand px-5 text-sm font-bold text-white ${focusRing}`}
          >
            Voir les formations
          </Link>
          <Link
            href="/contact"
            className={`inline-flex min-h-11 items-center rounded-xl border border-brand-line bg-white px-5 text-sm font-bold text-brand-ink ${focusRing}`}
          >
            Contacter la FSA
          </Link>
        </div>
      </div>
    </section>
  );
}
