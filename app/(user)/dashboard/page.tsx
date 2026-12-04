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
import { JourneySummary } from "@/components/candidate/JourneySummary";
import { ConsentBanner } from "@/components/ConsentBanner";
import { FsaCodeCard } from "@/components/candidate/FsaCodeCard";
import { formatAppDateTime } from "@/lib/exams/schedule-ui";
import { revealFsaCode } from "@/lib/candidate/fsa-code-client";
import {
  buildJourney,
  buildTodo,
  noteOn20,
  pastExams,
  pickNextExam,
  pickNextScheduled,
  selectNextAction,
  type ExamEntry,
  type ResultTone,
  type ScheduledExam,
  type TodoItem,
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
  /** Date de vérification sérialisée (chaîne) ou `null` si non vérifié. */
  emailVerified?: string | boolean | null;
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
  positive: "bg-app-success/10 text-app-success",
  negative: "bg-app-error/10 text-app-error",
  info: "bg-brand/5 text-brand",
  warning: "bg-app-warning/10 text-app-warning",
  neutral: "bg-app-bg text-app-muted",
  success: "bg-app-success/10 text-app-success",
  danger: "bg-app-error/10 text-app-error",
};

const TYPE_LABEL: Record<string, string> = {
  FORMATION: "Formation",
  CERTIFICATION: "Certification",
  STAGE: "Stage",
};

const dateFr = (value?: string | null) => {
  if (!value) return "—";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "—";
  return date.toLocaleDateString("fr-FR", {
    timeZone: "Africa/Porto-Novo",
    day: "numeric",
    month: "long",
    year: "numeric",
  });
};

