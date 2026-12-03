import type { JSX } from "react";
import Image from "next/image";
import Link from "next/link";

const focusRing =
  "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand focus-visible:ring-offset-2";

/** Première section de la home : identité, activités et accès auxformations. */
export function Hero(): JSX.Element {
  return (
    <section
      aria-labelledby="hero-title"
      className="relative flex w-full flex-col justify-center bg-brand-ink px-5 py-14 sm:px-6 md:py-20"
    >
      {/* Une seule image, décorative : pas de variante mobile dupliquée. */}
      <div aria-hidden="true" className="absolute inset-0">
        <Image
          src="/images/hero-aquaculture.webp"
          alt=""
          fill
          priority
          sizes="100vw"
          className="object-cover object-[center_60%] sm:object-center"
        />
        <div className="absolute inset-0 bg-brand-ink/75" />
      </div>

      <div className="relative mx-auto w-full max-w-6xl">
        <div className="max-w-3xl">
          <span
            aria-hidden="true"
            className="block h-1 w-14 rounded-xl bg-brand"
          />
          <p className="mt-5 text-sm font-bold text-white/90">
            Ferme Agro-Piscicole Saint André · Abomey-Calavi, Bénin
          </p>
          <h1
            id="hero-title"
            className="mt-4 max-w-3xl text-4xl font-bold leading-tight text-white sm:text-5xl lg:text-6xl"
          >
            Se former à la pisciculture, à l'élevage et à l'agriculture à Abomey-Calavi.
          </h1>
          <p className="mt-5 max-w-3xl text-base leading-relaxed text-white/90 sm:text-lg">
            La Ferme Agro-Piscicole Saint André, à Abomey-Calavi au Bénin, propose des formations en pisciculture, agriculture et élevage. Découvrez les formations et consultez les sessions d'examen.
          </p>

          <div className="mt-8 flex w-full flex-col gap-3 sm:w-auto sm:flex-row">
            <Link
              href="/formations"
              className={`inline-flex min-h-12 items-center justify-center rounded-xl bg-brand px-6 py-3 text-sm font-bold text-white ${focusRing}`}
            >
              Explorer les formations
            </Link>
            <Link
              href="/examens"
              className={`inline-flex min-h-12 items-center justify-center rounded-xl border border-brand-line bg-white px-6 py-3 text-sm font-bold text-brand-ink ${focusRing}`}
            >
              Voir les sessions d'examen
            </Link>
          </div>

          <p className="mt-5 max-w-3xl text-sm leading-relaxed text-white/85">
            La préinscription envoie une demande à l'équipe FSA : elle ne vaut pas inscription définitive.
          </p>
        </div>

        <nav aria-label="Accès rapides" className="mt-8 flex flex-wrap gap-x-6">
          <Link
            href="/verifier"
            className={`inline-flex min-h-11 items-center text-sm text-white/90 underline-offset-4 hover:underline ${focusRing}`}
          >
            Vérifier une attestation
          </Link>
          <Link
            href="/demande-stage"
            className={`inline-flex min-h-11 items-center text-sm text-white/90 underline-offset-4 hover:underline ${focusRing}`}
          >
            Demande de stage
          </Link>
          <Link
            href="/contact"
            className={`inline-flex min-h-11 items-center text-sm text-white/90 underline-offset-4 hover:underline ${focusRing}`}
          >
            Contact
          </Link>
        </nav>

        <p className="mt-4 flex flex-wrap items-center gap-x-4 text-sm text-white/90">
          <span className="inline-flex min-h-11 items-center">
            Abomey-Calavi, Bénin
          </span>
          <span aria-hidden="true">·</span>
          <a
            href="tel:+2290191076093"
            className={`inline-flex min-h-11 items-center underline-offset-4 hover:underline ${focusRing}`}
          >
            +229 01 91 07 60 93
          </a>
          <span aria-hidden="true">·</span>
          <a
            href="mailto:contact@fermestandre.com"
            className={`inline-flex min-h-11 items-center underline-offset-4 hover:underline ${focusRing}`}
          >
            contact@fermestandre.com
          </a>
        </p>
      </div>
    </section>
  );
}
