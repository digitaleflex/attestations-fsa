"use client";

import { useInfiniteQuery } from "@tanstack/react-query";
import { useRouter } from "next/navigation";
import Link from "next/link";
import { Trophy, Clock, ArrowRight } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  CandidateEmptyState,
  CandidateErrorState,
  CandidateLoading,
  ScoreProgressBar,
} from "@/components/CandidateStates";
import { cn } from "@/lib/utils";
import { StatsStrip } from "@/components/candidate/exams/ExamParts";
import { examSessionStatusLabel, type StatusTone } from "@/lib/candidate/status-labels";

interface ExamResult {
  id: string;
  examId: string;
  examName: string;
  examDescription?: string | null;
  status: string;
  passingScore: number;
  scorePart1: number | null;
  scorePart2: number | null;
  scorePart3: number | null;
  partScores?: Array<{
    order: number;
    title: string;
    type: string;
    points: number;
    score: number | null;
  }>;
  internshipScore?: number | null;
  finalScore?: number | null;
  totalScore: number | null;
  maxScore: number;
  scorePercent: number | null;
  maxPart1: number;
  maxPart2: number;
  maxPart3: number;
  passed: boolean;
  completedAt: string | null;
  showResults: boolean;
  /** Publication globale ou propre à cette copie. */
  gradesVisible?: boolean;
}

interface ResultsResponse {
  results: ExamResult[];
  stats: {
    totalExams: number;
    passedExams: number;
    failedExams: number;
    averageScore: number;
    bestScore: number;
  };
  nextCursor: string | null;
}

const STATUS_TONE: Record<StatusTone, string> = {
  positive: "bg-app-success/10 text-app-success",
  negative: "bg-app-error/10 text-app-error",
  warning: "bg-app-warning/10 text-app-warning",
  info: "bg-brand/5 text-brand",
  neutral: "bg-app-bg text-app-muted",
};

const TEXT_TONE: Record<StatusTone, string> = {
  positive: "text-app-success",
  negative: "text-app-error",
  warning: "text-app-warning",
  info: "text-brand",
  neutral: "text-app-muted",
};

function formatDate(value: string | null): string {
  if (!value) return "—";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "—";
  return date.toLocaleDateString("fr-FR", {
    timeZone: "Africa/Porto-Novo",
    day: "2-digit",
    month: "long",
    year: "numeric",
  });
}

