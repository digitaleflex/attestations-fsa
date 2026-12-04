"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { article as MotionArticle } from "framer-motion/client";
import {
  ArrowRight,
  CalendarDays,
  Clock3,
  GraduationCap,
  Info,
  Lock,
} from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { SecondCountdown } from "@/components/SecondCountdown";
import {
  formatAppDateTime,
  getScheduleView,
} from "@/lib/exams/schedule-ui";

type ScheduledExam = {
  id: string;
  name: string;
  title: string;
  description?: string | null;
  scheduledAt: Date | string;
  /** Jour d'ouverture (minuit Africa/Porto-Novo). Absent = repli sur scheduledAt. */
  opensOn?: Date | string | null;
  opensAt?: Date | string | null;
  duration?: number | null;
  status: string;
};

type PublicExamState = "OPEN" | "UPCOMING" | "CLOSED";

interface UpcomingExamsClientProps {
  initialExams: ScheduledExam[];
}

const statusPresentation: Record<
  PublicExamState,
  { label: string; description: string; className: string }
> = {
  OPEN: {
    label: "Session ouverte",
    description: "La session est accessible depuis votre compte candidat.",
    className: "border-emerald-200 bg-emerald-50 text-emerald-800",
  },
  UPCOMING: {
    label: "À venir",
    description: "L’accès sera disponible à l’ouverture de cette session.",
    className: "border-blue-200 bg-blue-50 text-blue-800",
  },
  CLOSED: {
    label: "Session close",
    description: "Cette session n’est plus accessible.",
    className: "border-brand-line bg-brand-line/40 text-brand-muted",
  },
};

function getPublicExamState(
  exam: Pick<ScheduledExam, "status" | "scheduledAt" | "opensOn" | "opensAt">,
  now = new Date(),
): PublicExamState {
  if (exam.status !== "PUBLISHED" && exam.status !== "SCHEDULED") {
    return "CLOSED";
  }

  // Même règle que le serveur (lib/exams/time.ts:hasOpened) : jour J atteint
  // (opensOn/opensAt, repli jour local de scheduledAt) ET heure prévue atteinte.
  // Sans cela, une horloge navigateur en avance affiche "ouverte" trop tôt.
  const view = getScheduleView(
    {
      scheduledAt: exam.scheduledAt,
      opensOn: exam.opensOn ?? exam.opensAt ?? null,
    },
    now,
  );
  return view.canStart ? "OPEN" : view.phase === "LOCKED" ? "UPCOMING" : "UPCOMING";
}

