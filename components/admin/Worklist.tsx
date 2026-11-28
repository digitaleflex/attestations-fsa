import Link from "next/link";
import { AlertTriangle, CheckCircle2, ChevronRight } from "lucide-react";
import { Card } from "@/components/ui/card";
import { cn } from "@/lib/utils";
import { countOverdue, formatAge, isOverdue } from "@/lib/admin/worklist";
import type { WorkQueue } from "@/lib/admin/worklist-data";

/**
 * « À traiter » : pour chaque file, les éléments en attente depuis le plus
 * longtemps. Une file illisible est annoncée comme telle, jamais comme vide.
 */
export function Worklist({ queues, now = new Date() }: { queues: WorkQueue[]; now?: Date }) {
  const busy = queues.filter((q) => q.total === null || q.total > 0);
  const allClear = queues.every((q) => q.total === 0);

  return (
    <section aria-labelledby="worklist-title" className="space-y-4">
      <h2 id="worklist-title" className="text-lg font-bold text-brand-ink dark:text-slate-100">
        À traiter
      </h2>

      {allClear ? (
        <Card className="flex items-center gap-3 rounded-2xl border-none bg-white p-6 shadow-sm dark:bg-slate-900">
          <CheckCircle2 aria-hidden="true" className="h-6 w-6 shrink-0 text-emerald-600" />
          <p className="text-sm font-medium text-brand-ink dark:text-slate-200">
            Tout est à jour : aucune demande en attente.
          </p>
        </Card>
      ) : (
        <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
          {busy.map((queue) => {
            const overdue = queue.items ? countOverdue(queue.items, now) : 0;
            return (
              <Card
                key={queue.key}
                className="rounded-2xl border-none bg-white p-5 shadow-sm dark:bg-slate-900"
              >
                <div className="mb-3 flex items-center justify-between gap-3">
                  <h3 className="text-sm font-bold text-brand-ink dark:text-slate-100">
                    {queue.label}
                    <span className="ml-2 rounded-lg bg-brand/10 px-2 py-0.5 text-xs font-bold text-brand">
                      {queue.total === null ? "—" : queue.total}
                      <span className="sr-only">{queue.total === null ? " indisponible" : " en attente"}</span>
                    </span>
                  </h3>
                  <Link
                    href={queue.href}
                    className="inline-flex min-h-11 items-center gap-1 rounded-lg px-2 text-xs font-bold text-brand hover:underline"
                  >
                    Tout voir
                    <ChevronRight aria-hidden="true" className="h-4 w-4" />
                  </Link>
                </div>

                {overdue > 0 && (
                  <p className="mb-3 flex items-center gap-2 text-xs font-semibold text-rose-700 dark:text-rose-300">
                    <AlertTriangle aria-hidden="true" className="h-4 w-4 shrink-0" />
                    {overdue === 1 ? "1 élément attend" : `${overdue} éléments attendent`} depuis plus de 48 h
                  </p>
                )}

                {queue.items === null ? (
                  <p role="status" className="text-sm text-brand-muted dark:text-slate-400">
                    Liste indisponible pour le moment.
                  </p>
                ) : (
                  <ul className="divide-y divide-slate-100 dark:divide-slate-800">
                    {queue.items.map((item) => {
                      const late = isOverdue(item.since, now);
                      return (
                        <li key={item.id}>
                          <Link
                            href={item.href}
                            className="flex min-h-11 items-center justify-between gap-3 py-2 hover:bg-slate-50 dark:hover:bg-slate-800/50"
                          >
                            <span className="min-w-0">
                              <span className="block truncate text-sm font-medium text-brand-ink dark:text-slate-100">
                                {item.title}
                              </span>
                              {item.subtitle && (
                                <span className="block truncate text-xs text-brand-muted dark:text-slate-400">
                                  {item.subtitle}
                                </span>
                              )}
                            </span>
                            <span
                              className={cn(
                                "shrink-0 text-xs font-semibold",
                                late ? "text-rose-700 dark:text-rose-300" : "text-brand-muted dark:text-slate-400",
                              )}
                            >
                              {formatAge(item.since, now)}
                              {late && <span className="sr-only"> (en retard)</span>}
                            </span>
                          </Link>
                        </li>
                      );
                    })}
                  </ul>
                )}
              </Card>
            );
          })}
        </div>
      )}
    </section>
  );
}
