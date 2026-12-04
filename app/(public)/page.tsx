import type { Metadata } from "next";
import Image from "next/image";
import Link from "next/link";
import {
  ArrowRight,
  Award,
  CalendarDays,
  ClipboardCheck,
  GraduationCap,
  Lock,
  SearchCheck,
  ShieldCheck,
} from "lucide-react";
import HomeHighlights from "@/components/home-highlights";

export const metadata: Metadata = {
  title:
    "Formations en pisciculture, élevage et agriculture — Ferme Agro-Piscicole Saint André",
  description:
    "La Ferme Agro-Piscicole Saint André, à Abomey-Calavi (Bénin), propose des formations en pisciculture, agriculture et élevage, des sessions d’examen et des attestations vérifiables par code.",
};

const steps = [
  {
    number: "01",
    icon: GraduationCap,
    title: "Lire la fiche d’une formation et envoyer une demande de préinscription",
    description:
      "Le catalogue indique le nom, la catégorie, la description et les compétences de chaque formation. La demande est adressée à l’équipe FSA ; elle ne vaut pas inscription définitive.",
    href: "/formations",
    linkLabel: "Voir les formations",
  },
  {
    number: "02",
    icon: CalendarDays,
    title: "Consulter la date d’ouverture et le statut de la session",
    description:
      "Les sessions publiques indiquent leur date d’ouverture et leur statut. L’accès à l’épreuve se fait depuis votre espace candidat, à l’ouverture de la session.",
    href: "/examens",
    linkLabel: "Voir les sessions",
  },
  {
    number: "03",
    icon: ClipboardCheck,
    title: "Passer l’épreuve depuis votre espace candidat",
    description:
      "À l’heure d’ouverture, connectez-vous pour démarrer l’épreuve. Un examen officiel exige une inscription active attribuée par l’équipe FSA. L’identité vérifiée est demandée pour recevoir l’attestation, pas pour passer l’épreuve.",
    href: "/auth",
    linkLabel: "Accéder à mon espace",
  },
];

const reassurance = [
  {
    icon: SearchCheck,
    title: "Date d’ouverture et statut publiés",
    description:
      "Chaque session indique sa date d’ouverture et son statut avant l’épreuve.",
  },
  {
    icon: Lock,
    title: "Un compte nominatif",
    description:
      "L’accès à une session se fait depuis votre espace candidat. L’identité vérifiée est demandée pour recevoir l’attestation.",
  },
  {
    icon: ShieldCheck,
    title: "Une attestation vérifiable",
    description:
      "Le code d’authenticité d’une attestation permet de contrôler le document sur la page de vérification.",
  },
];

