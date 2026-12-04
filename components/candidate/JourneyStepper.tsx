"use client";

import {
  Award,
  BookOpenCheck,
  Check,
  ClipboardCheck,
  Copy,
  Eye,
  EyeOff,
  KeyRound,
  Lock,
  Route,
  UserRound,
  XCircle,
} from "lucide-react";
import type { LucideIcon } from "lucide-react";
import { div as MotionDiv, span as MotionSpan } from "framer-motion/client";
import { useReducedMotion } from "@/lib/framer-motion-client";
import { cn } from "@/lib/utils";
import { journeyProgress, type JourneyState, type JourneyStep } from "@/lib/candidate/dashboard";
import {
  attestationStatusLabel,
  examSessionStatusLabel,
} from "@/lib/candidate/status-labels";

const STATE_STYLE: Record<
  JourneyState,
  { circle: string; icon: string; label: string; detail: string; dot: string }
> = {
  done: {
    circle: "border-emerald-500 bg-emerald-50 text-emerald-800 dark:border-emerald-400 dark:bg-emerald-950 dark:text-emerald-200",
    icon: "text-emerald-700 dark:text-emerald-300",
    label: "text-emerald-800 dark:text-emerald-200",
    detail: "text-emerald-700 dark:text-emerald-300",
    dot: "bg-emerald-600",
  },
  current: {
    circle: "border-brand bg-brand text-white",
    icon: "text-brand",
    label: "text-brand",
    detail: "text-brand-dark dark:text-brand-light",
    dot: "bg-brand",
  },
  available: {
    circle: "border-brand bg-white text-brand dark:bg-slate-900",
    icon: "text-brand-accent-ink dark:text-slate-300",
    label: "text-brand-ink dark:text-brand-light",
    detail: "text-brand-muted dark:text-slate-300",
    dot: "bg-brand",
  },
  blocked: {
    circle: "border-amber-600 bg-amber-50 text-amber-900 dark:border-amber-400 dark:bg-amber-950 dark:text-amber-100",
    icon: "text-amber-800 dark:text-amber-200",
    label: "text-amber-900 dark:text-amber-100",
    detail: "text-amber-800 dark:text-amber-200",
    dot: "bg-amber-600",
  },
  rejected: {
    circle: "border-rose-600 bg-rose-50 text-rose-700 dark:border-rose-400 dark:bg-rose-950 dark:text-rose-200",
    icon: "text-rose-700 dark:text-rose-300",
    label: "text-rose-700 dark:text-rose-300",
    detail: "text-rose-700 dark:text-rose-300",
    dot: "bg-rose-600",
  },
  pending: {
    circle: "border-slate-300 bg-white text-slate-600 dark:border-slate-600 dark:bg-slate-900 dark:text-slate-300",
    icon: "text-brand-accent-ink dark:text-slate-400",
    label: "text-brand-ink dark:text-slate-200",
    detail: "text-brand-muted dark:text-slate-400",
    dot: "bg-slate-400",
  },
};

const STATE_NAME: Record<JourneyState, string> = {
  done: "Terminée",
  current: "En cours",
  available: "Disponible",
  blocked: "Bloquée",
  rejected: "Refusée",
  pending: "En attente",
};

/** Chaque étape a son dessin ; le numéro reste affiché dans le disque. */
const STEP_ICON: Record<JourneyStep["id"], LucideIcon> = {
  signup: UserRound,
  code: KeyRound,
  exam: BookOpenCheck,
  result: ClipboardCheck,
  attestation: Award,
};

/** Libellés du glossaire candidat pour les étapes portant un nom métier. */
const GLOSSARY_LABEL: Partial<Record<JourneyStep["id"], string>> = {
  exam: "Examen",
  result: "Résultat",
  attestation: "Attestation",
};

