"use client";

import React from "react";
import { useState } from "react";
import { useInfiniteQuery, useQuery, useQueryClient } from "@tanstack/react-query";
import Link from "next/link";
import { Calendar } from "lucide-react";
import { CandidateErrorState, CandidateLoading } from "@/components/CandidateStates";
import { SecondCountdown } from "@/components/SecondCountdown";
import { CountdownTimer } from "@/components/CountdownTimer";
import type { CandidateExam, CandidateExamStats } from "@/lib/candidate/types";
import { visibleScorePercent } from "@/lib/candidate/score";
import { apiFetch } from "@/lib/api-client";
import {
  APP_TIMEZONE_LABEL,
  formatAppLongDate,
  getScheduleView,
} from "@/lib/exams/schedule-ui";
import {
  ExamEmptyState,
  ExamRow,
  ExamTabs,
  StatsStrip,
  type StatItem,
} from "@/components/candidate/exams/ExamParts";
import { Button } from "@/components/ui/button";

type ScheduledExam = {
  id: string;
  name?: string | null;
  title?: string | null;
  description?: string | null;
  scheduledAt: string;
  opensOn?: string | null;
  isAvailable?: boolean | null;
  status: string;
  duration?: number | null;
};

const STATUS_OPTIONS = [
  { value: "all", label: "Tous" },
  { value: "AVAILABLE", label: "Disponibles" },
  { value: "IN_PROGRESS", label: "En cours" },
  { value: "SUBMITTED", label: "En correction" },
  { value: "COMPLETED", label: "Terminés" },
] as const;

