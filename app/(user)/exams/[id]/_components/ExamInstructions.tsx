"use client";

import { Card } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import {
  ArrowRight,
  BookOpen,
  Check,
  Clock,
  FileText,
  Save,
  ShieldCheck,
} from "lucide-react";
import type { ExamData } from "./types";
import {
  resolvePartGradingMode,
  type PartGradingMode,
} from "@/lib/exams/scoring";

interface ExamInstructionsProps {
  exam: ExamData;
  agreedToRules: boolean;
  onAgreedChange: (agreed: boolean) => void;
  onStart: () => void;
}

/** Libellé de correction court. Le mode vient de la config serveur, jamais d'un défaut implicite. */
function gradingLabel(mode: PartGradingMode): string {
  return mode === "AUTO" ? "Correction automatique" : "Correction par l'équipe FSA";
}

export function ExamInstructions({
  exam,
  agreedToRules,
  onAgreedChange,
  onStart,
}: ExamInstructionsProps) {
  const isMock = exam.type === "MOCK";
  const parts = exam.parts;
  const hasParts = parts.length > 0;
  const casePart = hasParts
    ? parts.find((part) => part.type === "CASE_STUDY")
    : null;
  const hasCaseStudy = hasParts ? casePart !== undefined : exam.part3Enabled;
  const totalPoints = hasParts
    ? parts.reduce((sum, part) => sum + (part.points || 0), 0)
    : exam.totalPoints || exam.part1Points + exam.part2Points + exam.part3Points;
  const questionCount = hasParts
    ? parts.reduce((sum, part) => sum + part.questions.length, 0)
    : exam.part1Questions + exam.part2Questions;
  const minutes = exam.duration ? Math.round(exam.duration / 60) : 60;
  const passingScore = exam.passingScore || 65;

  return (
    <div className="min-h-dvh bg-slate-50 px-4 py-8 sm:px-6 sm:py-12">
      <div className="mx-auto max-w-3xl">
        <Card className="rounded-2xl border border-brand-line bg-white p-6 shadow-sm sm:p-10">
          <header className="border-b border-brand-line pb-7">
            <span className="mb-5 flex h-12 w-12 items-center justify-center rounded-xl bg-brand/10 text-brand">
              <BookOpen className="h-6 w-6" aria-hidden="true" />
            </span>
            <h1 className="text-2xl font-bold text-brand-ink sm:text-3xl">
              {exam.name}
            </h1>
            {exam.description && (
              <p className="mt-3 max-w-2xl text-base leading-relaxed text-brand-muted">
                {exam.description}
              </p>
            )}
          </header>

          {/* Les faits de l'épreuve, lus d'un coup avant de s'engager. */}
          <dl className="mt-7 grid grid-cols-2 gap-x-6 gap-y-5 rounded-xl border border-brand-line bg-slate-50 p-5 sm:grid-cols-4">
            <div>
              <dt className="text-sm font-semibold text-brand-muted">Durée</dt>
              <dd className="mt-1 text-lg font-bold tabular-nums text-brand-ink">
                {minutes} min
              </dd>
            </div>
            <div>
              <dt className="text-sm font-semibold text-brand-muted">Parties</dt>
              <dd className="mt-1 text-lg font-bold tabular-nums text-brand-ink">
                {hasParts ? parts.length : [exam.part1Enabled, exam.part2Enabled, exam.part3Enabled].filter(Boolean).length}
              </dd>
            </div>
            <div>
              <dt className="text-sm font-semibold text-brand-muted">Questions</dt>
              <dd className="mt-1 text-lg font-bold tabular-nums text-brand-ink">
                {questionCount}
              </dd>
            </div>
            <div>
              <dt className="text-sm font-semibold text-brand-muted">Points</dt>
              <dd className="mt-1 text-lg font-bold tabular-nums text-brand-ink">
                {totalPoints} pts
              </dd>
            </div>
          </dl>

          <section className="mt-9" aria-labelledby="deroulement-title">
            <h2 id="deroulement-title" className="text-xl font-bold text-brand-ink">
              Comment l&apos;épreuve se déroule
            </h2>
            <ol className="mt-5 space-y-5">
              {[
                {
                  icon: BookOpen,
                  title: "Parcourez les parties dans l'ordre",
                  text: hasParts
                    ? `Vous passerez par les parties suivantes, dans l'ordre : ${parts
                        .slice()
                        .sort((a, b) => (a.order ?? 0) - (b.order ?? 0))
                        .map((part) => `partie ${part.order} — ${part.title}`)
                        .join(" ; ")}.`
                    : "Répondez à chaque partie les unes après les autres ; une partie non traitée compte pour zéro.",
                },
                {
                  icon: FileText,
                  title: "Rédigez vos réponses",
                  text: "Écrivez directement dans les zones prévues. Prenez le temps de structurer chaque réponse : elle sera lue par le correcteur.",
                },
                {
                  icon: Save,
                  title: "Vos réponses sont enregistrées au fur et à mesure",
                  text: "En cas de coupure, vous pourrez reprendre votre copie là où vous vous êtes arrêté, jusqu'à la soumission.",
                },
                {
                  icon: Check,
                  title: "Soumettez votre copie",
                  text: "Le temps démarre au clic sur « Démarrer l'épreuve ». Une fois soumise, votre copie ne peut plus être modifiée.",
                },
              ].map((step, index) => (
                <li key={step.title} className="flex gap-4">
                  <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-xl bg-brand/10 text-brand">
                    <step.icon className="h-4 w-4" aria-hidden="true" />
                  </span>
                  <div>
                    <p className="font-semibold text-brand-ink">
                      <span className="tabular-nums text-brand-muted">{index + 1}. </span>
                      {step.title}
                    </p>
                    <p className="mt-1 text-sm leading-relaxed text-brand-muted">
                      {step.text}
                    </p>
                  </div>
                </li>
              ))}
            </ol>
          </section>

          <section className="mt-9 border-t border-brand-line pt-7" aria-labelledby="bareme-title">
            <h2 id="bareme-title" className="text-xl font-bold text-brand-ink">
              Barème de l&apos;épreuve
            </h2>
            <ul className="mt-4 divide-y divide-brand-line">
              {hasParts ? (
                parts.map((part) => (
                  <li key={part.id} className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1 py-3">
                    <span className="font-semibold text-brand-ink">
                      Partie {part.order} — {part.title}
                    </span>
                    <span className="text-sm text-brand-muted">
                      {part.points} pts ·{" "}
                      {gradingLabel(
                        resolvePartGradingMode(part, {
                          part1AutoGrade: exam.part1AutoGrade,
                        }),
                      )}
                    </span>
                  </li>
                ))
              ) : (
                <>
                  {exam.part1Enabled && (
                    <li className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1 py-3">
                      <span className="font-semibold text-brand-ink">Partie 1 (QCM)</span>
                      <span className="text-sm text-brand-muted">
                        {exam.part1Points} pts ·{" "}
                        {gradingLabel(
                          resolvePartGradingMode(
                            { type: "QCM" },
                            { part1AutoGrade: exam.part1AutoGrade },
                          ),
                        )}
                      </span>
                    </li>
                  )}
                  {exam.part2Enabled && (
                    <li className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1 py-3">
                      <span className="font-semibold text-brand-ink">Partie 2 (questions ouvertes)</span>
                      <span className="text-sm text-brand-muted">
                        {exam.part2Points} pts · Correction par l&apos;équipe FSA
                      </span>
                    </li>
                  )}
                  {exam.part3Enabled && (
                    <li className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1 py-3">
                      <span className="font-semibold text-brand-ink">Partie 3 (étude de cas)</span>
                      <span className="text-sm text-brand-muted">
                        {exam.part3Points} pts · Correction par l&apos;équipe FSA
                      </span>
                    </li>
                  )}
                </>
              )}
            </ul>
            <p className="mt-4 rounded-xl bg-emerald-50 px-4 py-3 text-sm font-semibold text-emerald-800">
              {isMock
                ? `Objectif personnel : ${passingScore} % des points. Cet entraînement ne donne pas lieu à une attestation.`
                : `Seuil de réussite : ${passingScore} % — nécessaire à la délivrance de l'attestation.`}
            </p>
          </section>

          {hasCaseStudy && (
            <section className="mt-9 border-t border-brand-line pt-7" aria-labelledby="cas-title">
              <h2 id="cas-title" className="text-xl font-bold text-brand-ink">
                Partie {casePart?.order ?? 3} : étude de cas
              </h2>
              <p className="mt-3 text-sm leading-relaxed text-brand-muted">
                Vous lirez d&apos;abord le sujet, puis vous rédigerez vos réponses dans la zone de texte.
                Structurez votre réponse et justifiez vos calculs : c&apos;est ce que le correcteur évaluera.
              </p>
            </section>
          )}

          <section className="mt-9 border-t border-brand-line pt-7" aria-labelledby="regles-title">
            <h2 id="regles-title" className="flex items-center gap-3 text-xl font-bold text-brand-ink">
              <ShieldCheck className="h-5 w-5 text-brand-accent-ink" aria-hidden="true" />
              Avant de commencer
            </h2>
            <ul className="mt-4 space-y-3 text-sm leading-relaxed text-brand-muted">
              <li className="flex gap-3">
                <Clock className="mt-0.5 h-4 w-4 shrink-0 text-brand-accent" aria-hidden="true" />
                <span>Installez-vous au calme et vérifiez votre connexion : le temps imparti commence au démarrage.</span>
              </li>
              <li className="flex gap-3">
                <Save className="mt-0.5 h-4 w-4 shrink-0 text-brand-accent" aria-hidden="true" />
                <span>Gardez cette fenêtre ouverte jusqu&apos;à la soumission de votre copie.</span>
              </li>
              <li className="flex gap-3">
                <ShieldCheck className="mt-0.5 h-4 w-4 shrink-0 text-brand-accent" aria-hidden="true" />
                <span>Répondez sans aide extérieure, conformément au règlement intérieur de la FSA.</span>
              </li>
            </ul>
          </section>

          <div className="mt-9 flex flex-col items-center gap-5 border-t border-brand-line pt-8">
            <div className="flex w-full max-w-xl items-start gap-3">
              <input
                id="exam-rules"
                type="checkbox"
                checked={agreedToRules}
                onChange={(event) => onAgreedChange(event.target.checked)}
                className="mt-0.5 h-5 w-5 shrink-0 rounded border-brand-line text-brand accent-brand focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand"
              />
              <label htmlFor="exam-rules" className="text-sm font-semibold leading-relaxed text-brand-ink">
                Je déclare avoir lu ces instructions et je m&apos;engage à respecter le règlement de l&apos;épreuve.
              </label>
            </div>
            <Button
              onClick={onStart}
              size="lg"
              disabled={!agreedToRules}
              className={cn(
                "h-14 gap-3 rounded-xl px-8 text-base font-bold transition-colors sm:px-12",
                agreedToRules
                  ? "bg-brand text-white hover:bg-brand-dark"
                  : "cursor-not-allowed bg-slate-200 text-slate-500",
              )}
            >
              Démarrer l&apos;épreuve
              <ArrowRight className="h-5 w-5" aria-hidden="true" />
            </Button>
          </div>
        </Card>
      </div>
    </div>
  );
}