export default function Home() {
  // Le layout public ajoute `pt-4 md:pt-8` sur <main> : on l'annule ici pour
  // que le hero colle au header sans bande blanche intermédiaire.
  return (
    <div className="relative -mt-4 flex w-full flex-1 flex-col items-center overflow-hidden bg-white pb-16 md:-mt-8">
      {/* Hero : photo aquacole en fond (cover, centrée), voile blanc marqué
          à gauche pour la lisibilité du titre, version recadrée sur mobile.
          Image décorative (`aria-hidden`), contenus textuels inchangés. */}
      <section className="relative flex w-full items-center justify-center overflow-hidden px-5 py-12 sm:px-6 md:py-16">
        <div aria-hidden="true" className="absolute inset-0">
          <Image
            src="/images/hero-aquaculture-mobile.webp"
            alt=""
            fill
            sizes="100vw"
            className="object-cover object-center md:hidden"
          />
          <Image
            src="/images/hero-aquaculture.webp"
            alt=""
            fill
            priority
            sizes="100vw"
            className="hidden object-cover object-center md:block"
          />
          <div className="absolute inset-0 bg-gradient-to-b from-white/90 via-white/80 to-white/95" />
          <div className="absolute inset-x-0 bottom-0 h-24 bg-gradient-to-t from-white to-transparent" />
        </div>

        <div className="relative z-10 mx-auto w-full max-w-3xl text-center">
          <p className="inline-flex items-center gap-2 rounded-full border border-brand/20 bg-brand/5 px-4 py-2 text-xs font-bold text-brand">
            <Award className="h-4 w-4" aria-hidden="true" />
            Ferme Agro-Piscicole Saint André · Abomey-Calavi, Bénin
          </p>

          <h1 className="mt-6 text-4xl font-bold leading-[1.02] tracking-tight text-brand-ink sm:text-5xl lg:text-6xl">
            Formations en pisciculture, élevage et agriculture{" "}
            <span className="text-brand">à Abomey-Calavi, Bénin.</span>
          </h1>

          <p className="mx-auto mt-5 max-w-xl text-base font-medium leading-relaxed text-brand-muted md:text-lg">
            Catalogue de formations, sessions d’examen et attestations
            vérifiables par code.
          </p>

          <div className="mt-8 flex w-full flex-col gap-3 sm:w-auto sm:flex-row sm:justify-center">
            <Link
              href="/formations"
              className="inline-flex min-h-12 items-center justify-center gap-2 rounded-2xl bg-brand px-7 py-3.5 text-sm font-bold text-white shadow-lg transition hover:bg-brand-dark focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand focus-visible:ring-offset-2"
            >
              <GraduationCap className="h-5 w-5" aria-hidden="true" />
              Voir les formations
            </Link>
            <Link
              href="/examens"
              className="inline-flex min-h-12 items-center justify-center gap-2 rounded-2xl border border-brand-line bg-white px-7 py-3.5 text-sm font-bold text-brand-ink transition hover:border-brand hover:text-brand focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand focus-visible:ring-offset-2"
            >
              <CalendarDays className="h-5 w-5" aria-hidden="true" />
              Voir les sessions
            </Link>
          </div>

          <p className="mt-5 text-xs font-medium leading-relaxed text-brand-muted sm:text-sm">
            La préinscription est une demande à l’équipe FSA : elle ne vaut
            pas inscription définitive.
          </p>

          <nav
            aria-label="Accès rapides"
            className="mt-4 flex flex-wrap items-center justify-center gap-x-5 gap-y-2 text-xs font-bold text-brand-muted"
          >
            <Link
              href="/verifier"
              className="inline-flex min-h-11 items-center underline-offset-4 transition hover:text-brand hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand focus-visible:ring-offset-2"
            >
              Vérifier une attestation
            </Link>
            <Link
              href="/demande-stage"
              className="inline-flex min-h-11 items-center underline-offset-4 transition hover:text-brand hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand focus-visible:ring-offset-2"
            >
              Demande de stage
            </Link>
            <Link
              href="/contact"
              className="inline-flex min-h-11 items-center underline-offset-4 transition hover:text-brand hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand focus-visible:ring-offset-2"
            >
              Contact
            </Link>
          </nav>

          <p className="mt-1 text-xs font-medium text-brand-muted">
            <a href="tel:+2290191076093" className="underline-offset-4 hover:text-brand hover:underline">
              +229 01 91 07 60 93
            </a>{" "}
            ·{" "}
            <a href="mailto:contact@fermestandre.com" className="underline-offset-4 hover:text-brand hover:underline">
              contact@fermestandre.com
            </a>
          </p>
        </div>
      </section>

      <section
        className="w-full bg-brand-line/30 px-5 py-14 sm:px-6 md:py-20"
        aria-labelledby="parcours-title"
      >
        <div className="mx-auto max-w-6xl">
          <div className="max-w-2xl">
            <p className="text-xs font-bold text-brand">
              Un parcours en trois étapes
            </p>
            <h2
              id="parcours-title"
              className="mt-3 text-3xl font-bold tracking-tight text-brand-ink sm:text-4xl"
            >
              Fiches de formation, sessions d’examen et espace candidat.
            </h2>
            <p className="mt-4 text-base font-medium leading-relaxed text-brand-muted md:text-lg">
              Les fiches de formation et les sessions sont publiques. La
              connexion est nécessaire pour accéder à l’épreuve ; la demande de
              préinscription se fait sans compte.
            </p>
          </div>

          <ol className="mt-10 grid gap-5 md:grid-cols-3">
            {steps.map((step) => (
              <li
                key={step.number}
                className="flex h-full flex-col rounded-2xl border border-brand-line bg-white p-6 shadow-sm transition hover:border-brand/30 sm:p-7"
              >
                <div className="flex items-center justify-between">
                  <div className="flex h-12 w-12 items-center justify-center rounded-2xl bg-gradient-to-br from-brand/20 to-brand/5 text-brand shadow-sm">
                    <step.icon className="h-5 w-5" aria-hidden="true" />
                  </div>
                  <span className="text-xs font-bold text-brand-muted">
                    {step.number}
                  </span>
                </div>
                <h3 className="mt-6 text-xl font-bold text-brand-ink">
                  {step.title}
                </h3>
                <p className="mt-2 text-sm font-medium leading-relaxed text-brand-muted">
                  {step.description}
                </p>
                <Link
                  href={step.href}
                  className="mt-5 inline-flex min-h-11 items-center gap-2 self-start text-sm font-bold text-brand underline-offset-4 transition hover:text-brand-dark hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand focus-visible:ring-offset-4"
                >
                  {step.linkLabel}
                  <ArrowRight className="h-4 w-4" aria-hidden="true" />
                </Link>
              </li>
            ))}
          </ol>
        </div>
      </section>

      {/* #473 — bandeau distinct : formations et sessions réelles, rendu serveur. */}
      <HomeHighlights />

      <section className="w-full px-5 py-14 sm:px-6 md:py-20" aria-labelledby="reassurance-title">
        <div className="mx-auto max-w-6xl">
          <div className="max-w-2xl">
            <p className="text-xs font-bold text-brand">
              Avant la préinscription
            </p>
            <h2
              id="reassurance-title"
              className="mt-3 text-2xl font-bold tracking-tight text-brand-ink sm:text-3xl"
            >
              Les informations publiques avant la préinscription.
            </h2>
          </div>
          <div className="mt-8 grid gap-4 sm:grid-cols-3">
            {reassurance.map((item) => (
              <div
                key={item.title}
                className="rounded-2xl bg-brand-ink p-6 text-white"
              >
                <item.icon className="h-6 w-6 text-brand-accent" aria-hidden="true" />
                <h3 className="mt-5 text-base font-bold leading-snug">
                  {item.title}
                </h3>
                <p className="mt-2 text-sm font-medium leading-relaxed text-white/70">
                  {item.description}
                </p>
              </div>
            ))}
          </div>
        </div>
      </section>
    </div>
  );
}
