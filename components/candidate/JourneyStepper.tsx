"use client";

import Link from "next/link";
import { CheckCircle2, Circle, Clock } from "lucide-react";
import { cn } from "@/lib/utils";

export type JourneyStep = {
  id: string;
  label: string;
  done: boolean;
  href?: string;
  hint?: string;
};

export function JourneyStepper({ steps }: { steps: JourneyStep[] }) {
  const current = steps.findIndex((s) => !s.done);
  const activeIndex = current === -1 ? steps.length - 1 : current;

  return (
    <nav aria-label="Parcours candidat" className="rounded-xl border border-slate-200 bg-white p-4 shadow-sm dark:border-slate-800 dark:bg-slate-900">
      <ol
        className="flex items-center gap-2 overflow-x-auto rounded-lg focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand"
        tabIndex={0}
        aria-label="Étapes du parcours candidat, faites défiler horizontalement si nécessaire"
      >
        {steps.map((step, i) => {
          const done = step.done;
          const active = i === activeIndex && !done;
          return (
            <li key={step.id} className="flex min-w-[7rem] flex-1 items-center gap-2">
              <div className="flex flex-col items-center gap-1 text-center">
                <span
                  className={cn(
                    "flex h-8 w-8 items-center justify-center rounded-full border-2 text-xs font-bold",
                    done
                      ? "border-emerald-500 bg-emerald-50 text-emerald-700 dark:bg-emerald-950 dark:text-emerald-300"
                      : active
                        ? "border-brand bg-brand/10 text-brand"
                        : "border-slate-300 text-slate-500 dark:border-slate-600 dark:text-slate-400",
                  )}
                  aria-current={active ? "step" : undefined}
                >
                  {done ? <CheckCircle2 className="h-4 w-4" aria-hidden="true" /> : <span>{i + 1}</span>}
                </span>
                <span className={cn("text-xs font-semibold", done ? "text-emerald-700 dark:text-emerald-300" : active ? "text-brand" : "text-slate-500 dark:text-slate-400")}>
                  {step.label}
                </span>
                {step.hint && <span className="text-[10px] text-slate-500 dark:text-slate-400">{step.hint}</span>}
              </div>
              {i < steps.length - 1 && (
                <span className={cn("h-0.5 flex-1", done ? "bg-emerald-400" : "bg-slate-200 dark:bg-slate-700")} aria-hidden="true" />
              )}
            </li>
          );
        })}
      </ol>
    </nav>
  );
}

export { Clock, Circle };