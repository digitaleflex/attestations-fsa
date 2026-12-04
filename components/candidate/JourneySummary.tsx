"use client";

import { JourneyStepper, focusStep, GLOSSARY_LABEL } from "@/components/candidate/JourneyStepper";
import { journeyProgress, type JourneyStep } from "@/lib/candidate/dashboard";

/**
 * Résumé compact du parcours (#493) : progression + étape qui demande une
 * action, sans répéter les cinq pastilles en permanence. Le détail complet
 * reste consultable à la demande ; une étape refusée ou bloquée y reste
 * visible car elle devient l'étape mise en avant.
 */
export function JourneySummary({ steps }: { steps: JourneyStep[] }) {
  const doneCount = steps.filter((s) => s.state === "done").length;
  const progressLabel = `${doneCount} étape${doneCount > 1 ? "s" : ""} sur ${steps.length} terminée${doneCount > 1 ? "s" : ""}`;
  const focus = focusStep(steps);

  return (
    <section
      aria-labelledby="journey-summary-title"
      className="min-w-0 rounded-xl border border-app-line bg-app-surface"
    >
      <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1 border-b border-app-line px-4 py-3 sm:px-5">
        <h2
          id="journey-summary-title"
          className="flex min-w-0 items-center gap-2.5 text-base font-semibold text-app-ink"
        >
          <span
            aria-hidden="true"
            className="inline-block h-3.5 w-1.5 shrink-0 rounded-sm bg-brand"
          />
          Votre parcours
        </h2>
        <p
          role="progressbar"
          aria-label={progressLabel}
          aria-valuenow={doneCount}
          aria-valuemin={0}
          aria-valuemax={steps.length}
          className="text-xs font-medium text-app-muted"
        >
          {progressLabel}
        </p>
      </div>
      <div className="space-y-3 px-4 py-4 sm:px-5">
        {focus && (
          <p className="flex min-h-11 items-center gap-2 text-sm">
            <span
              aria-hidden="true"
              className="h-2 w-2 shrink-0 rounded-full bg-brand"
            />
            <span className="min-w-0 break-words font-semibold text-app-ink">
              {GLOSSARY_LABEL[focus.id] ?? focus.label}
              {focus.hint ? (
                <span className="font-normal text-app-muted"> · {focus.hint}</span>
              ) : null}
            </span>
          </p>
        )}
        <div className="h-2 overflow-hidden rounded-full bg-app-bg">
          <div
            aria-hidden="true"
            className="h-full rounded-full bg-emerald-500 transition-all"
            style={{ width: `${Math.round(journeyProgress(steps) * 100)}%` }}
          />
        </div>
        <details>
          <summary className="inline-flex min-h-11 cursor-pointer items-center text-sm font-semibold text-brand-dark">
            Voir le détail des 5 étapes
          </summary>
          <div className="pt-1">
            <JourneyStepper steps={steps} />
          </div>
        </details>
      </div>
    </section>
  );
}
