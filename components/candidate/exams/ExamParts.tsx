"use client";

import type { ReactNode } from "react";
import Link from "next/link";
import {
  BarChart3,
  BookOpen,
  Calendar,
  Clock,
  EyeOff,
  Lock,
  Play,
} from "lucide-react";
import { cn } from "@/lib/utils";
import { examDisplayStatusLabel, type StatusTone } from "@/lib/candidate/status-labels";
import type { CandidateExam } from "@/lib/candidate/types";
import { formatAppDateTime, type ScheduleView } from "@/lib/exams/schedule-ui";

export type ExamTone = "neutral" | "brand" | "success" | "warning" | "error";

const TONE_CLASS: Record<ExamTone, string> = {
  neutral: "border-app-line bg-app-surface text-app-muted",
  brand: "border-brand/30 bg-brand/5 text-brand",
  success: "border-app-success/30 bg-app-success/5 text-app-success",
  warning: "border-app-warning/30 bg-app-warning/5 text-app-warning",
  error: "border-app-error/30 bg-app-error/5 text-app-error",
};

/** Traduction des tons canoniques vers les jetons Minimal Academic. */
const TONE_BY_STATUS: Record<StatusTone, ExamTone> = {
  positive: "success",
  info: "brand",
  warning: "warning",
  negative: "error",
  neutral: "neutral",
};

export function statusLabel(status: string): string {
  return examDisplayStatusLabel(status).label;
}

export function statusTone(status: string): ExamTone {
  return TONE_BY_STATUS[examDisplayStatusLabel(status).tone];
}

export function StatusBadge({
  status,
  locked = false,
}: {
  status: string;
  locked?: boolean;
}) {
  const label = locked ? "À venir" : statusLabel(status);
  const tone = locked ? "neutral" : statusTone(status);
  return (
    <span
      className={cn(
        "inline-flex min-h-7 items-center rounded-md border px-2 text-xs font-semibold",
        TONE_CLASS[tone],
      )}
    >
      {label}
    </span>
  );
}

export function TypeBadge({ type }: { type: string }) {
  const mock = type === "MOCK";
  return (
    <span
      className={cn(
        "inline-flex min-h-7 items-center rounded-md border px-2 text-xs font-semibold",
        mock ? TONE_CLASS.brand : TONE_CLASS.neutral,
      )}
      title={
        mock
          ? "Épreuve d'entraînement : ne délivre pas d'attestation"
          : "Épreuve officielle : peut délivrer une attestation"
      }
    >
      {mock ? "Entraînement" : "Officielle"}
    </span>
  );
}

export function ExamTabs({
  tab,
  onChange,
}: {
  tab: "OFFICIAL" | "MOCK";
  onChange: (tab: "OFFICIAL" | "MOCK") => void;
}) {
  const tabs = [
    { key: "OFFICIAL" as const, label: "Épreuves officielles" },
    { key: "MOCK" as const, label: "Épreuves blanches" },
  ];
  return (
    <div
      role="tablist"
      aria-label="Type d'épreuve"
      className="flex gap-5 border-b border-app-line"
    >
      {tabs.map((item) => (
        <button
          key={item.key}
          type="button"
          role="tab"
          aria-selected={tab === item.key}
          onClick={() => onChange(item.key)}
          className={cn(
            "min-h-11 border-b-2 px-0.5 text-sm font-semibold transition-colors",
            tab === item.key
              ? "border-brand text-app-ink"
              : "border-transparent text-app-muted hover:text-app-ink",
          )}
        >
          {item.label}
        </button>
      ))}
    </div>
  );
}

export interface StatItem {
  label: string;
  value: number | string;
  /** Unité affichée après la valeur (ex. « % »), sans changer son type. */
  suffix?: string;
  tone?: ExamTone;
}

/** Bandeau de chiffres compact : pas de cartes, pas de gros compteurs. */
export function StatsStrip({
  items,
  columns = "grid grid-cols-2 gap-y-4 sm:grid-cols-3 lg:grid-cols-6",
}: {
  items: StatItem[];
  columns?: string;
}) {
  return (
    <dl className={cn("border-y border-app-line py-4", columns)}>
      {items.map((item, index) => (
        <div
          key={item.label}
          className={cn(
            "flex min-w-0 flex-col gap-0.5 px-3 first:pl-0 sm:px-4 sm:first:pl-0",
            index > 0 && "border-l border-app-line",
          )}
        >
          <dt className="text-xs text-app-muted">{item.label}</dt>
          <dd
            className={cn(
              "text-lg font-semibold tabular-nums text-app-ink",
              item.tone === "success" && "text-app-success",
              item.tone === "warning" && "text-app-warning",
              item.tone === "brand" && "text-brand",
            )}
          >
            {item.value}
            {item.suffix}
          </dd>
        </div>
      ))}
    </dl>
  );
}