export default function UserExamsPage() {
  const queryClient = useQueryClient();
  const [statusFilter, setStatusFilter] = useState("all");
  const [tab, setTab] = useState<"OFFICIAL" | "MOCK">("OFFICIAL");

  const { data: profile } = useQuery({
    queryKey: ["user-profile"],
    queryFn: () => apiFetch<{ formationId?: string | null }>("/api/user/profile"),
    staleTime: 5 * 60 * 1000,
  });

  const {
    data,
    isLoading,
    isError,
    isFetching,
    refetch,
    fetchNextPage,
    hasNextPage,
    isFetchingNextPage,
  } = useInfiniteQuery({
    queryKey: ["user-exams", tab],
    queryFn: ({ pageParam }) =>
      apiFetch<{ exams: CandidateExam[]; stats: CandidateExamStats; nextCursor: string | null }>(
        `/api/user/exams?type=${tab}${pageParam ? `&cursor=${encodeURIComponent(pageParam as string)}` : ""}`,
      ),
    initialPageParam: undefined as unknown as string,
    getNextPageParam: (lastPage) => lastPage.nextCursor ?? undefined,
    staleTime: 2 * 60 * 1000,
  });

  // Sessions paginées (curseur) + catalogue de la première page : les stats
  // restent globales quel que soit le nombre de pages chargées.
  const submittedExams = (data?.pages ?? []).flatMap((page) =>
    page.exams.filter((exam) => exam.status !== "AVAILABLE"),
  );
  const availableExams = (data?.pages[0]?.exams ?? []).filter(
    (exam) => exam.status === "AVAILABLE",
  );
  const listStats = data?.pages[0]?.stats;
  const loadedSessions = submittedExams.length;

  const { data: scheduledData, isLoading: scheduledLoading } = useQuery({
    queryKey: ["scheduled-exams", "OFFICIAL"],
    queryFn: () =>
      apiFetch<{ exams: ScheduledExam[] }>("/api/exams/scheduled?type=OFFICIAL"),
    staleTime: 60 * 1000,
  });

  const scheduled = scheduledData?.exams ?? [];
  const scheduledIds = new Set(scheduled.map((exam) => exam.id));

  // Les épreuves annoncées sont déjà présentées dans la section dédiée.
  // Le filtre de statut s'applique aux pages chargées ; « Afficher plus »
  // charge les sessions suivantes côté serveur (#489).
  const filteredExams = [...submittedExams, ...availableExams].filter((exam) => {
    if (statusFilter !== "all" && exam.status !== statusFilter.toUpperCase()) {
      return false;
    }
    return !(tab === "OFFICIAL" && scheduledIds.has(exam.id));
  });

  const isLockedCard = (exam: CandidateExam): boolean =>
    exam.status === "AVAILABLE" && !getScheduleView(exam, new Date()).canStart;

  const stats: StatItem[] = [
    { label: "Total", value: listStats?.total ?? 0 },
    {
      label: "Disponibles",
      value: listStats?.available ?? 0,
      tone: "brand",
    },
    { label: "En cours", value: listStats?.inProgress ?? 0 },
    { label: "Terminés", value: listStats?.completed ?? 0, tone: "success" },
    { label: "Réussis", value: listStats?.passed ?? 0 },
    ...(tab === "OFFICIAL"
      ? [{ label: "Programmés", value: scheduled.length, tone: "brand" as const }]
      : []),
  ];

  if (isLoading) {
    return (
      <div className="min-h-dvh bg-app-bg px-4 py-8 text-app-ink sm:px-6">
        <div className="mx-auto max-w-6xl space-y-6">
          <CandidateLoading label="Chargement de vos épreuves…" />
          <div className="h-11 animate-pulse rounded-lg border border-app-line bg-app-surface" />
          <div className="h-20 animate-pulse rounded-lg border border-app-line bg-app-surface" />
          <div className="h-64 animate-pulse rounded-lg border border-app-line bg-app-surface" />
        </div>
      </div>
    );
  }

  if (isError) {
    return (
      <div className="min-h-dvh bg-app-bg px-4 py-8 text-app-ink sm:px-6">
        <div className="mx-auto max-w-3xl">
          <CandidateErrorState
            onRetry={() => { void refetch(); }}
            isRetrying={isFetching}
            title="Impossible de charger vos épreuves"
            description="Vérifiez votre connexion puis réessayez. Vos épreuves n'ont pas été perdues."
          />
        </div>
      </div>
    );
  }

  const prefetch = (exam: CandidateExam) => {
    const isPast = exam.status === "COMPLETED" || exam.status === "SUBMITTED";
    if (isPast && exam.submissionId) {
      queryClient.prefetchQuery({
        queryKey: ["user-result", exam.submissionId],
        queryFn: async () =>
          (await fetch(`/api/user/results/${exam.submissionId}`)).json(),
        staleTime: 5 * 60 * 1000,
      });
      return;
    }
    queryClient.prefetchQuery({
      queryKey: ["exam", exam.id],
      queryFn: async () => (await fetch(`/api/exams/${exam.id}`)).json(),
      staleTime: 5 * 60 * 1000,
    });
  };

  return (
    <div className="min-h-dvh bg-app-bg px-4 py-6 text-app-ink sm:px-6 lg:px-8 lg:py-8">
      <div className="mx-auto max-w-6xl space-y-6">
        <header className="space-y-1.5">
          <h1 className="text-2xl font-semibold tracking-tight text-app-ink lg:text-3xl">
            Mes examens
          </h1>
          <p className="text-sm text-app-muted sm:text-base">
            Vos épreuves officielles et blanches, à venir ou passées. Dates,
            horaires et actions disponibles en un coup d&apos;œil.
          </p>
        </header>

        <ExamTabs
          tab={tab}
          onChange={(next) => {
            setTab(next);
            setStatusFilter("all");
          }}
        />

        <StatsStrip items={stats} />

        {/* Prochaine épreuve : un seul compte à rebours utile, sur la session
            la plus proche. Les autres sessions restent listées sans bruit. */}
        {tab === "OFFICIAL" && scheduledLoading && (
          <div className="h-40 animate-pulse rounded-lg border border-app-line bg-app-surface" aria-hidden="true" />
        )}
        {tab === "OFFICIAL" && !scheduledLoading && scheduled.length > 0 && (
          <section aria-labelledby="scheduled-title" className="space-y-3">
            <div className="flex flex-wrap items-baseline justify-between gap-2">
              <h2 id="scheduled-title" className="text-lg font-semibold text-app-ink sm:text-xl">
                Épreuves programmées
              </h2>
              <p className="text-xs text-app-muted">
                Horaires en {APP_TIMEZONE_LABEL}, heure de référence de la plateforme.
              </p>
            </div>
            <ul className="divide-y divide-app-line rounded-lg border border-app-line bg-app-surface px-4">
              {scheduled.map((exam, index) => (
                <li key={exam.id} className="flex min-w-0 flex-col gap-3 py-4 lg:flex-row lg:items-center lg:justify-between">
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      {index === 0 && (
                        <span className="text-xs font-semibold text-brand">Prochaine épreuve</span>
                      )}
                      <span className="font-semibold text-app-ink">
                        {exam.name || exam.title || "Examen programmé"}
                      </span>
                    </div>
                    <p className="mt-1 flex items-center gap-2 text-sm text-app-muted">
                      <Calendar className="h-4 w-4 shrink-0" aria-hidden="true" />
                      {formatAppLongDate(exam.scheduledAt)}
                      {exam.duration ? ` · ${Math.round(exam.duration / 60)} minutes` : ""}
                    </p>
                  </div>
                  {index === 0 && (
                    <div className="min-w-0 max-w-full shrink-0 lg:ml-6">
                      <CountdownTimer
                        scheduledAt={exam.scheduledAt}
                        opensOn={exam.opensOn ?? null}
                        isAvailable={exam.isAvailable ?? null}
                        examId={exam.id}
                        examName={exam.name || exam.title || "Examen programmé"}
                        examDescription={exam.description ?? null}
                        duration={exam.duration ?? null}
                      />
                    </div>
                  )}
                </li>
              ))}
            </ul>
          </section>
        )}

        <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
          <label htmlFor="exam-status" className="text-sm font-semibold text-app-ink">
            Filtrer par statut
          </label>
          <select
            id="exam-status"
            value={statusFilter}
            onChange={(event) => setStatusFilter(event.target.value)}
            className="h-11 min-w-52 rounded-lg border border-app-line bg-app-surface px-3 text-sm text-app-ink"
          >
            {STATUS_OPTIONS.map((option) => (
              <option key={option.value} value={option.value}>
                {option.label}
              </option>
            ))}
          </select>
        </div>

        <section aria-labelledby="exams-title" className="space-y-3">
          <h2 id="exams-title" className="text-lg font-semibold text-app-ink sm:text-xl">
            Liste des épreuves
          </h2>
          {filteredExams.length === 0 ? (
            <div className="rounded-lg border border-app-line bg-app-surface">
              <ExamEmptyState
                filtered={statusFilter !== "all"}
                onReset={() => setStatusFilter("all")}
              />
            </div>
          ) : (
            <ul className="divide-y divide-app-line rounded-lg border border-app-line bg-app-surface px-4">
              {filteredExams.map((exam) => {
                const schedule = getScheduleView(exam, new Date());
                const locked = isLockedCard(exam);
                const scorePercent = visibleScorePercent(exam);
                const isPast =
                  exam.status === "COMPLETED" || exam.status === "SUBMITTED";
                return (
                  <ExamRow
                    key={exam.id}
                    exam={exam}
                    locked={locked}
                    schedule={schedule}
                    concerned={Boolean(
                      profile?.formationId && exam.formationId === profile.formationId,
                    )}
                    score={scorePercent === null ? null : Math.round(scorePercent)}
                    opensNote={
                      locked && schedule.opensAt && schedule.countdownTarget ? (
                        <div className="mt-3 space-y-2">
                          <p id={`opens-${exam.id}`} className="text-sm text-app-muted">
                            Ouverture le {formatAppLongDate(schedule.opensAt)} (
                            {APP_TIMEZONE_LABEL}).
                          </p>
                          <SecondCountdown
                            target={new Date(schedule.countdownTarget).toISOString()}
                            label={
                              schedule.phase === "ANNOUNCED"
                                ? "Début dans"
                                : "Ouverture dans"
                            }
                          />
                        </div>
                      ) : undefined
                    }
                    actionHref={
                      isPast
                        ? `/results/${exam.submissionId}`
                        : `/exams/${exam.id}`
                    }
                    actionLabel={
                      exam.status === "COMPLETED" || exam.status === "SUBMITTED"
                        ? "Voir mes notes"
                        : exam.status === "IN_PROGRESS"
                          ? "Reprendre"
                          : "Commencer"
                    }
                    onPrefetch={() => prefetch(exam)}
                  />
                );
              })}
            </ul>
          )}
          {hasNextPage && filteredExams.length > 0 && (
            <div className="mt-3 flex justify-center">
              <Button
                type="button"
                variant="outline"
                onClick={() => void fetchNextPage()}
                disabled={isFetchingNextPage}
                className="min-h-11 w-full sm:w-auto"
              >
                {isFetchingNextPage
                  ? "Chargement…"
                  : `Afficher plus d'épreuves (${loadedSessions} sessions chargées)`}
              </Button>
            </div>
          )}
        </section>

        <footer className="border-t border-app-line pt-4 text-xs text-app-muted">
          <Link href="/dashboard" className="font-semibold text-app-ink hover:text-brand">
            Retour au tableau de bord
          </Link>
        </footer>
      </div>
    </div>
  );
}