export default function UpcomingExamsClient({ initialExams }: UpcomingExamsClientProps) {
  if (initialExams.length === 0) {
    return (
      <section className="w-full max-w-7xl px-5 py-16 sm:px-6 md:py-24">
        <div className="mx-auto max-w-2xl overflow-hidden rounded-2xl border border-brand-line bg-white p-7 text-center shadow-sm sm:p-12 md:rounded-[2.5rem]">
          <div className="mx-auto flex h-20 w-20 items-center justify-center rounded-full bg-brand-line/40">
            <GraduationCap className="h-9 w-9 text-brand-muted" aria-hidden="true" />
          </div>
          <p className="mt-7 text-xs font-bold text-brand">
            Examens publics
          </p>
          <h1 className="mt-3 text-3xl font-bold tracking-tight text-brand-ink sm:text-4xl">
            Aucune session à afficher
          </h1>
          <p className="mx-auto mt-4 max-w-lg text-sm font-medium leading-relaxed text-brand-muted sm:text-base">
            Les sessions ouvertes ou programmées apparaîtront ici dès leur
            publication.
          </p>
          <Button asChild variant="outline" size="lg" className="mt-8 gap-2">
            <Link href="/formations">
              Explorer les formations
              <ArrowRight className="h-4 w-4" aria-hidden="true" />
            </Link>
          </Button>
        </div>
      </section>
    );
  }

  return (
    <section className="w-full max-w-7xl px-5 py-16 sm:px-6 md:py-24">
      <div className="mx-auto mb-10 max-w-3xl text-center md:mb-14">
        <div className="inline-flex items-center gap-2 rounded-full border border-brand/20 bg-brand/5 px-4 py-2 text-xs font-bold text-brand">
          <CalendarDays className="h-4 w-4" aria-hidden="true" />
          Calendrier public
        </div>
        <h1 className="mt-6 text-4xl font-bold tracking-tight text-brand-ink sm:text-5xl md:text-6xl">
          Sessions d’examen
        </h1>
        <p className="mx-auto mt-5 max-w-2xl text-base font-medium leading-relaxed text-brand-muted md:text-lg">
          Consultez les informations pratiques avant de vous connecter. Une
          session annoncée comme à venir n’est pas encore accessible.
        </p>
      </div>

      <div className="mx-auto mb-8 grid max-w-3xl gap-3 rounded-2xl border border-brand-line bg-white p-5 shadow-sm sm:grid-cols-3 sm:p-6" aria-label="Légende des statuts">
        {(Object.keys(statusPresentation) as PublicExamState[]).map((state) => (
          <div key={state} className="flex items-start gap-3 sm:block">
            <Badge
              variant="outline"
              className={`shrink-0 rounded-full px-3 py-1 text-xs font-bold ${statusPresentation[state].className}`}
            >
              {statusPresentation[state].label}
            </Badge>
            <p className="mt-0 text-xs font-medium leading-relaxed text-brand-muted sm:mt-3">
              {statusPresentation[state].description}
            </p>
          </div>
        ))}
      </div>

      <div
        className={
          initialExams.length === 1
            ? "mx-auto max-w-2xl"
            : "grid grid-cols-1 gap-6 md:grid-cols-2 lg:grid-cols-3"
        }
      >
        {initialExams.map((exam, index) => (
          <ExamCard key={exam.id} exam={exam} index={index} />
        ))}
      </div>
    </section>
  );
}

function formatExamDuration(durationSeconds: number): string {
  if (!Number.isFinite(durationSeconds) || durationSeconds < 60) {
    return "< 1 min";
  }
  const totalMinutes = Math.round(durationSeconds / 60);
  if (totalMinutes < 60) {
    return `${totalMinutes} min`;
  }
  const hours = Math.floor(totalMinutes / 60);
  const minutes = totalMinutes % 60;
  return minutes === 0 ? `${hours} h` : `${hours} h ${String(minutes).padStart(2, "0")}`;
}

