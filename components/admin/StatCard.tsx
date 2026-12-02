import * as React from "react";
import { LucideIcon } from "lucide-react";
import { cn } from "@/lib/utils";

export type StatCardColor = "brand" | "success" | "warning" | "error";

const colorStyles: Record<StatCardColor, { iconBg: string; iconText: string }> = {
  brand: { iconBg: "bg-red-50 dark:bg-red-950", iconText: "text-red-600 dark:text-red-300" },
  success: { iconBg: "bg-emerald-50 dark:bg-emerald-950", iconText: "text-emerald-600 dark:text-emerald-300" },
  warning: { iconBg: "bg-amber-50 dark:bg-amber-950", iconText: "text-amber-600 dark:text-amber-300" },
  error: { iconBg: "bg-red-50 dark:bg-red-950", iconText: "text-red-600 dark:text-red-300" },
};

export interface StatCardProps {
  title: string;
  value: string | number;
  icon: LucideIcon;
  color?: StatCardColor;
  trend?: string;
  className?: string;
  /**
   * Statistique interactive : filtrer la liste associée au clic.
   * Rendu en `<button>` avec `aria-pressed` quand la sélection est active.
   */
  onSelect?: () => void;
  selected?: boolean;
}

export function StatCard({
  title,
  value,
  icon: Icon,
  color = "brand",
  trend,
  className,
  onSelect,
  selected,
}: StatCardProps) {
  const styles = colorStyles[color];

  const body = (
    <div className="flex items-start justify-between gap-3">
      <div className="min-w-0 flex-1">
        <p className="line-clamp-2 min-h-[2.5rem] text-sm font-medium leading-5 text-[var(--admin-text-secondary)]">
          {title}
        </p>
        <p className="mt-1 text-2xl font-bold text-[var(--admin-text)] sm:text-3xl">
          {value}
        </p>
        {trend ? (
          <p className="mt-1 text-xs text-[var(--admin-text-secondary)]">
            {trend}
          </p>
        ) : null}
      </div>
      <div
        className={cn(
          "flex h-10 w-10 shrink-0 items-center justify-center rounded-lg",
          styles.iconBg,
          styles.iconText
        )}
        aria-hidden="true"
      >
        <Icon className="h-5 w-5" />
      </div>
    </div>
  );

  if (!onSelect) {
    return (
      <div
        className={cn(
          "rounded-xl border bg-[var(--admin-surface)] p-4 shadow-sm transition-shadow hover:shadow-md sm:p-5",
          "border-[var(--admin-border)]",
          className
        )}
      >
        {body}
      </div>
    );
  }

  return (
    <button
      type="button"
      onClick={onSelect}
      aria-pressed={selected ?? undefined}
      aria-label={`${title} : ${value}. Filtrer la liste.`}
      className={cn(
        "w-full rounded-xl border bg-[var(--admin-surface)] p-4 text-left shadow-sm transition-shadow hover:shadow-md focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--admin-primary)] sm:p-5",
        selected
          ? "border-[var(--admin-primary)] ring-1 ring-[var(--admin-primary)]"
          : "border-[var(--admin-border)]",
        className
      )}
    >
      {body}
    </button>
  );
}

export default StatCard;