/**
 * Les états affichés sous une étape sont ceux de la table partagée, lus depuis
 * le statut métier fourni par `buildJourney` : une attestation verrouillée est
 * en délibération (pas « en validation ») et un document refusé porte son vrai
 * libellé. Les indications qui ne sont pas des statuts (« Ouvert », « Session
 * annoncée », « Identité à vérifier ») restent telles quelles.
 */
function statusHint(step: JourneyStep): string | undefined {
  if (step.state === "current" || step.state === "rejected") {
    if (step.id === "exam" || step.id === "result") {
      if (step.status) {
        const label = examSessionStatusLabel(step.status);
        if (label.label !== "Statut inconnu") return label.label;
      }
    } else if (step.id === "attestation" && step.status) {
      const label = attestationStatusLabel(step.status, { locked: step.locked });
      if (label.label !== "Statut inconnu") return label.label;
    }
  }
  return step.hint;
}

/**
 * Contrôle du code FSA dans l'étape 2. Le code complet n'est jamais fourni par
 * les endpoints de lecture : il n'arrive dans le navigateur qu'après une
 * révélation explicite (endpoint audité), et peut être masqué à nouveau ici.
 */
export interface JourneyCodeControl {
  /** Forme publique renvoyée par le dashboard (`•••••12345`). */
  masked: string | null;
  /** Code en clair après révélation, sinon `null`. */
  revealed: string | null;
  loading: boolean;
  copied?: boolean;
  onToggle: () => void;
  onCopy?: () => void;
}

/**
 * Sur mobile, une seule ligne de détail est affichée : on choisit l'étape qui
 * demande une action (bloquée, puis en cours, puis disponible), sinon la
 * dernière. Les cinq étapes restent visibles dans la rangée au-dessus.
 */
function focusStep(steps: readonly JourneyStep[]): JourneyStep | undefined {
  return (
    // Un refus réel ne doit jamais être masqué par une autre condition.
    steps.find((s) => s.state === "rejected") ??
    steps.find((s) => s.state === "blocked") ??
    steps.find((s) => s.state === "current") ??
    steps.find((s) => s.state === "available") ??
    steps.at(-1)
  );
}

/**
 * Parcours candidat compact : cinq étapes toujours présentes et numérotées,
 * y compris l'étape 2 « Code FSA ». Une seule rangée sur toutes les largeurs :
 * pas de carrousel, aucune étape cachée, et environ la moitié de la hauteur
 * d'une timeline verticale sur mobile. Le fil et les pastilles illustrent les
 * données de `buildJourney` ; le composant ne décide aucun état.
 */