function ExamCard({ exam, index }: { exam: ScheduledExam; index: number }) {
  const state = getPublicExamState(exam);
  const presentation = statusPresentation[state];
  // Affichage imposé en Africa/Porto-Novo (jamais le fuseau du navigateur),
  // cohérent avec CountdownTimer. `formatAppDateTime` force APP_TIMEZONE.
  const formattedDate = formatAppDateTime(exam.scheduledAt);
  const hasDetails = exam.description != null || exam.duration != null;
  const formattedDuration =
    typeof exam.duration === "number" ? formatExamDuration(exam.duration) : null;

  return (
    <MotionArticle
      initial={{ opacity: 0, y: 20 }}
      whileInView={{ opacity: 1, y: 0 }}
      viewport={{ once: true, margin: "-40px" }}
      transition={{ duration: 0.4, delay: index * 0.1 }}
      className="group relative h-full"
    >
      <div className="relative flex h-full flex-col rounded-xl border border-slate-200 bg-white p-6 shadow-none transition duration-300 hover:border-brand/40 sm:p-7">
        <div className="mb-6 flex flex-wrap items-center justify-between gap-3">
          <Badge
            variant="outline"
            className={`rounded-full px-3 py-1 text-xs font-bold ${presentation.className}`}
          >
            {presentation.label}
          </Badge>
          {formattedDuration ? (
            <span className="inline-flex items-center gap-1.5 text-xs font-bold text-brand-muted">
              <Clock3 className="h-3.5 w-3.5" aria-hidden="true" />
              {formattedDuration}
            </span>
          ) : (
            <span className="inline-flex items-center gap-1.5 text-xs font-bold text-slate-600">
              <Lock className="h-3.5 w-3.5" aria-hidden="true" />
              Durée à l’ouverture
            </span>
          )}
        </div>

        <h2 className="text-xl font-bold leading-snug tracking-tight text-brand-ink transition-colors group-hover:text-brand sm:text-2xl">
          {exam.name || exam.title}
        </h2>
        {exam.description ? (
          <p className="mt-3 line-clamp-3 text-sm font-medium leading-relaxed text-brand-muted">
            {exam.description}
          </p>
        ) : (
          !hasDetails && (
            <p className="mt-3 flex items-center gap-1.5 text-sm font-medium text-slate-600">
              <Lock className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
              Détails révélés à l’ouverture
            </p>
          )
        )}

        <div className="mt-6 flex items-start gap-3 rounded-2xl bg-brand-line/40 p-3.5 text-sm font-bold leading-relaxed text-brand-muted">
          <CalendarDays className="mt-0.5 h-4 w-4 shrink-0 text-brand" aria-hidden="true" />
          <span className="capitalize">{formattedDate}</span>
        </div>

        <div className="mt-6 min-h-16">
          {state === "UPCOMING" ? (
            <CountdownDisplay
              scheduledAt={String(exam.scheduledAt)}
              opensOn={exam.opensOn ?? exam.opensAt ?? null}
            />
          ) : (
            <div className="flex items-start gap-3 rounded-2xl border border-brand-line p-3.5 text-xs font-semibold leading-relaxed text-brand-muted">
              <Info className="mt-0.5 h-4 w-4 shrink-0 text-brand-muted" aria-hidden="true" />
              <span>{presentation.description}</span>
            </div>
          )}
        </div>

        <div className="mt-auto border-t border-dashed border-slate-200 pt-6">
          {state === "OPEN" ? (
            <div className="space-y-3">
              <p className="rounded-2xl border border-brand/15 bg-brand/5 px-4 py-3 text-xs font-semibold leading-relaxed text-brand-muted">
                Session ouverte — connectez-vous avec votre compte candidat
                pour passer l’examen.
              </p>
              <Button asChild className="h-14 min-h-14 w-full gap-2 rounded-2xl font-bold">
                <Link href="/auth">
                  <Lock className="h-4 w-4" aria-hidden="true" />
                  Se connecter pour passer l’examen
                  <ArrowRight className="h-4 w-4" aria-hidden="true" />
                </Link>
              </Button>
            </div>
          ) : (
            <div className="flex min-h-14 items-center justify-center rounded-2xl border border-brand-line bg-brand-line/40 px-4 text-center text-xs font-bold text-brand-muted">
              {state === "UPCOMING" ? "Disponible à l’ouverture" : "Accès terminé"}
            </div>
          )}
        </div>
      </div>
    </MotionArticle>
  );
}

function CountdownDisplay({
  scheduledAt,
  opensOn,
}: {
  scheduledAt: string;
  opensOn: Date | string | null | undefined;
}) {
  // Cible unique partagée avec CountdownTimer : avant le jour J on compte
  // vers l'ouverture, jour J ouvert on compte vers le démarrage.
  const view = getScheduleView({ scheduledAt, opensOn });
  const targetDate = view.countdownTarget
    ? view.countdownTarget.toISOString()
    : scheduledAt;
  const label = view.phase === "ANNOUNCED" ? "Début dans" : "Ouverture dans";
  const [isPast, setIsPast] = useState(
    () => new Date(targetDate).getTime() - Date.now() <= 0,
  );

  useEffect(() => {
    const id = window.setInterval(() => {
      if (new Date(targetDate).getTime() - Date.now() <= 0) {
        setIsPast(true);
        window.clearInterval(id);
      }
    }, 1000);
    return () => window.clearInterval(id);
  }, [targetDate]);

  if (isPast) {
    return (
      <p className="rounded-2xl bg-emerald-50 px-4 py-3 text-sm font-bold text-emerald-800">
        La session vient d’ouvrir.
      </p>
    );
  }

  return <SecondCountdown target={targetDate} label={label} />;
}