function Section({
  id,
  title,
  action,
  children,
  className,
}: {
  id: string;
  title: string;
  action?: { href: string; label: string };
  children: React.ReactNode;
  className?: string;
}) {
  return (
    <section aria-labelledby={id} className={cn("min-w-0 rounded-xl border border-app-line bg-app-surface", className)}>
      <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1 border-b border-app-line px-4 py-3 sm:px-5">
        <h2 id={id} className="flex min-w-0 items-center gap-2.5 text-base font-semibold text-app-ink">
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

  // Sessions annoncées : chargées seulement s'il n'y a aucune épreuve ouverte.
  // Un échec ici n'empêche pas le reste du tableau de bord.
  // #489 : la requête ne part que si elle peut servir (pas d'épreuve ouverte),
  // ce qui évite une authentification, une relecture d'identité et un scan
  // d'examens programmés à chaque chargement du tableau de bord.
  const dashboardLoaded = !isLoading && !isError && Boolean(dashboardData);
  const openExam = dashboardLoaded
    ? pickNextExam(dashboardData.exams?.exams ?? [])
    : null;
  const { data: scheduledData } = useQuery({
    queryKey: ["scheduled-exams", "OFFICIAL"],
    queryFn: async (): Promise<{ exams: ScheduledExam[] }> => {
      const res = await fetch("/api/exams/scheduled?type=OFFICIAL");
      if (!res.ok) return { exams: [] };
      return res.json();
    },
    staleTime: 60 * 1000,
    enabled: dashboardLoaded && !openExam,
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
        <p className="text-center text-sm text-app-muted">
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
  const topTodo: TodoItem | null = pending[0] ?? null;
  // Priorité unique de l'écran (#493) : reprendre, commencer, session
  // annoncée, démarche la plus prioritaire, sinon état calme.
  const nextAction = selectNextAction({
    next,
    scheduled,
    topTodo: topTodo ? { href: topTodo.href, label: topTodo.label, status: topTodo.status } : null,
  });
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
    // Sérialisé en chaîne ISO par l'API : toute valeur non nulle = vérifié.
    emailVerified: profile.emailVerified ? true : false,
    exams,
    past,
    attestations,
    identityVerified: profile.identityStatus === "VERIFIED",
    nextExamAction: next?.action ?? null,
    hasScheduled: Boolean(scheduled),
  });

  return (
    <div className="min-h-dvh w-full min-w-0 bg-app-bg py-6 text-app-ink lg:py-8">
      <div className="mx-auto w-full max-w-6xl min-w-0 space-y-5">
      <ConsentBanner />

      {/* 1. En-tête compact */}
      <header className="space-y-1 xl:col-span-2">
        <h1 className="text-2xl font-bold text-app-ink">Tableau de bord</h1>
        <p className="text-sm text-app-muted">
          <span className="font-semibold text-app-ink">{profile.name || "Candidat"}</span>
        </p>
      </header>

      {/* Ordre mobile = ordre du DOM (#493). Sur desktop, placement explicite :
          colonne principale (action, démarches, activité), secondaire (code,
          parcours, formation). L'ordre de lecture reste logique. */}
      <div className="grid min-w-0 items-start gap-5 xl:grid-cols-[minmax(0,2fr)_minmax(0,1fr)]">
      {/* 2. Bloc de référence du code FSA : seule occurrence des actions
          Afficher / Copier sur le tableau de bord (#492). */}
      <div className="min-w-0 xl:col-start-2 xl:row-start-1">
      <FsaCodeCard
        hasFsaCode={Boolean(profile.hasFsaCode)}
        masked={profile.fsaCodeMasked ?? null}
        emailVerified={Boolean(profile.emailVerified)}
        revealed={revealedCode}
        revealing={revealingCode}
        copied={codeCopied}
        onToggle={() => void handleToggleReveal()}
        onCopy={() => void handleCopyCode()}
      />
      </div>

      {/* 3. Ma prochaine action : une seule, priorisée (#493). */}
      <Section id="next-action" title="Ma prochaine action" className="xl:col-start-1 xl:row-start-1">
        {nextAction.kind === "exam" ? (
          <div className="space-y-4">
            <div>
              <p className="text-sm font-semibold text-app-muted">
                {nextAction.action === "resume" ? "Épreuve en cours" : "Épreuve ouverte"}
                {" · "}
                {nextAction.exam.type === "MOCK" ? "Examen blanc" : "Examen officiel"}
              </p>
              <p className="mt-1 break-words text-lg font-bold text-app-ink">{nextAction.exam.examName || "Examen"}</p>
              <p className="mt-1 text-sm text-app-muted">
                {[nextAction.exam.duration, nextAction.exam.questionCount ? `${nextAction.exam.questionCount} questions` : null]
                  .filter(Boolean)
                  .join(" · ")}
              </p>
            </div>
            <Button asChild className="h-12 w-full bg-brand text-base font-semibold hover:bg-brand-dark sm:w-auto">
              <Link href={`/exams/${nextAction.exam.id}`}>
                {nextAction.action === "resume" ? "Reprendre l'épreuve" : "Commencer l'épreuve"}
                <ArrowRight className="h-4 w-4" aria-hidden="true" />
              </Link>
            </Button>
          </div>
        ) : nextAction.kind === "scheduled" ? (
          <div className="space-y-4">
            <div>
              <p className="text-sm font-semibold text-app-muted">Session annoncée</p>
              <p className="mt-1 break-words text-lg font-bold text-app-ink">
                {nextAction.scheduled.title || nextAction.scheduled.name || "Examen"}
              </p>
              <p className="mt-1 flex items-center gap-2 text-sm text-app-ink">
                <Clock className="h-4 w-4 shrink-0" aria-hidden="true" />
                <span className="break-words">{formatAppDateTime(nextAction.scheduled.scheduledAt)} (heure du Bénin)</span>
              </p>
            </div>
            <Button asChild variant="outline" className="h-11 w-full sm:w-auto">
              <Link href="/exams">
                Voir le calendrier des examens
                <ArrowRight className="h-4 w-4" aria-hidden="true" />
              </Link>
            </Button>
          </div>
        ) : nextAction.kind === "todo" ? (
          <div className="space-y-4">
            <div>
              <p className="text-sm font-semibold text-app-muted">Démarche prioritaire</p>
              <p className="mt-1 break-words text-lg font-bold text-app-ink">{nextAction.label}</p>
              <p className="mt-1 text-sm text-app-muted">{nextAction.status}</p>
            </div>
            <Button asChild className="h-12 w-full bg-brand text-base font-semibold hover:bg-brand-dark sm:w-auto">
              <Link href={nextAction.href}>
                Effectuer cette démarche
                <ArrowRight className="h-4 w-4" aria-hidden="true" />
              </Link>
            </Button>
          </div>
        ) : (
          <div className="space-y-4">
            <p className="flex items-center gap-2 text-sm font-semibold text-app-ink">
              <CheckCircle2 className="h-5 w-5 shrink-0 text-app-success" aria-hidden="true" />
              Tout est à jour. Aucune démarche en attente de votre part.
            </p>
            <Button asChild variant="outline" className="h-11 w-full sm:w-auto">
              <Link href="/exams">Voir les examens <ArrowRight className="h-4 w-4" aria-hidden="true" /></Link>
            </Button>
          </div>
        )}
      </Section>

      {/* 4. Démarches : 1 à 3 prioritaires, titre + statut + action. Le reste
          reste accessible sans quitter la page ; les alertes bloquantes ne
          sont jamais repliées par défaut car elles portent la priorité. */}
      <Section id="todo" title="À faire" className="xl:col-start-1 xl:row-start-2">
        {pending.length === 0 ? (
          <p className="flex items-center gap-2 text-sm text-app-ink">
            <CheckCircle2 className="h-5 w-5 shrink-0 text-app-success" aria-hidden="true" />
            Tout est à jour. Aucune démarche en attente de votre part.
          </p>
        ) : (
          <>
          <ul className="divide-y divide-app-line">
            {pending.slice(0, 3).map((item) => (
              <li key={item.key}>
                <Link href={item.href} className="flex min-h-14 items-center gap-3 py-3 hover:bg-app-bg">
                  <Circle className="h-5 w-5 shrink-0 text-app-muted" aria-hidden="true" />
                  <span className="min-w-0 flex-1">
                    <span className="block break-words text-sm font-semibold text-app-ink">{item.label}</span>
                    <span className="mt-0.5 block text-xs text-app-muted">{item.key === "identity-doc" ? identityState.label : item.status}</span>
                  </span>
                  <ChevronRight className="h-5 w-5 shrink-0 text-app-muted" aria-hidden="true" />
                </Link>
              </li>
            ))}
          </ul>
          {pending.length > 3 && (
            <details className="mt-2">
              <summary className="inline-flex min-h-11 cursor-pointer items-center text-sm font-semibold text-brand-dark">
                Voir toutes les démarches ({pending.length})
              </summary>
              <ul className="divide-y divide-app-line border-t border-app-line">
                {pending.slice(3).map((item) => (
                  <li key={item.key}>
                    <Link href={item.href} className="flex min-h-14 items-center gap-3 py-3 hover:bg-app-bg">
                      <Circle className="h-5 w-5 shrink-0 text-app-muted" aria-hidden="true" />
                      <span className="min-w-0 flex-1">
                        <span className="block break-words text-sm font-semibold text-app-ink">{item.label}</span>
                        <span className="mt-0.5 block text-xs text-app-muted">{item.key === "identity-doc" ? identityState.label : item.status}</span>
                      </span>
                      <ChevronRight className="h-5 w-5 shrink-0 text-app-muted" aria-hidden="true" />
                    </Link>
                  </li>
                ))}
              </ul>
            </details>
          )}
          </>
        )}
        {doneCount > 0 && (
          <p className="mt-3 flex items-center gap-2 border-t border-app-line pt-3 text-xs text-app-muted">
            <CheckCircle2 className="h-4 w-4 shrink-0 text-app-success" aria-hidden="true" />
            {doneCount} étape{doneCount > 1 ? "s" : ""} déjà terminée{doneCount > 1 ? "s" : ""}.
          </p>
        )}
      </Section>

      {/* 5. Parcours résumé : progression + étape actuelle, détail à la demande. */}
      <div className="min-w-0 xl:col-start-2 xl:row-start-2">
        <JourneySummary steps={journey} />
      </div>

      {/* 6. Activité récente : dernier résultat, dernier document, notifications. */}
      <Section id="activity" title="Activité récente" className="xl:col-start-1 xl:row-start-3">
        <div className="space-y-5">
          <div>
            <h3 className="text-sm font-bold text-app-ink">Dernier résultat</h3>
            <div className="mt-1">
              {past.length === 0 ? (
                <p className="text-sm text-app-ink">
                  Aucun examen passé pour l&apos;instant.{" "}
                  <Link href="/exams" className="inline-flex min-h-11 items-center gap-1 font-semibold text-brand-dark hover:underline">
                    Voir les examens disponibles <ArrowRight className="h-4 w-4" aria-hidden="true" />
                  </Link>
                </p>
              ) : (
                (() => {
                  const exam = past[0];
                  const session = examSessionStatusLabel(exam.status);
                  const note =
                    exam.status === "COMPLETED" && !exam.resultsHidden
                      ? noteOn20(exam.finalScore)
                      : null;
                  const outcome =
                    exam.status === "COMPLETED" && !exam.resultsHidden && exam.passed != null
                      ? exam.passed
                        ? "Réussi"
                        : "Non admis"
                      : null;
                  const row = (
                    <>
                      <span className="min-w-0 flex-1">
                        <span className="block truncate text-sm font-semibold text-app-ink">{exam.examName || "Examen"}</span>
                        <span className="block text-sm text-app-muted">{dateFr(exam.completedAt)}</span>
                      </span>
                      <span className="flex shrink-0 flex-col items-end gap-1">
                        {note !== null && (
                          <span className="text-base font-bold tabular-nums text-app-ink">
                            {note.toLocaleString("fr-FR")}/20
                          </span>
                        )}
                        <Pill tone={session.tone}>{session.label}</Pill>
                        {outcome && (
                          <span className={cn("text-xs font-semibold", exam.passed ? "text-app-success" : "text-app-error")}>
                            {outcome}
                          </span>
                        )}
                        {exam.resultsHidden && (
                          <span className="text-xs text-app-muted">Notes masquées</span>
                        )}
                      </span>
                    </>
                  );
                  return exam.submissionId && exam.status === "COMPLETED" ? (
                    <Link href={`/results/${exam.submissionId}`} className="flex min-h-14 items-center gap-3 hover:bg-app-bg">
                      {row}
                    </Link>
                  ) : (
                    <div className="flex min-h-14 items-center gap-3">{row}</div>
                  );
                })()
              )}
            </div>
            {past.length > 1 && (
              <Link href="/results" className="mt-1 inline-flex min-h-11 items-center gap-1 text-sm font-semibold text-brand-dark hover:underline">
                Tous les résultats <ArrowRight className="h-4 w-4" aria-hidden="true" />
              </Link>
            )}
          </div>
          <div className="border-t border-app-line pt-4">
            <h3 className="text-sm font-bold text-app-ink">Dernier document</h3>
            <div className="mt-1">
              {attestations.length === 0 ? (
                <p className="text-sm text-app-ink">
                  Aucune attestation pour l&apos;instant.{" "}
                  <Link href="/profile" className="inline-flex min-h-11 items-center gap-1 font-semibold text-brand-dark hover:underline">
                    Vérifier mon identité <ArrowRight className="h-4 w-4" aria-hidden="true" />
                  </Link>
                </p>
              ) : (
                (() => {
                  const att = attestations[0];
                  const state = attestationStatusLabel(att.status, { locked: att.isLocked });
                  // Un document verrouillé est en délibération : aucun lien
                  // d'ouverture, contrairement au document déverrouillé.
                  const canOpen =
                    !att.isLocked && (att.status === "VALIDATED" || att.status === "CLAIMED");
                  const row = (
                    <>
                      <span className="min-w-0 flex-1">
                        <span className="block truncate text-sm font-semibold text-app-ink">
                          {att.formation?.name || TYPE_LABEL[att.type] || "Attestation"}
                        </span>
                        <span className="block text-sm text-app-muted">
                          {TYPE_LABEL[att.type] || att.type} · {dateFr(att.issuedAt)}
                        </span>
                      </span>
                      <Pill tone={state.tone}>{state.label}</Pill>
                    </>
                  );
                  return canOpen ? (
                    <Link href={`/attestations/${att.id}`} className="flex min-h-14 items-center gap-3 hover:bg-app-bg">
                      {row}
                    </Link>
                  ) : (
                    <div className="flex min-h-14 items-center gap-3">{row}</div>
                  );
                })()
              )}
            </div>
            {attestations.length > 1 && (
              <Link href="/attestations" className="mt-1 inline-flex min-h-11 items-center gap-1 text-sm font-semibold text-brand-dark hover:underline">
                Tous les documents <ArrowRight className="h-4 w-4" aria-hidden="true" />
              </Link>
            )}
          </div>
          <div className="border-t border-app-line pt-4">
            <h3 className="text-sm font-bold text-app-ink">Notifications</h3>
            {unread.length > 0 ? (
              <>
              <ul className="divide-y divide-app-line">
                {unread.slice(0, 2).map((n) => (
                  <li key={n.id} className="min-w-0 py-2">
                    <p className="break-words text-sm font-semibold text-app-ink">{n.title}</p>
                    <p className="mt-0.5 text-xs text-app-muted">{dateFr(n.createdAt)}</p>
                  </li>
                ))}
              </ul>
              <Link href="/notifications" className="mt-1 inline-flex min-h-11 items-center gap-1 text-sm font-semibold text-brand-dark hover:underline">
                Toutes les notifications <ArrowRight className="h-4 w-4" aria-hidden="true" />
              </Link>
              </>
            ) : (
              <p className="mt-1 text-sm text-app-muted">Aucune notification non lue.</p>
            )}
          </div>
        </div>
      </Section>

      {/* 7. Formation : donnée secondaire avec accès de modification. */}
      {profile.formation?.name && (
        <div className="min-w-0 rounded-xl border border-app-line bg-app-surface p-4 xl:col-start-2 xl:row-start-3">
          <p className="text-xs font-bold text-app-muted">Formation visée</p>
          <p className="mt-1 break-words text-sm font-semibold text-app-ink">{profile.formation.name}</p>
          <Link href="/profile" className="mt-1 inline-flex min-h-11 items-center gap-1 text-sm font-semibold text-brand-dark hover:underline">
            Modifier ma formation <ArrowRight className="h-4 w-4" aria-hidden="true" />
          </Link>
        </div>
      )}
      </div>
      </div>
    </div>
  );
}
