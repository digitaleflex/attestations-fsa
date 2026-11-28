import * as React from "react";
import { cn } from "@/lib/utils";
import {
  getStatusMeta,
  STATUS_TONE_CLASSES,
  type StatusDomain,
} from "@/lib/admin/status";

export interface StatusBadgeProps {
  domain: StatusDomain;
  status: string;
  className?: string;
}

export function StatusBadge({ domain, status, className }: StatusBadgeProps) {
  const meta = getStatusMeta(domain, status);
  return (
    <span
      className={cn(
        "inline-flex items-center rounded-full border px-3 py-1 text-xs font-bold",
        STATUS_TONE_CLASSES[meta.tone],
        className,
      )}
    >
      {meta.label}
    </span>
  );
}
