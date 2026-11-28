"use client";

import { useEffect, useRef } from "react";
import { ArrowDown, ArrowUp, ArrowUpDown } from "lucide-react";
import { Button } from "@/components/ui/button";
import type { User } from "@/types";

export type SortField = "name" | "email" | "createdAt" | "updatedAt";
export type SortDirection = "asc" | "desc";

export const initialsOf = (u: User): string => {
  const base = (u.name || u.email || "?").trim();
  const parts = base.split(/\s+/).filter(Boolean);
  if (parts.length > 1) {
    return `${parts[0][0]}${parts[parts.length - 1][0]}`.toUpperCase();
  }
  return base.slice(0, 2).toUpperCase();
};

export function ariaSortOf(
  field: SortField,
  sort: SortField,
  direction: SortDirection,
): "ascending" | "descending" | "none" {
  if (sort !== field) return "none";
  return direction === "asc" ? "ascending" : "descending";
}

export function RowCheckbox({
  checked,
  indeterminate,
  onChange,
  label,
}: {
  checked: boolean;
  indeterminate?: boolean;
  onChange: (checked: boolean) => void;
  label: string;
}) {
  const ref = useRef<HTMLInputElement>(null);
  useEffect(() => {
    if (ref.current) ref.current.indeterminate = Boolean(indeterminate);
  }, [indeterminate]);
  return (
    <span className="flex h-11 w-11 items-center justify-center">
      <input
        ref={ref}
        type="checkbox"
        checked={checked}
        onChange={(e) => onChange(e.target.checked)}
        aria-label={label}
        className="h-5 w-5 shrink-0 cursor-pointer rounded-lg accent-brand focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand"
      />
    </span>
  );
}

export function SortButton({
  field,
  label,
  sort,
  direction,
  onToggle,
}: {
  field: SortField;
  label: string;
  sort: SortField;
  direction: SortDirection;
  onToggle: (field: SortField) => void;
}) {
  const active = sort === field;
  const next = !active || direction === "desc" ? "croissant" : "décroissant";
  return (
    <Button
      type="button"
      variant="ghost"
      onClick={() => onToggle(field)}
      aria-label={`Trier par ${label}, ordre ${next}`}
      className="h-auto min-h-11 gap-1.5 rounded-lg px-1 text-left text-xs font-bold uppercase tracking-wider hover:bg-transparent"
    >
      {label}
      <span aria-hidden="true" className={active ? "text-brand" : "text-slate-400"}>
        {active ? (
          direction === "asc" ? (
            <ArrowUp className="h-3.5 w-3.5" />
          ) : (
            <ArrowDown className="h-3.5 w-3.5" />
          )
        ) : (
          <ArrowUpDown className="h-3.5 w-3.5" />
        )}
      </span>
    </Button>
  );
}