export function ExamEmptyState({
  filtered,
  onReset,
}: {
  filtered: boolean;
  onReset: () => void;
}) {
  return (
    <div className="flex flex-col items-center gap-3 px-4 py-12 text-center">
      <BookOpen className="h-9 w-9 text-app-muted" aria-hidden="true" />
      <p className="text-base font-semibold text-app-ink">
        {filtered
          ? "Aucune épreuve ne correspond à ce filtre"
          : "Aucune épreuve disponible pour le moment"}
      </p>
      <p className="max-w-md text-sm text-app-muted">
        {filtered
          ? "Modifiez ou réinitialisez le filtre pour retrouver vos épreuves."
          : "Quand une épreuve sera ouverte ou annoncée, elle apparaîtra ici."}
      </p>
      {filtered && (
        <button
          type="button"
          onClick={onReset}
          className="mt-1 min-h-11 rounded-lg border border-app-line px-4 text-sm font-semibold text-app-ink hover:bg-app-bg"
        >
          Réinitialiser le filtre
        </button>
      )}
    </div>
  );
}

export interface ExamRowProps {
  exam: CandidateExam;
  locked: boolean;
  schedule: ScheduleView;
  concerned: boolean;
  score: number | null;
  opensNote?: ReactNode;
  countdown?: ReactNode;
  actionHref: string;
  actionLabel: string;
  onPrefetch: () => void;
}

/** Une ligne d'épreuve : séparateurs, pas de carte imbriquée. */
export function ExamRow({
  exam,
  locked,
  schedule,
  concerned,
  score,
  opensNote,
  countdown,
  actionHref,
  actionLabel,
  onPrefetch,
}: ExamRowProps) {
  const primary = exam.status === "AVAILABLE" && !locked;

  return (
    <li className="border-b border-app-line py-5 last:border-b-0">
      <div className="flex flex-col gap-4 lg:flex-row lg:items-start lg:justify-between">
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-2">
            <h3 className="text-base font-semibold text-app-ink sm:text-lg">
              {exam.examName}
            </h3>
            {concerned && (
              <span className="inline-flex min-h-7 items-center rounded-md border border-app-success/30 bg-app-success/5 px-2 text-xs font-semibold text-app-success">
                Concerné
              </span>
            )}
          </div>

          <div className="mt-2 flex flex-wrap items-center gap-2">
            <StatusBadge status={exam.status} locked={locked} />
            <TypeBadge type={exam.type} />
          </div>

          {locked ? (
            <p className="mt-3 flex items-center gap-2 text-sm text-app-muted">
              <EyeOff className="h-4 w-4 shrink-0" aria-hidden="true" />
              Détails disponibles dès l&apos;ouverture
            </p>
          ) : exam.type === "MOCK" ? (
            <p className="mt-3 text-sm leading-relaxed text-app-muted">
              Énoncé et chiffres communiqués uniquement au démarrage de l&apos;épreuve.
            </p>
          ) : (
            <p className="mt-3 text-sm leading-relaxed text-app-muted">
              {exam.examDescription || "Aucune description disponible pour cette épreuve."}
            </p>
          )}

          <div className="mt-3 flex flex-wrap items-center gap-x-5 gap-y-2 text-sm text-app-muted">
            {locked ? (
              <span className="flex items-center gap-2">
                <Lock className="h-4 w-4" aria-hidden="true" />
                Durée et barème communiqués à l&apos;ouverture
              </span>
            ) : (
              <>
                <span className="flex items-center gap-2">
                  <Clock className="h-4 w-4" aria-hidden="true" />
                  {exam.duration || "Illimité"}
                </span>
                <span className="flex items-center gap-2">
                  <BarChart3 className="h-4 w-4" aria-hidden="true" />
                  {exam.questionCount || 0} questions
                </span>
              </>
            )}
            {exam.scheduledAt && (
              <span className="flex items-center gap-2">
                <Calendar className="h-4 w-4" aria-hidden="true" />
                {formatAppDateTime(exam.scheduledAt)}
              </span>
            )}
          </div>

          {exam.status === "COMPLETED" && (
            <div className="mt-3 flex items-center gap-3 text-sm">
              <span className="text-app-muted">
                {score === null ? "Notes masquées" : "Score obtenu"}
              </span>
              {score !== null && (
                <span className="font-semibold tabular-nums text-app-ink">{score}%</span>
              )}
            </div>
          )}

          {exam.status === "SUBMITTED" && (
            <p className="mt-3 flex items-center gap-2 text-sm text-app-warning">
              <Clock className="h-4 w-4" aria-hidden="true" />
              En attente de correction par l&apos;administration
            </p>
          )}

          {opensNote}
          {countdown}
        </div>

        <div className="shrink-0 lg:ml-6 lg:w-52">
          {locked ? (
            <button
              type="button"
              disabled
              aria-describedby={
                schedule.opensAt ? `opens-${exam.id}` : undefined
              }
              className="flex min-h-11 w-full items-center justify-center gap-2 rounded-lg border border-app-line bg-app-bg text-sm font-semibold text-app-muted"
            >
              <Lock className="h-4 w-4" aria-hidden="true" />
              Accès verrouillé
            </button>
          ) : (
            <Link
              href={actionHref}
              onMouseEnter={onPrefetch}
              className={cn(
                "flex min-h-11 w-full items-center justify-center gap-2 rounded-lg px-4 text-sm font-semibold",
                primary
                  ? "bg-brand text-white hover:bg-brand-dark"
                  : "border border-app-line bg-app-surface text-app-ink hover:bg-app-bg",
              )}
            >
              {primary ? (
                <Play className="h-4 w-4" aria-hidden="true" />
              ) : (
                <BarChart3 className="h-4 w-4" aria-hidden="true" />
              )}
              {actionLabel}
            </Link>
          )}
        </div>
      </div>
    </li>
  );
}
