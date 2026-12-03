import type { JSX } from "react";
import Link from "next/link";
import {
  CalendarDays,
  ClipboardCheck,
  GraduationCap,
  type LucideIcon,
} from "lucide-react";

const focusRing =
  "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand focus-visible:ring-offset-2";

type Step = {
  number: string;
  icon: LucideIcon;
  title: string;
  milestones: string[];
  links: { href: string; label: string }[];
};

const steps: Step[] = [
  {
    number: "01",
    icon: GraduationCap,
    title: "Découvrir et demander une formation",
    milestones: [
      "Consultez les fiches de formation : programme et compétences visées.",
      "Envoyez une demande de préinscription : elle ne vaut pas inscription définitive, l'équipe FSA recontacte le candidat.",
    ],
    links: [
      { href: "/formations", label: "Explorer les formations" },
      { href: "/formations/inscription", label: "Demander une préinscription" },
    ],
  },
  {
    number: "02",
    icon: CalendarDays,
    title: "Consulter les sessions et créer un compte",
    milestones: [
      "Consultez les sessions publiques : date, heure, durée selon ouverture et statut.",
      "Créez votre compte : l'e-mail est vérifié avec un code à 6 chiffres.",
    ],
    links: [
      { href: "/examens", label: "Voir les sessions" },
      { href: "/inscription", label: "Créer un compte" },
    ],
  },
  {
    number: "03",
    icon: ClipboardCheck,
    title: "Passer l'épreuve et obtenir l'attestation",
    milestones: [
      "Connectez-vous à l'espace candidat : une inscription active est requise pour un examen officiel, attribuée par l'équipe FSA ; l'entraînement est accessible avec le compte.",
      "L'identité vérifiée est nécessaire pour l'attestation, pas pour passer l'épreuve ; l'attestation est vérifiable par code.",
    ],
    links: [
      { href: "/auth", label: "Accéder à mon espace" },
      { href: "/verifier", label: "Vérifier une attestation" },
    ],
  },
];

/** Parcours public en trois étapes et six jalons explicités. */
export function Journey(): JSX.Element {
  return (
    <section
      aria-labelledby="journey-title"
      className="w-full bg-brand-line/30 px-5 py-14 sm:px-6 md:py-20"
    >
      <div className="mx-auto max-w-6xl">
        <h2
          id="journey-title"
          className="max-w-2xl text-3xl font-bold leading-tight text-brand-ink sm:text-4xl"
        >
          Un parcours en trois étapes
        </h2>
        <p className="mt-4 max-w-2xl text-base leading-relaxed text-brand-muted">
          Les fiches et les sessions sont publiques. La connexion intervient pour déposer une demande ou accéder à votre espace candidat.
        </p>

        <ol className="mt-10 grid gap-5 md:grid-cols-3">
          {steps.map((step) => {
            const Icon = step.icon;
            return (
              <li
                key={step.number}
                className="flex h-full flex-col rounded-2xl border border-brand-line bg-white p-6 shadow-sm"
              >
                <div className="flex items-center justify-between">
                  <span className="flex h-12 w-12 items-center justify-center rounded-xl bg-brand/10 text-brand">
                    <Icon className="h-5 w-5" aria-hidden="true" />
                  </span>
                  <span className="text-sm font-bold text-brand-muted">
                    {step.number}
                  </span>
                </div>

                <h3 className="mt-6 text-lg font-bold leading-snug text-brand-ink">
                  {step.title}
                </h3>

                <ul className="mt-4 space-y-3">
                  {step.milestones.map((milestone) => (
                    <li
                      key={milestone}
                      className="flex gap-3 text-sm leading-relaxed text-brand-muted"
                    >
                      <span
                        aria-hidden="true"
                        className="mt-2 h-2 w-2 shrink-0 rounded-xl bg-brand"
                      />
                      <span>{milestone}</span>
                    </li>
                  ))}
                </ul>

                <div className="mt-auto flex flex-wrap gap-x-5 pt-6">
                  {step.links.map((link, index) => (
                    <Link
                      key={link.href}
                      href={link.href}
                      className={`inline-flex min-h-11 items-center text-sm font-bold underline-offset-4 hover:underline ${focusRing} ${index === 0 ? "text-brand" : "text-brand-ink"}`}
                    >
                      {link.label}
                    </Link>
                  ))}
                </div>
              </li>
            );
          })}
        </ol>
      </div>
    </section>
  );
}
