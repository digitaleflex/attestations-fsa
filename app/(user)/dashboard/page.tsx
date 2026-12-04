"use client";

import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { useEffect, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { toast } from "sonner";
import { ArrowRight, Check, CheckCircle2, ChevronRight, Circle, Clock, Copy } from "lucide-react";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import { CandidateErrorState, CandidateLoading } from "@/components/CandidateStates";
import { JourneyStepper } from "@/components/candidate/JourneyStepper";
import { ConsentBanner } from "@/components/ConsentBanner";
import { formatAppDateTime } from "@/lib/exams/schedule-ui";
import { revealFsaCode } from "@/lib/candidate/fsa-code-client";
import {
  buildJourney,
  buildTodo,
  noteOn20,
  pastExams,
  pickNextExam,
  pickNextScheduled,
  type ExamEntry,
  type ResultTone,
  type ScheduledExam,
} from "@/lib/candidate/dashboard";
import {
  attestationStatusLabel,
  examSessionStatusLabel,
  identityStatusLabel,
  type StatusTone,
} from "@/lib/candidate/status-labels";

type Profile = {
  id?: string | null;
  name?: string | null;
  email?: string | null;
  /** Le code complet reste côté serveur : l'API n'envoie que le masque. */
  hasFsaCode?: boolean;
  fsaCodeMasked?: string | null;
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
  isLocked?: boolean;
  issuedAt?: string | null;
  formation?: { name?: string | null } | null;
};

type NotificationRow = { id: string; title: string; message: string; isRead: boolean; createdAt: string };

const TONE: Record<StatusTone | ResultTone, string> = {
  positive: "bg-emerald-50 text-emerald-800",
  negative: "bg-rose-50 text-rose-800",
  info: "bg-blue-50 text-blue-800",
  warning: "bg-amber-50 text-amber-800",
  neutral: "bg-slate-100 text-slate-700",
  success: "bg-emerald-50 text-emerald-800",
  danger: "bg-rose-50 text-rose-800",
};

const TYPE_LABEL: Record<string, string> = {
  FORMATION: "Formation",
  CERTIFICATION: "Certification",
  STAGE: "Stage",
};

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
      <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1 border-b border-slate-100 px-4 py-3 sm:px-5">
        <h2 id={id} className="flex min-w-0 items-center gap-2.5 text-base font-semibold text-brand-ink">
          <span aria-hidden="true" className="inline-block h-3.5 w-1.5 shrink-0 rounded-sm bg-brand" />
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

function Pill({ tone, children }: { tone: StatusTone | ResultTone; children: React.ReactNode }) {
  return <span className={cn("inline-flex rounded-md px-2 py-0.5 text-xs font-semibold", TONE[tone])}>{children}</span>;
}

export default function UserDashboardPage() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const [revealedCode, setRevealedCode] = useState<string | null>(null);
  const [revealingCode, setRevealingCode] = useState(false);
  const [codeCopied, setCodeCopied] = useState(false);

  /** Le code complet n'arrive dans le navigateur qu'après une révélation explicite. */
  const fetchFsaCode = async (): Promise<string> => {
    if (revealedCode) return revealedCode;
    setRevealingCode(true);
    try {
      const code = await revealFsaCode();
      setRevealedCode(code);
      return code;
    } finally {
      setRevealingCode(false);
    }
  };

  const handleToggleReveal = async () => {
    if (revealedCode) {
      setRevealedCode(null);
      return;
    }
    try {
      await fetchFsaCode();
    } catch {
      toast.error("Impossible d'afficher le code FSA. Réessayez.");
    }
  };

  const handleCopyCode = async () => {
    if (!profile.hasFsaCode) return;
    try {
      const code = await fetchFsaCode();
      await navigator.clipboard.writeText(code);
      setCodeCopied(true);
      toast.success("Code FSA copié");
      window.setTimeout(() => setCodeCopied(false), 2000);
    } catch {
      toast.error("Impossible de copier le code. Réessayez.");
    }
  };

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

  // Si le profil change (nouveau code), on ne garde pas l'ancien en mémoire.
  useEffect(() => {
    setRevealedCode(null);
  }, [dashboardData?.profile?.fsaCodeMasked]);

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

  // « À faire » ne montre que le travail restant : les étapes terminées sont
  // récapitulées en bas, sinon la liste donne l'illusion qu'il reste à agir.
  const pending = todo.filter((item) => !item.done);
  const doneCount = todo.length - pending.length;
  // Statut d'identité canonique : la même vérification porte le même libellé
  // que sur les autres écrans, sans perdre le détail porté par `item.detail`.
  const identityState =
    profile.identityStatus === "VERIFIED"
      ? identityStatusLabel("VERIFIED")
      : profile.identityStatus === "REJECTED"
        ? identityStatusLabel("REJECTED")
        : identityStatusLabel("PENDING");
  // Le stepper ne déduit jamais un état d'un simple compteur : `past` contient
  // aussi les copies en correction et `attestations` les documents en attente,
  // refusés ou verrouillés. `buildJourney` applique les transitions métier
  // explicites (voir lib/candidate/dashboard.ts) aux statuts réels reçus.
  const journey = buildJourney({
    hasAccount: Boolean(profile.id),
    fsaCode: Boolean(profile.hasFsaCode),
    exams,
    past,
    attestations,
    identityVerified: profile.identityStatus === "VERIFIED",
    nextExamAction: next?.action ?? null,
    hasScheduled: Boolean(scheduled),
  });

  return (
    <div className="mx-auto w-full max-w-6xl space-y-5">
      <ConsentBanner />

      {/* 1. Bienvenue et identité du candidat */}
      <header className="space-y-2">
        <h1 className="text-2xl font-bold text-brand-ink">Tableau de bord</h1>
        <div className="flex flex-wrap items-center gap-2 text-sm text-slate-600">
          <span className="font-semibold text-slate-800">{profile.name || "Candidat"}</span>
          {profile.hasFsaCode && (
            <>
              <span className="text-slate-600" aria-hidden="true">·</span>
              <span>Votre code FSA</span>
              <span className="inline-flex items-center gap-1">
                <button
                  type="button"
                  onClick={() => void handleToggleReveal()}
                  disabled={revealingCode}
                  className="inline-flex min-h-11 items-center rounded-lg border border-slate-200 bg-white px-3 font-mono text-sm font-semibold text-slate-800 hover:border-brand/30 hover:bg-slate-50 disabled:opacity-60"
                  aria-label={revealedCode ? "Masquer le code FSA" : "Révéler le code FSA"}
                  aria-busy={revealingCode}
                >
                  {revealedCode ?? profile.fsaCodeMasked ?? "•••••"}
                </button>
                <button
                  type="button"
                  onClick={() => void handleCopyCode()}
                  disabled={revealingCode}
                  className="inline-flex h-11 w-11 items-center justify-center rounded-lg border border-slate-200 bg-white text-slate-700 hover:border-brand/30 hover:bg-slate-50 disabled:opacity-60"
                  aria-label={codeCopied ? "Code FSA copié" : "Copier mon code FSA"}
                  title={codeCopied ? "Copié" : "Copier le code FSA"}
                >
                  {codeCopied ? (
                    <Check className="h-4 w-4 text-emerald-700" aria-hidden="true" />
                  ) : (
                    <Copy className="h-4 w-4" aria-hidden="true" />
                  )}
                </button>
              </span>
            </>
          )}
        </div>
      </header>

      {/* 2. Progression du parcours FSA — l'étape 2 peut révéler/masquer le
          code FSA via le même endpoint audité que l'en-tête. */}
      <JourneyStepper
        steps={journey}
        codeControl={{
          masked: profile.fsaCodeMasked ?? null,
          revealed: revealedCode,
          loading: revealingCode,
          copied: codeCopied,
          onToggle: handleToggleReveal,
          onCopy: handleCopyCode,
        }}
      />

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

      {/* 3. Prochaine épreuve / examen */}
      <Section id="next-exam" title="Votre prochain examen" action={{ href: "/exams", label: "Tous les examens" }}>
        {next ? (
          <div className="space-y-4">
            <div>
              <p className="text-sm font-semibold text-slate-600">
                {next.action === "resume" ? "Examen commencé" : "Examen ouvert"}
                {" · "}
                {next.exam.type === "MOCK" ? "Examen blanc" : "Examen officiel"}
              </p>
              <p className="mt-1 text-lg font-bold text-brand-ink">{next.exam.examName || "Examen"}</p>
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
                {next.action === "resume" ? "Reprendre l'examen" : "Commencer l'examen"}
                <ArrowRight className="h-4 w-4" aria-hidden="true" />
              </Link>
            </Button>
          </div>
        ) : scheduled ? (
          <div className="space-y-3">
            <div className="space-y-1">
              <p className="text-sm font-semibold text-slate-600">Prochaine session annoncée</p>
              <p className="text-lg font-bold text-brand-ink">{scheduled.title || scheduled.name || "Examen"}</p>
              <p className="flex items-center gap-2 text-sm text-slate-700">
                <Clock className="h-4 w-4" aria-hidden="true" />
                {formatAppDateTime(scheduled.scheduledAt)} (heure du Bénin)
              </p>
            </div>
            <Button asChild variant="outline" className="h-11 w-full sm:w-auto">
              <Link href="/exams">
                Voir le calendrier des examens
                <ArrowRight className="h-4 w-4" aria-hidden="true" />
              </Link>
            </Button>
          </div>
        ) : (
          <div className="space-y-3">
            <p className="text-sm text-slate-700">
              Aucun examen n&apos;est ouvert pour le moment. Les dates des prochaines sessions sont publiées sur la page des examens.
            </p>
            <Button asChild variant="outline" className="h-11 w-full sm:w-auto">
              <Link href="/exams">Voir les examens <ArrowRight className="h-4 w-4" aria-hidden="true" /></Link>
            </Button>
          </div>
        )}
      </Section>

      {/* Colonne principale ~67 % / colonne secondaire ~33 % sur grand écran. */}
      <div className="grid items-start gap-5 xl:grid-cols-[minmax(0,2fr)_minmax(0,1fr)]">
        {/* 4. Actions requises */}
        <Section id="todo" title="À faire">
        {pending.length === 0 ? (
          <p className="flex items-center gap-2 text-sm text-slate-700">
            <CheckCircle2 className="h-5 w-5 shrink-0 text-emerald-700" aria-hidden="true" />
            Tout est à jour. Aucune démarche en attente de votre part.
          </p>
        ) : (
          <ul className="divide-y divide-slate-100">
            {pending.map((item) => (
              <li key={item.key}>
                <Link href={item.href} className="flex min-h-14 items-start gap-3 py-3 hover:bg-slate-50">
                  <Circle className="mt-0.5 h-5 w-5 shrink-0 text-slate-500" aria-hidden="true" />
                  <span className="min-w-0 flex-1">
                    <span className="flex flex-wrap items-center gap-x-2 gap-y-1">
                      <span className="block text-sm font-semibold text-brand-ink">{item.label}</span>
                      <Pill tone={item.key === "identity-doc" ? identityState.tone : item.tone}>
                        {item.key === "identity-doc" ? identityState.label : item.status}
                      </Pill>
                    </span>
                    <span className="mt-1 block text-sm text-slate-700">{item.why}</span>
                    <span className="mt-0.5 block text-sm text-slate-600">{item.detail}</span>
                    <span className="mt-1 block text-sm text-slate-600">Impact : {item.impact}</span>
                  </span>
                  <ChevronRight className="mt-0.5 h-5 w-5 shrink-0 text-slate-500" aria-hidden="true" />
                </Link>
              </li>
            ))}
          </ul>
        )}
        {doneCount > 0 && (
          <p className="mt-3 flex items-center gap-2 border-t border-slate-100 pt-3 text-xs text-slate-600">
            <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-700" aria-hidden="true" />
            {doneCount} étape{doneCount > 1 ? "s" : ""} déjà terminée{doneCount > 1 ? "s" : ""}.
          </p>
        )}
      </Section>

        <div className="space-y-5">
          {/* 5. Résultats récents */}
          <Section id="results" title="Résultats récents" action={{ href: "/results", label: "Tous les résultats" }}>
        {overview?.totalExams > 0 && (
          <p className="mb-3 text-sm text-slate-700">
            {overview.examsPassed} examen{overview.examsPassed > 1 ? "s" : ""} officiel{overview.examsPassed > 1 ? "s" : ""} réussi
            {overview.examsPassed > 1 ? "s" : ""} sur {overview.totalExams}.
          </p>
        )}
        {past.length === 0 ? (
          <div className="space-y-3">
            <p className="text-sm text-slate-700">Aucun examen passé pour l&apos;instant.</p>
            <Link href="/exams" className="inline-flex min-h-11 items-center gap-1.5 text-sm font-semibold text-brand-dark hover:underline">
              Voir les examens disponibles <ArrowRight className="h-4 w-4" aria-hidden="true" />
            </Link>
          </div>
        ) : (
          <ul className="divide-y divide-slate-100">
            {past.map((exam) => {
              const session = examSessionStatusLabel(exam.status);
              const note =
                exam.status === "COMPLETED" && !exam.resultsHidden
                  ? noteOn20(exam.finalScore)
                  : null;
              // Le statut de la session et le résultat sont deux informations
              // distinctes : la note est textuelle, le libellé de statut vient
              // de la table partagée.
              const outcome =
                exam.status === "COMPLETED" && !exam.resultsHidden && exam.passed != null
                  ? exam.passed
                    ? "Réussi"
                    : "Non admis"
                  : null;
              const content = (
                <>
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-sm font-semibold text-brand-ink">{exam.examName || "Examen"}</span>
                    <span className="block text-sm text-slate-600">{dateFr(exam.completedAt)}</span>
                  </span>
                  <span className="flex shrink-0 flex-col items-end gap-1">
                    {note !== null && (
                      <span className="text-base font-bold tabular-nums text-brand-ink">
                        {note.toLocaleString("fr-FR")}/20
                      </span>
                    )}
                    <Pill tone={session.tone}>{session.label}</Pill>
                    {outcome && (
                      <span className={cn("text-xs font-semibold", exam.passed ? "text-emerald-800" : "text-rose-800")}>
                        {outcome}
                      </span>
                    )}
                    {exam.resultsHidden && (
                      <span className="text-xs text-slate-600">Notes masquées</span>
                    )}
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

      {/* 6. Attestations et documents */}
      <Section id="documents" title="Attestations et documents" action={{ href: "/attestations", label: "Toutes les attestations" }}>
        {attestations.length === 0 ? (
          <div className="space-y-3">
            <p className="text-sm text-slate-700">
              Aucune attestation pour l&apos;instant. Elle est délivrée après la réussite d&apos;un examen officiel et la vérification de votre identité.
            </p>
            <Link href="/profile" className="inline-flex min-h-11 items-center gap-1.5 text-sm font-semibold text-brand-dark hover:underline">
              Vérifier mon identité <ArrowRight className="h-4 w-4" aria-hidden="true" />
            </Link>
          </div>
        ) : (
          <ul className="divide-y divide-slate-100">
            {attestations.slice(0, 5).map((att) => {
              // `isLocked` prime sur le statut stocké : un document verrouillé
              // est en délibération et n'a aucun lien d'ouverture.
              const state = attestationStatusLabel(att.status, { locked: att.isLocked });
              const canOpen =
                !att.isLocked && (att.status === "VALIDATED" || att.status === "CLAIMED");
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
                  {canOpen ? (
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

          {/* 7. Notifications importantes */}
          <Section id="notifications" title="Notifications importantes" action={{ href: "/notifications", label: "Toutes les notifications" }}>
            {unread.length > 0 ? (
              <ul className="divide-y divide-slate-100">
                {unread.slice(0, 3).map((n) => (
                  <li key={n.id} className="py-3">
                    <p className="text-sm font-semibold text-brand-ink">{n.title}</p>
                    <p className="text-sm text-slate-700">{n.message}</p>
                    <p className="mt-1 text-xs text-slate-600">{dateFr(n.createdAt)}</p>
                  </li>
                ))}
              </ul>
            ) : (
              <p className="text-sm text-slate-700">
                Aucune notification non lue. Les messages importants apparaîtront ici.
              </p>
            )}
          </Section>
        </div>
      </div>
    </div>
  );
}
