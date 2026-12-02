"use client";

import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { useEffect, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { toast } from "sonner";
import { ArrowRight, CheckCircle2, ChevronRight, Circle, Clock } from "lucide-react";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import { CandidateErrorState, CandidateLoading } from "@/components/CandidateStates";
import { JourneyStepper } from "@/components/candidate/JourneyStepper";
import { ConsentBanner } from "@/components/ConsentBanner";
import { formatAppDateTime } from "@/lib/exams/schedule-ui";
import {
  buildTodo,
  noteOn20,
  pastExams,
  pickNextExam,
  pickNextScheduled,
  resultState,
  type ExamEntry,
  type ResultTone,
  type ScheduledExam,
} from "@/lib/candidate/dashboard";

type Profile = {
  name?: string | null;
  email?: string | null;
  fsaCode?: string | null;
  birthDate?: string | null;
  birthPlace?: string | null;
  identityStatus?: string | null;
  identityRejectReason?: string | null;
  reclamations?: unknown[];
  formation?: { id?: string | null; name?: string | null } | null;
};

type AttestationRow = {
  id: string;
  type: string;
  status: string;
  issuedAt?: string | null;
  formation?: { name?: string | null } | null;
};

type NotificationRow = { id: string; title: string; message: string; isRead: boolean; createdAt: string };

const TONE: Record<ResultTone, string> = {
  success: "bg-emerald-50 text-emerald-800",
  danger: "bg-rose-50 text-rose-800",
  warning: "bg-amber-50 text-amber-800",
  neutral: "bg-slate-100 text-slate-700",
};

const TYPE_LABEL: Record<string, string> = {
  FORMATION: "Formation",
  CERTIFICATION: "Certification",
  STAGE: "Stage",
};

function attestationState(status: string): { label: string; tone: ResultTone; downloadable: boolean } {
  if (status === "VALIDATED" || status === "CLAIMED") return { label: "Disponible", tone: "success", downloadable: true };
  if (status === "PENDING") return { label: "En validation", tone: "warning", downloadable: false };
  if (status === "REVOKED") return { label: "Révoquée", tone: "danger", downloadable: false };
  if (status === "REJECTED") return { label: "Refusée", tone: "danger", downloadable: false };
  return { label: status, tone: "neutral", downloadable: false };
}

const dateFr = (value?: string | null) =>
  value ? new Date(value).toLocaleDateString("fr-FR", { day: "numeric", month: "long", year: "numeric" }) : "—";

function Section({
  id,
  title,
  action,
  children,
}: {
  id: string;
  title: string;
  action?: { href: string; label: string };
  children: React.ReactNode;
}) {
  return (
    <section aria-labelledby={id} className="rounded-xl border border-slate-200 bg-white shadow-none">
      <div className="flex flex-col gap-1 border-b border-slate-100 px-4 py-3 sm:flex-row sm:items-center sm:justify-between sm:gap-3 sm:px-5">
        <h2 id={id} className="flex items-center gap-2.5 text-base font-semibold text-brand-ink">
          <span aria-hidden="true" className="inline-block h-3.5 w-1.5 rounded-sm bg-brand" />
          {title}
        </h2>
        {action && (
          <Link
            href={action.href}
            className="inline-flex min-h-11 shrink-0 items-center gap-1 text-sm font-semibold text-brand-dark hover:underline"
          >
            {action.label}
            <ChevronRight className="h-4 w-4" aria-hidden="true" />
          </Link>
        )}
      </div>
      <div className="px-4 py-4 sm:px-5">{children}</div>
    </section>
  );
}

function Pill({ tone, children }: { tone: ResultTone; children: React.ReactNode }) {
  return <span className={cn("inline-flex rounded-md px-2 py-0.5 text-xs font-semibold", TONE[tone])}>{children}</span>;
}

export default function UserDashboardPage() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const [revealCode, setRevealCode] = useState(false);

  // Retour du lien de confirmation e-mail : popup de succès, une seule fois.
  useEffect(() => {
    if (searchParams?.get("email-confirmed") === "1") {
      toast.success("Votre e-mail est bien confirmé !");
      router.replace("/dashboard");
    }
  }, [searchParams, router]);

  const {
    data: dashboardData,
    isLoading,
    isError,
    isFetching,
    refetch,
  } = useQuery({
    queryKey: ["user-dashboard-data"],
    queryFn: async () => {
      const res = await fetch("/api/user/dashboard-data");
      if (!res.ok) {
        if (res.status === 401) router.push("/auth");
        throw new Error("Non autorisé");
      }
      return res.json();
    },
    staleTime: 5 * 60 * 1000,
    retry: 1,
  });

  // Sessions annoncées : affichées seulement s'il n'y a aucune épreuve ouverte.
  // Un échec ici n'empêche pas le reste du tableau de bord.
  const { data: scheduledData } = useQuery({
    queryKey: ["scheduled-exams", "OFFICIAL"],
    queryFn: async (): Promise<{ exams: ScheduledExam[] }> => {
      const res = await fetch("/api/exams/scheduled?type=OFFICIAL");
      if (!res.ok) return { exams: [] };
      return res.json();
    },
    staleTime: 60 * 1000,
  });

  if (isLoading)
    return (
      <div className="flex justify-center py-16">
        <CandidateLoading label="Chargement de votre tableau de bord…" />
      </div>
    );

  if (isError)
    return (
      <div className="mx-auto max-w-3xl space-y-6 py-6">
        <CandidateErrorState
          onRetry={() => {
            void refetch();
          }}
          isRetrying={isFetching}
          title="Impossible de charger votre tableau de bord"
          description="Vos épreuves, résultats et documents n'ont pas pu être récupérés. Vérifiez votre connexion puis réessayez."
        />
        <p className="text-center text-sm text-slate-600">
          Accès direct :{" "}
          <Link href="/exams" className="font-semibold text-brand-dark underline underline-offset-4">
            épreuves
          </Link>
          ,{" "}
          <Link href="/results" className="font-semibold text-brand-dark underline underline-offset-4">
            résultats
          </Link>{" "}
          et{" "}
          <Link href="/attestations" className="font-semibold text-brand-dark underline underline-offset-4">
            documents
          </Link>
          .
        </p>
      </div>
    );

  const profile: Profile = dashboardData?.profile ?? {};
  const exams: ExamEntry[] = dashboardData?.exams?.exams ?? [];
  const attestations: AttestationRow[] = dashboardData?.attestations?.attestations ?? [];
  const notifications: NotificationRow[] = dashboardData?.notifications?.notifications ?? [];
  const unread = notifications.filter((n) => !n.isRead);
  const overview = dashboardData?.statistics?.overview;

  const next = pickNextExam(exams);
  const scheduled = next ? null : pickNextScheduled(scheduledData?.exams ?? []);
  const past = pastExams(exams);
  const todo = buildTodo({
    birthDate: profile.birthDate,
    birthPlace: profile.birthPlace,
    correctionPending: (profile.reclamations?.length ?? 0) > 0,
    unreadAnnouncements: dashboardData?.notifications?.unreadCount ?? unread.length,
    identityStatus: (profile as { identityStatus?: string | null }).identityStatus ?? null,
    identityRejectReason: (profile as { identityRejectReason?: string | null }).identityRejectReason ?? null,
  });

  return (
    <div className="mx-auto w-full max-w-3xl space-y-5">
      <ConsentBanner />

      <JourneyStepper
        steps={[
          { id: "signup", label: "Inscription", done: true },
          { id: "code", label: "Code FSA", done: !!profile.fsaCode },
          { id: "exam", label: "Examen", done: exams.some((e) => e.status === "COMPLETED" || e.status === "GRADED") },
          { id: "result", label: "Résultat", done: past.length > 0 },
          { id: "attestation", label: "Attestation", done: attestations.length > 0 },
        ]}
      />

      <header className="space-y-1">
        <h1 className="text-2xl font-bold text-brand-ink">Tableau de bord</h1>
        <p className="text-sm text-slate-600">
          {profile.name || "Candidat"}
          {profile.fsaCode && (
            <>
              {" · "}Code FSA{" "}
              <button
                type="button"
                onClick={() => setRevealCode((v) => !v)}
                className="font-mono text-slate-800 underline decoration-dotted"
                aria-label={revealCode ? "Masquer le code FSA" : "Révéler le code FSA"}
              >
                {revealCode ? profile.fsaCode : "•••••" + profile.fsaCode.slice(-5)}
              </button>
            </>
          )}
        </p>
      </header>

      {profile.formation?.name && (
        <div className="rounded-xl border border-slate-200 bg-white p-4 shadow-none dark:border-slate-800 dark:bg-slate-900">
          <p className="text-xs font-bold text-slate-600 dark:text-slate-500">Formation visée</p>
          <p className="mt-1 text-sm font-semibold text-brand-ink dark:text-slate-100">{profile.formation.name}</p>
          <div className="mt-3 flex flex-wrap gap-2">
            <Link href="/exams" className="inline-flex items-center justify-center rounded-xl bg-brand px-3 py-2 text-xs font-bold text-white hover:opacity-90">Voir mes examens</Link>
            <Link href="/profile" className="inline-flex items-center justify-center rounded-xl border border-slate-200 px-3 py-2 text-xs font-bold text-brand-ink hover:bg-slate-50 dark:border-slate-700 dark:text-slate-100">Modifier ma formation</Link>
          </div>
        </div>
      )}

      {/* 1. Ce que le candidat doit passer maintenant */}
      <Section id="next-exam" title="Votre prochaine épreuve" action={{ href: "/exams", label: "Toutes les épreuves" }}>
        {next ? (
          <div className="space-y-4">
            <div>
              <p className="text-sm font-semibold text-slate-600">
                {next.action === "resume" ? "Épreuve commencée" : "Épreuve ouverte"}
                {" · "}
                {next.exam.type === "MOCK" ? "Entraînement" : "Épreuve officielle"}
              </p>
              <p className="mt-1 text-lg font-bold text-brand-ink">{next.exam.examName || "Épreuve"}</p>
              <p className="mt-1 text-sm text-slate-600">
                {[next.exam.duration, next.exam.questionCount ? `${next.exam.questionCount} questions` : null]
                  .filter(Boolean)
                  .join(" · ")}
              </p>
              {next.action === "resume" && (
                <p className="mt-2 text-sm text-slate-700">Votre progression est enregistrée : vous reprenez là où vous vous êtes arrêté.</p>
              )}
            </div>
            <Button asChild className="h-12 w-full bg-brand text-base font-semibold hover:bg-brand-dark sm:w-auto">
              <Link href={`/exams/${next.exam.id}`}>
                {next.action === "resume" ? "Reprendre l'épreuve" : "Commencer l'épreuve"}
                <ArrowRight className="h-4 w-4" aria-hidden="true" />
              </Link>
            </Button>
          </div>
        ) : scheduled ? (
          <div className="space-y-1">
            <p className="text-sm font-semibold text-slate-600">Prochaine session annoncée</p>
            <p className="text-lg font-bold text-brand-ink">{scheduled.title || scheduled.name || "Épreuve"}</p>
            <p className="flex items-center gap-2 text-sm text-slate-700">
              <Clock className="h-4 w-4" aria-hidden="true" />
              {formatAppDateTime(scheduled.scheduledAt)} (heure du Bénin)
            </p>
          </div>
        ) : (
          <p className="text-sm text-slate-700">
            Aucune épreuve n&apos;est ouverte pour le moment. Les dates des prochaines sessions sont publiées sur la page Épreuves.
          </p>
        )}
      </Section>

      {/* 2. Ce qui bloque la délivrance des documents */}
      <Section id="todo" title="À faire">
        <ul className="divide-y divide-slate-100">
          {todo.map((item) => (
            <li key={item.key}>
              <Link href={item.href} className="flex min-h-14 items-start gap-3 py-3 hover:bg-slate-50">
                {item.done ? (
                  <CheckCircle2 className="mt-0.5 h-5 w-5 shrink-0 text-emerald-700" aria-hidden="true" />
                ) : (
                  <Circle className="mt-0.5 h-5 w-5 shrink-0 text-slate-500" aria-hidden="true" />
                )}
                <span className="min-w-0 flex-1">
                  <span className={cn("block text-sm font-semibold", item.done ? "text-slate-600" : "text-brand-ink")}>
                    {item.label}
                    {item.done && <span className="sr-only"> (fait)</span>}
                  </span>
                  <span className="block text-sm text-slate-600">{item.detail}</span>
                </span>
                <ChevronRight className="mt-0.5 h-5 w-5 shrink-0 text-slate-500" aria-hidden="true" />
              </Link>
            </li>
          ))}
        </ul>
      </Section>

      {/* 3. Résultats */}
      <Section id="results" title="Vos résultats" action={{ href: "/results", label: "Tous les résultats" }}>
        {overview?.totalExams > 0 && (
          <p className="mb-3 text-sm text-slate-700">
            {overview.examsPassed} épreuve{overview.examsPassed > 1 ? "s" : ""} officielle{overview.examsPassed > 1 ? "s" : ""} réussie
            {overview.examsPassed > 1 ? "s" : ""} sur {overview.totalExams}.
          </p>
        )}
        {past.length === 0 ? (
          <p className="text-sm text-slate-700">Aucune épreuve passée pour l&apos;instant.</p>
        ) : (
          <ul className="divide-y divide-slate-100">
            {past.map((exam) => {
              const state = resultState(exam);
              const note = exam.status === "COMPLETED" ? noteOn20(exam.finalScore) : null;
              const content = (
                <>
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-sm font-semibold text-brand-ink">{exam.examName || "Épreuve"}</span>
                    <span className="block text-sm text-slate-600">{dateFr(exam.completedAt)}</span>
                  </span>
                  <span className="flex shrink-0 flex-col items-end gap-1">
                    {note !== null && (
                      <span className="text-base font-bold tabular-nums text-brand-ink">
                        {note.toLocaleString("fr-FR")}/20
                      </span>
                    )}
                    <Pill tone={state.tone}>{state.label}</Pill>
                  </span>
                </>
              );
              return (
                <li key={exam.submissionId ?? exam.id}>
                  {exam.submissionId && exam.status === "COMPLETED" ? (
                    <Link href={`/results/${exam.submissionId}`} className="flex min-h-14 items-center gap-3 py-3 hover:bg-slate-50">
                      {content}
                    </Link>
                  ) : (
                    <div className="flex min-h-14 items-center gap-3 py-3">{content}</div>
                  )}
                </li>
              );
            })}
          </ul>
        )}
      </Section>

      {/* 4. Documents officiels */}
      <Section id="documents" title="Vos documents" action={{ href: "/attestations", label: "Tous les documents" }}>
        {attestations.length === 0 ? (
          <p className="text-sm text-slate-700">
            Aucune attestation pour l&apos;instant. Elle est délivrée après la réussite d&apos;une épreuve officielle et la vérification de votre identité.
          </p>
        ) : (
          <ul className="divide-y divide-slate-100">
            {attestations.slice(0, 5).map((att) => {
              const state = attestationState(att.status);
              const content = (
                <>
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-sm font-semibold text-brand-ink">
                      {att.formation?.name || TYPE_LABEL[att.type] || "Attestation"}
                    </span>
                    <span className="block text-sm text-slate-600">
                      {TYPE_LABEL[att.type] || att.type} · {dateFr(att.issuedAt)}
                    </span>
                  </span>
                  <Pill tone={state.tone}>{state.label}</Pill>
                </>
              );
              return (
                <li key={att.id}>
                  {state.downloadable ? (
                    <Link href={`/attestations/${att.id}`} className="flex min-h-14 items-center gap-3 py-3 hover:bg-slate-50">
                      {content}
                    </Link>
                  ) : (
                    <div className="flex min-h-14 items-center gap-3 py-3">{content}</div>
                  )}
                </li>
              );
            })}
          </ul>
        )}
      </Section>

      {/* 5. Annonces non lues (seulement s'il y en a) */}
      {unread.length > 0 && (
        <Section id="announcements" title="Annonces" action={{ href: "/notifications", label: "Toutes les annonces" }}>
          <ul className="divide-y divide-slate-100">
            {unread.slice(0, 3).map((n) => (
              <li key={n.id} className="py-3">
                <p className="text-sm font-semibold text-brand-ink">{n.title}</p>
                <p className="text-sm text-slate-700">{n.message}</p>
                <p className="mt-1 text-xs text-slate-600">{dateFr(n.createdAt)}</p>
              </li>
            ))}
          </ul>
        </Section>
      )}
    </div>
  );
}