export default function UserResultsPage() {
  const router = useRouter();

  const {
    data,
    isLoading,
    isError,
    isFetching,
    refetch,
    fetchNextPage,
    hasNextPage,
    isFetchingNextPage,
  } = useInfiniteQuery<ResultsResponse>({
    queryKey: ["user-results"],
    queryFn: async ({ pageParam }) => {
      const params = pageParam ? `?cursor=${encodeURIComponent(pageParam as string)}` : "";
      const res = await fetch(`/api/user/results${params}`);
      if (res.status === 401) {
        router.push("/auth");
        throw new Error("Non autorisé");
      }
      if (!res.ok) {
        throw new Error("Erreur lors du chargement des résultats");
      }
      return res.json();
    },
    initialPageParam: undefined as unknown as string,
    getNextPageParam: (lastPage) => lastPage.nextCursor ?? undefined,
  });

  const results = (data?.pages ?? []).flatMap((page) => page.results ?? []);
  const stats = data?.pages[0]?.stats;

  const stripItems = [
    { label: "Épreuves passées", value: stats?.totalExams ?? 0, tone: "brand" as const },
    { label: "Réussis", value: stats?.passedExams ?? 0, tone: "success" as const },
    { label: "Échoués", value: stats?.failedExams ?? 0, tone: "error" as const },
    {
      label: "Moyenne générale",
      // Aucune note publiée : jamais de « 0 % » inventé.
      value: stats?.averageScore ?? "—",
      suffix: stats?.averageScore == null ? undefined : "%",
    },
  ];

  return (
    <div className="min-h-dvh bg-app-bg px-4 py-6 text-app-ink sm:px-6 lg:px-8 lg:py-8">
      <div className="mx-auto w-full max-w-6xl space-y-6">
      {/* En-tête */}
      <div className="flex flex-col sm:flex-row sm:items-end sm:justify-between gap-3">
        <div>
          <h1 className="text-2xl lg:text-3xl font-semibold text-app-ink tracking-tight">
            Mes résultats
          </h1>
          <p className="text-app-muted text-sm font-medium mt-1">
            Consultez vos notes et votre progression aux épreuves officielles.
          </p>
        </div>
        <Link href="/exams">
          <Button className="bg-brand hover:bg-brand-dark rounded-xl h-11 px-6 font-bold gap-2">
            Passer une épreuve
            <ArrowRight className="w-4 h-4" />
          </Button>
        </Link>
      </div>

      {isLoading ? (
        <CandidateLoading
          label="Chargement de vos résultats…"
          className="py-16 justify-center"
        />
      ) : isError ? (
        <CandidateErrorState
          onRetry={() => {
            void refetch();
          }}
          isRetrying={isFetching}
          title="Impossible de charger vos résultats"
          description="Vérifiez votre connexion internet puis relancez le chargement. Vos résultats n'ont pas été perdus."
        />
      ) : (
        <>
          {/* Statistiques */}
          <StatsStrip
            items={stripItems}
            columns="grid grid-cols-2 gap-y-4 sm:grid-cols-2 lg:grid-cols-4"
          />

          {/* Liste */}
          {results.length === 0 ? (
            <CandidateEmptyState
              icon={<Trophy className="h-8 w-8 text-app-muted" aria-hidden="true" />}
              title="Aucun résultat pour le moment"
              description="Vous n'avez pas encore passé d'épreuve. Vos notes apparaîtront ici après la correction et la publication par l'équipe FSA."
              primaryAction={{
                label: "Voir les épreuves disponibles",
                onClick: () => router.push("/exams"),
              }}
            />
          ) : (
            <section aria-labelledby="results-list-title">
              <h2 id="results-list-title" className="text-lg font-semibold text-app-ink sm:text-xl">
                Résultats détaillés
              </h2>
              <ul className="mt-3 divide-y divide-app-line rounded-xl border border-app-line bg-app-surface px-4 sm:px-5">
              {results.map((result) => {
                const session = examSessionStatusLabel(result.status);
                const isGraded =
                  result.status === "GRADED" || result.status === "COMPLETED";
                const gradesVisible =
                  result.gradesVisible ?? (isGraded && result.showResults !== false);
                const rawPercent =
                  result.scorePercent ?? result.finalScore ?? null;
                const pct =
                  rawPercent === null
                    ? 0
                    : Math.max(0, Math.min(100, Math.round(rawPercent)));
                const passed = gradesVisible && result.passed;
                const parts: Array<{
                  label: string;
                  score: number | null;
                  max: number;
                }> = gradesVisible
                  ? result.partScores && result.partScores.length > 0
                    ? result.partScores.map((part) => ({
                        label: `Partie ${part.order} — ${part.title}`,
                        score: part.score,
                        max: part.points,
                      }))
                    : [
                      {
                        label: "Partie 1",
                        score: result.scorePart1,
                        max: result.maxPart1,
                      },
                      ...(result.scorePart2 !== null &&
                      result.scorePart2 !== undefined
                        ? [
                            {
                              label: "Partie 2",
                              score: result.scorePart2,
                              max: result.maxPart2,
                            },
                          ]
                        : []),
                      ...(result.scorePart3 !== null &&
                      result.scorePart3 !== undefined
                        ? [
                            {
                              label: "Partie 3",
                              score: result.scorePart3,
                              max: result.maxPart3,
                            },
                          ]
                        : []),
                    ]
                  : [];

                return (
                  <li
                    key={result.id}
                    data-testid="result-card"
                    className="py-5"
                  >
                      <div className="flex flex-col gap-4 lg:flex-row lg:items-start lg:justify-between">
                        <div className="min-w-0">
                          <div className="flex items-center gap-2 flex-wrap">
                            <h3 className="text-base font-semibold text-app-ink">
                              {result.examName}
                            </h3>
                            <Badge
                              className={cn(
                                "rounded-full border-none text-xs font-bold",
                                STATUS_TONE[session.tone],
                              )}
                            >
                              {session.label}
                            </Badge>
                            {gradesVisible && (
                              <span className={cn("text-xs font-bold", passed ? TEXT_TONE.positive : TEXT_TONE.negative)}>
                                {passed ? "Réussi" : "Échoué"}
                              </span>
                            )}
                          </div>
                          <p className="text-xs font-semibold text-app-muted mt-1 flex items-center gap-1.5">
                            <Clock className="w-3 h-3" aria-hidden="true" />
                            {formatDate(result.completedAt)}
                          </p>
                        </div>
                        <div className="shrink-0 lg:ml-6 lg:w-44 lg:text-right">
                          {gradesVisible ? (
                            <>
                              <p
                                className={cn(
                                  "text-3xl font-bold tracking-tight",
                                  passed
                                    ? "text-app-success"
                                    : "text-app-error",
                                )}
                              >
                                {pct}%
                              </p>
                              <p className="text-xs font-bold text-app-muted">
                                Seuil {result.passingScore}%
                              </p>
                            </>
                          ) : isGraded ? (
                            <p className="text-sm font-bold text-app-muted">
                              Notes masquées
                            </p>
                          ) : (
                            <p className={cn("text-sm font-bold", TEXT_TONE[session.tone])}>
                              {session.label}
                            </p>
                          )}
                        </div>
                      </div>

                      {/* Aucune barre à 0 % : ce serait annoncer une note
                          réelle alors que la délibération n'est pas publiée. */}
                      {gradesVisible && (
                        <ScoreProgressBar
                          value={pct}
                          label={`Résultat de ${result.examName}`}
                          className="mt-5"
                          indicatorClassName={passed ? "bg-app-success" : "bg-app-error"}
                        />
                      )}

                      {/* Détail par partie */}
                      {gradesVisible && parts.length > 0 && (
                        <div className="mt-5 grid grid-cols-2 sm:grid-cols-3 gap-3">
                          {parts.map((part) => (
                            <div
                              key={part.label}
                              className="bg-app-bg rounded-lg p-3 border border-app-line"
                            >
                              <p className="text-xs font-bold text-app-muted mb-1">
                                {part.label}
                              </p>
                              <p className="text-sm font-bold tabular-nums text-app-ink">
                                {part.score} / {part.max}
                              </p>
                            </div>
                          ))}
                        </div>
                      )}
                  </li>
                );
              })}
              </ul>
              {hasNextPage && (
                <div className="mt-4 flex justify-center">
                  <Button
                    type="button"
                    variant="outline"
                    onClick={() => void fetchNextPage()}
                    disabled={isFetchingNextPage}
                    className="min-h-11 w-full sm:w-auto"
                  >
                    {isFetchingNextPage
                      ? "Chargement…"
                      : `Afficher plus (${results.length} sur ${stats?.totalExams ?? results.length})`}
                  </Button>
                </div>
              )}
            </section>
          )}
        </>
      )}
      </div>
    </div>
  );
}
