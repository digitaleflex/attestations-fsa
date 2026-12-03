"use client";

import { CheckCircle2, Lock } from "lucide-react";
import { cn } from "@/lib/utils";
import type { JourneyState, JourneyStep } from "@/lib/candidate/dashboard";
import {
  attestationStatusLabel,
  examSessionStatusLabel,
} from "@/lib/candidate/status-labels";

const STATE_STYLE: Record<JourneyState, { circle: string; label: string }> = {
  done: {
    circle: "border-emerald-500 bg-emerald-50 text-emerald-700 dark:bg-emerald-950 dark:text-emerald-300",
    label: "text-emerald-700 dark:text-emerald-300",
  },
  current: {
    circle: "border-brand bg-brand text-white",
    label: "text-brand",
  },
  available: {
    circle: "border-brand bg-white text-brand dark:bg-slate-900",
    label: "text-brand-dark",
  },
  blocked: {
    circle: "border-amber-600 bg-amber-50 text-amber-800 dark:bg-amber-950 dark:text-amber-300",
    label: "text-amber-800 dark:text-amber-300",
  },
  pending: {
    circle: "border-slate-300 text-slate-600 dark:border-slate-600 dark:text-slate-400",
    label: "text-slate-600 dark:text-slate-400",
  },
};

const STATE_NAME: Record<JourneyState, string> = {
  done: "terminée",
  current: "en cours",
  available: "disponible",
  blocked: "bloquée",
  pending: "en attente",
};

/** Libellés du glossaire candidat pour les étapes portant un nom métier. */
const GLOSSARY_LABEL: Partial<Record<JourneyStep["id"], string>> = {
  exam: "Examen",
  result: "Résultat",
  attestation: "Attestation",
};

/**
 * Les états affichés sous une étape sont ceux de la table partagée ; les
 * indications qui ne sont pas des statuts (« Ouvert », « Session annoncée »)
 * restent telles quelles.
 */
function statusHint(step: JourneyStep): string | undefined {
  if (!step.hint) return undefined;
  if (step.state === "current") {
    if (step.id === "exam") return examSessionStatusLabel("IN_PROGRESS").label;
    if (step.id === "result") return examSessionStatusLabel("PENDING_REVIEW").label;
    if (step.id === "attestation") return attestationStatusLabel("PENDING").label;
  }
  return step.hint;
}

/**
 * Parcours candidat : cinq étapes visibles en entier, y compris à 390 px.
 * Chaque état est fourni par les données métier (`buildJourney`) : le
 * composant ne décide rien et ne marque jamais une étape terminée seul.
 */
export function JourneyStepper({ steps }: { steps: JourneyStep[] }) {
  const doneCount = steps.filter((s) => s.state === "done").length;

  return (
    <nav
      aria-label="Parcours candidat"
      className="rounded-xl border border-slate-200 bg-white p-3 shadow-none dark:border-slate-800 dark:bg-slate-900 sm:p-4"
    >
      <div className="mb-3 flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1">
        <p className="text-sm font-semibold text-slate-800 dark:text-slate-100">Votre parcours</p>
        <p className="text-xs text-slate-600 dark:text-slate-400">
          {doneCount} étape{doneCount > 1 ? "s" : ""} sur {steps.length} terminée{doneCount > 1 ? "s" : ""}
        </p>
      </div>
      {/* En dessous de 360 px, cinq colonnes écrasent les libellés : on passe
          à trois colonnes (deux lignes) sans réduire la taille du texte. */}
      <ol className="grid grid-cols-3 gap-2 min-[360px]:grid-cols-5 min-[360px]:gap-1 sm:gap-2">
        {steps.map((step, i) => {
          const style = STATE_STYLE[step.state];
          const label = GLOSSARY_LABEL[step.id] ?? step.label;
          const hint = statusHint(step);
          return (
            <li
              key={step.id}
              className="flex min-w-0 flex-col items-center gap-1.5 text-center"
              aria-label={`${label} : ${STATE_NAME[step.state]}`}
            >
              <span
                className={cn(
                  "flex h-8 w-8 shrink-0 items-center justify-center rounded-full border-2 text-xs font-bold",
                  style.circle,
                )}
                aria-current={step.state === "current" ? "step" : undefined}
              >
                {step.state === "done" ? (
                  <CheckCircle2 className="h-4 w-4" aria-hidden="true" />
                ) : step.state === "blocked" ? (
                  <Lock className="h-3.5 w-3.5" aria-hidden="true" />
                ) : (
                  <span aria-hidden="true">{i + 1}</span>
                )}
              </span>
              <span className={cn("text-xs font-semibold leading-tight", style.label)}>
                {label}
              </span>
              {hint && (
                <span className="text-xs leading-tight text-slate-600 dark:text-slate-400">
                  {hint}
                </span>
              )}
            </li>
          );
        })}
      </ol>
    </nav>
  );
}