export function JourneyStepper({
  steps,
  codeControl,
}: {
  steps: JourneyStep[];
  codeControl?: JourneyCodeControl;
}) {
  const reduceMotion = useReducedMotion();
  const doneCount = steps.filter((s) => s.state === "done").length;
  const progress = journeyProgress(steps);
  const progressLabel = `${doneCount} étape${doneCount > 1 ? "s" : ""} sur ${steps.length} terminée${doneCount > 1 ? "s" : ""}`;
  const lineTransition = { duration: reduceMotion ? 0 : 0.55, ease: [0.16, 1, 0.3, 1] as const };
  const focus = focusStep(steps);
  const focusStyle = focus ? STATE_STYLE[focus.state] : null;
  const focusLabel = focus ? (GLOSSARY_LABEL[focus.id] ?? focus.label) : "";
  const focusHint = focus ? (statusHint(focus) ?? STATE_NAME[focus.state]) : "";

  return (
    <section
      aria-labelledby="journey-title"
      className="rounded-2xl border border-app-line bg-white min-w-0 w-full overflow-x-clip p-3 shadow-sm dark:border-slate-800 dark:bg-slate-900 sm:p-5"
    >
      <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1">
        <h2
          id="journey-title"
          className="flex items-center gap-2 text-sm font-semibold text-brand-ink dark:text-slate-100 sm:text-base"
        >
          <Route className="h-4 w-4 shrink-0 text-brand" aria-hidden="true" />
          Votre parcours
        </h2>
        <p
          role="progressbar"
          aria-label={progressLabel}
          aria-valuenow={doneCount}
          aria-valuemin={0}
          aria-valuemax={steps.length}
          className="text-xs font-medium text-brand-muted dark:text-slate-300"
        >
          {progressLabel}
        </p>
      </div>

      <div className="relative mt-3 sm:mt-4">
        {/* Fil horizontal derrière les disques : décoratif, le compteur porte
            l'information. Rempli jusqu'aux étapes terminées consécutives. */}
        <div
          className="pointer-events-none absolute -translate-y-1/2 rounded-full bg-brand-line dark:bg-slate-700"
          style={{ left: "10%", right: "10%", top: 18, height: 3 }}
          aria-hidden="true"
        >
          <MotionDiv
            className="h-full w-full origin-left rounded-full bg-emerald-500"
            initial={{ scaleX: 0 }}
            animate={{ scaleX: progress }}
            transition={lineTransition}
          />
        </div>

        <ol className="relative z-10 grid w-full min-w-0 grid-cols-5 gap-1 sm:gap-2">
          {steps.map((step, i) => {
            const style = STATE_STYLE[step.state];
            const label = GLOSSARY_LABEL[step.id] ?? step.label;
            const hint = statusHint(step) ?? STATE_NAME[step.state];
            const Icon = STEP_ICON[step.id];
            return (
              <li
                key={step.id}
                aria-label={`Étape ${i + 1} : ${label} — ${STATE_NAME[step.state]}${hint !== STATE_NAME[step.state] ? ` — ${hint}` : ""}`}
                data-state={step.state}
                aria-current={step.state === "current" ? "step" : undefined}
                className="relative flex min-w-0 flex-col items-center gap-1.5 text-center"
              >
                <span
                  className={cn(
                    "relative flex h-9 w-9 shrink-0 items-center justify-center rounded-full border-2 text-xs font-bold tabular-nums",
                    style.circle,
                  )}
                >
                  {/* Le numéro est toujours rendu : l'étape 2 reste visible
                      même quand son état change (coche ou cadenas). */}
                  <span aria-hidden="true">{i + 1}</span>
                  {step.state === "done" && (
                    <MotionSpan
                      className="absolute -bottom-1 -right-1 flex h-4 w-4 items-center justify-center rounded-full bg-emerald-600 text-white ring-2 ring-white dark:ring-slate-900"
                      initial={{ opacity: reduceMotion ? 1 : 0, scale: reduceMotion ? 1 : 0.5 }}
                      animate={{ opacity: 1, scale: 1 }}
                      transition={{
                        duration: reduceMotion ? 0 : 0.22,
                        delay: reduceMotion ? 0 : Math.min(i * 0.05, 0.2),
                        ease: [0.16, 1, 0.3, 1],
                      }}
                    >
                      <Check className="h-2.5 w-2.5" strokeWidth={3} aria-hidden="true" />
                    </MotionSpan>
                  )}
                  {step.state === "blocked" && (
                    <span className="absolute -bottom-1 -right-1 flex h-4 w-4 items-center justify-center rounded-full bg-amber-600 text-white ring-2 ring-white dark:ring-slate-900" aria-hidden="true">
                      <Lock className="h-2.5 w-2.5" strokeWidth={3} />
                    </span>
                  )}
                  {step.state === "rejected" && (
                    <span className="absolute -bottom-1 -right-1 flex h-4 w-4 items-center justify-center rounded-full bg-rose-600 text-white ring-2 ring-white dark:ring-slate-900" aria-hidden="true">
                      <XCircle className="h-2.5 w-2.5" strokeWidth={3} />
                    </span>
                  )}
                  {step.state === "current" && (
                    <span className="journey-current-ring pointer-events-none absolute -inset-1 rounded-full border-2 border-brand" aria-hidden="true" />
                  )}
                </span>
                <span className="flex min-w-0 flex-col items-center">
                  <Icon className={cn("h-4 w-4 shrink-0", style.icon)} aria-hidden="true" />
                  <span className={cn("mt-1 block text-xs font-semibold leading-tight hyphens-auto sm:text-sm", style.label)}>
                    {label}
                  </span>
                  <span className={cn("mt-0.5 hidden text-xs leading-tight sm:block", style.detail)}>
                    {hint}
                  </span>
                  {step.id === "code" && codeControl?.masked && (
                    <button
                      type="button"
                      onClick={codeControl.onToggle}
                      disabled={codeControl.loading}
                      aria-label={codeControl.revealed ? "Masquer mon code FSA" : "Voir mon code FSA en clair"}
                      title={codeControl.revealed ? "Masquer mon code FSA" : "Voir mon code FSA en clair"}
                      className="mt-1.5 inline-flex min-h-11 w-full min-w-0 max-w-full items-center justify-center gap-1 overflow-hidden rounded-lg border border-app-line bg-white px-1 text-xs font-bold text-brand-ink hover:border-brand/40 hover:bg-slate-50 disabled:opacity-60 dark:bg-slate-900 dark:text-slate-100"
                    >
                      {codeControl.revealed ? (
                        <EyeOff className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                      ) : (
                        <Eye className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                      )}
                      <span className="min-w-0 flex-1 truncate">
                        {codeControl.revealed ? "Masquer" : codeControl.masked}
                      </span>
                    </button>
                  )}
                </span>
              </li>
            );
          })}
        </ol>
      </div>

      {/* Mobile : un seul détail, celui de l'étape qui demande une action.
          « Identité à vérifier » reste donc visible sans déplier quoi que ce soit. */}
      {focus && focusStyle && (
        <p className="mt-3 flex min-h-11 items-center gap-2 rounded-xl bg-slate-50 px-3 py-2 dark:bg-slate-800 sm:hidden">
          <span className={cn("h-2 w-2 shrink-0 rounded-full", focusStyle.dot)} aria-hidden="true" />
          <span className="min-w-0 break-words text-xs font-semibold text-brand-ink dark:text-slate-100">
            {focusLabel} · {focusHint}
          </span>
        </p>
      )}

      {/* Le code en clair n'apparaît qu'après la révélation explicite (audité),
          et peut être masqué à nouveau depuis ce panneau. */}
      {codeControl?.revealed && (
        <div
          role="status"
          className="mt-3 flex flex-wrap items-center justify-between gap-2 rounded-xl border border-app-line bg-slate-50 px-3 py-2 dark:bg-slate-800"
        >
          <div className="min-w-0">
            <p className="text-xs font-bold text-slate-600 dark:text-slate-300">Votre code FSA</p>
            <p className="break-all font-mono text-sm font-semibold text-brand-ink dark:text-slate-100">
              {codeControl.revealed}
            </p>
          </div>
          <div className="flex items-center gap-2">
            {codeControl.onCopy && (
              <button
                type="button"
                onClick={codeControl.onCopy}
                aria-label={codeControl.copied ? "Code FSA copié" : "Copier mon code FSA"}
                className="inline-flex min-h-11 items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 text-xs font-bold text-brand-ink hover:border-brand/40 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
              >
                {codeControl.copied ? (
                  <Check className="h-4 w-4 text-emerald-700" aria-hidden="true" />
                ) : (
                  <Copy className="h-4 w-4" aria-hidden="true" />
                )}
                <span>{codeControl.copied ? "Copié" : "Copier"}</span>
              </button>
            )}
            <button
              type="button"
              onClick={codeControl.onToggle}
              aria-label="Masquer mon code FSA"
              className="inline-flex min-h-11 items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 text-xs font-bold text-brand-ink hover:border-brand/40 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
            >
              <EyeOff className="h-4 w-4" aria-hidden="true" />
              <span>Masquer</span>
            </button>
          </div>
        </div>
      )}
    </section>
  );
}
