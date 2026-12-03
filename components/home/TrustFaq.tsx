import type { JSX, ReactNode } from "react";
import Link from "next/link";

const focusRing =
  "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand focus-visible:ring-offset-2";

const inlineLink = `font-bold text-brand underline-offset-4 hover:underline ${focusRing}`;

const questions: { question: string; answer: ReactNode }[] = [
  {
    question: "La préinscription vaut-elle inscription ?",
    answer:
      "Non. La préinscription envoie une demande à l'équipe FSA, qui recontacte le candidat. Elle ne vaut pas inscription définitive.",
  },
  {
    question: "Faut-il vérifier son identité pour passer un examen ?",
    answer:
      "Non. La vérification d'identité est demandée pour recevoir une attestation, pas pour démarrer l'épreuve.",
  },
  {
    question: "Comment accéder à un examen officiel ?",
    answer: (
      <>
        Il faut un compte candidat et une inscription active à l'épreuve, attribuée par l'équipe FSA. Les sessions et leurs conditions sont publiques sur{" "}
        <Link href="/examens" className={inlineLink}>
          /examens
        </Link>
        .
      </>
    ),
  },
  {
    question: "Les examens d'entraînement donnent-ils une attestation ?",
    answer:
      "Non. Ce sont des examens d'entraînement ; seuls les examens officiels réussis peuvent donner lieu à une attestation.",
  },
  {
    question: "Quand les résultats sont-ils disponibles ?",
    answer:
      "Après la soumission, l'épreuve est corrigée selon les règles de l'établissement ; les notes sont publiées selon les paramètres de l'épreuve.",
  },
  {
    question: "Comment vérifier une attestation ?",
    answer: (
      <>
        Saisissez le code sur{" "}
        <Link href="/verifier" className={inlineLink}>
          /verifier
        </Link>
        , service public et gratuit, sans compte.
      </>
    ),
  },
  {
    question: "Puis-je repasser une épreuve ?",
    answer:
      "Une session par épreuve et par candidat ; après soumission, il n'y a pas de nouveau départ.",
  },
];

/** Confiance, FAQ, informations pratiques et conversion finale. */
export function TrustFaq(): JSX.Element {
  return (
    <>
      <section
        aria-labelledby="faq-title"
        className="w-full bg-white px-5 py-14 sm:px-6 md:py-20"
      >
        <div className="mx-auto max-w-6xl">
          <h2
            id="faq-title"
            className="text-3xl font-bold leading-tight text-brand-ink sm:text-4xl"
          >
            Questions fréquentes
          </h2>

          <div className="mt-8 grid gap-3">
            {questions.map((item) => (
              <details
                key={item.question}
                className="rounded-xl border border-brand-line bg-white"
              >
                <summary
                  className={`flex min-h-11 cursor-pointer items-center rounded-xl px-4 py-3 text-sm font-bold text-brand-ink ${focusRing}`}
                >
                  {item.question}
                </summary>
                <div className="border-t border-brand-line px-4 py-4 text-sm leading-relaxed text-brand-muted">
                  {item.answer}
                </div>
              </details>
            ))}
          </div>

          <div className="mt-10 grid gap-5 md:grid-cols-3">
            <div className="rounded-2xl border border-brand-line bg-brand-line/30 p-6">
              <h3 className="text-lg font-bold text-brand-ink">
                Informations pratiques
              </h3>
              <ul className="mt-4 space-y-1 text-sm leading-relaxed text-brand-ink">
                <li className="flex min-h-11 items-center">
                  Abomey-Calavi, Bénin
                </li>
                <li className="flex min-h-11 items-center">
                  <a
                    href="tel:+2290191076093"
                    className={`underline-offset-4 hover:underline ${focusRing}`}
                  >
                    +229 01 91 07 60 93
                  </a>
                </li>
                <li className="flex min-h-11 items-center">
                  <a
                    href="mailto:contact@fermestandre.com"
                    className={`underline-offset-4 hover:underline ${focusRing}`}
                  >
                    contact@fermestandre.com
                  </a>
                </li>
                <li className="flex min-h-11 items-center gap-x-5">
                  <Link href="/contact" className={`font-bold text-brand ${focusRing}`}>
                    Contact
                  </Link>
                  <Link href="/signalement" className={`font-bold text-brand ${focusRing}`}>
                    Signaler un problème
                  </Link>
                </li>
              </ul>
            </div>

            <div className="rounded-2xl border border-brand-line bg-brand-line/30 p-6">
              <h3 className="text-lg font-bold text-brand-ink">
                Modalités de formation
              </h3>
              <p className="mt-4 text-sm leading-relaxed text-brand-muted">
                La préinscription envoie une demande à l'équipe FSA : elle ne vaut pas inscription définitive. L'équipe FSA recontacte le candidat.
              </p>
              <Link
                href="/formations/inscription"
                className={`mt-4 inline-flex min-h-11 items-center text-sm font-bold text-brand underline-offset-4 hover:underline ${focusRing}`}
              >
                Demander une préinscription
              </Link>
            </div>

            <div className="rounded-2xl border border-brand-line bg-brand-line/30 p-6">
              <h3 className="text-lg font-bold text-brand-ink">Attestations</h3>
              <p className="mt-4 text-sm leading-relaxed text-brand-muted">
                Les attestations sont délivrées après réussite d'un examen officiel et vérification de l'identité. Le code de l'attestation permet de la vérifier sur{" "}
                <Link href="/verifier" className={inlineLink}>
                  /verifier
                </Link>
                . Plus d'informations sur{" "}
                <Link href="/legal/attestations" className={inlineLink}>
                  /legal/attestations
                </Link>
                .
              </p>
            </div>
          </div>
        </div>
      </section>

      <section
        aria-labelledby="cta-title"
        className="w-full bg-brand-ink px-5 py-14 sm:px-6 md:py-20"
      >
        <div className="mx-auto flex max-w-6xl flex-col items-start gap-6">
          <span aria-hidden="true" className="block h-1 w-14 rounded-xl bg-brand" />
          <h2
            id="cta-title"
            className="text-3xl font-bold leading-tight text-white sm:text-4xl"
          >
            Prêt à rejoindre la FSA ?
          </h2>
          <div className="flex w-full flex-col gap-3 sm:w-auto sm:flex-row">
            <Link
              href="/formations/inscription"
              className={`inline-flex min-h-12 items-center justify-center rounded-xl bg-brand px-6 py-3 text-sm font-bold text-white ${focusRing}`}
            >
              Demander une préinscription
            </Link>
            <Link
              href="/formations"
              className={`inline-flex min-h-11 items-center justify-center rounded-xl px-6 py-3 text-sm font-bold text-white underline-offset-4 hover:underline ${focusRing}`}
            >
              Voir les formations
            </Link>
          </div>
        </div>
      </section>
    </>
  );
}
