"use client";

import { useEffect, useRef } from "react";
import { Textarea } from "@/components/ui/textarea";
import { cn } from "@/lib/utils";
import {
  openQuestionViews,
  type CandidateExamPart,
  type OpenQuestionView,
} from "@/lib/exams/candidate-exam";

/**
 * Zone de rédaction élastique (issue #478).
 *
 * Hauteur minimale confortable, croissance au fil de la saisie jusqu'à une
 * hauteur raisonnable, puis défilement interne : jamais de hauteur fixe qui
 * coupe une réponse longue. `resize-y` reste disponible si le candidat veut
 * agrandir la zone lui-même. `font-size: 16px` évite le zoom automatique
 * d'iOS au focus.
 */
const MIN_HEIGHT_PX = 128;
const MAX_HEIGHT_PX = 560;

export function ElasticTextarea({
  id,
  value,
  onChange,
  describedBy,
  ariaLabel,
}: {
  id: string;
  value: string;
  onChange: (value: string) => void;
  describedBy: string;
  ariaLabel: string;
}) {
  const ref = useRef<HTMLTextAreaElement>(null);

  useEffect(() => {
    const element = ref.current;
    if (!element) return;
    element.style.height = "auto";
    element.style.height = `${Math.min(
      Math.max(element.scrollHeight, MIN_HEIGHT_PX),
      MAX_HEIGHT_PX,
    )}px`;
  }, [value]);

  return (
    <Textarea
      ref={ref}
      id={id}
      aria-label={ariaLabel}
      aria-describedby={describedBy}
      value={value}
      onChange={(event) => onChange(event.target.value)}
      placeholder="Rédigez votre réponse ici. Vous pouvez écrire plusieurs paragraphes…"
      rows={6}
      className={cn(
        "min-h-[8rem] max-h-[60vh] w-full resize-y overflow-y-auto leading-relaxed",
        "text-base md:text-base",
      )}
      style={{ fontSize: "16px" }}
    />
  );
}

export function RequiredMark({ required }: { required?: boolean | null }) {
  if (required === false) {
    return (
      <span className="ml-2 inline-block rounded-full bg-slate-100 px-2 py-0.5 align-middle text-xs font-bold text-slate-500">
        Facultatif
      </span>
    );
  }
  return (
    <span className="ml-2 inline-block rounded-full bg-brand/10 px-2 py-0.5 align-middle text-xs font-bold text-brand-dark">
      Obligatoire
    </span>
  );
}

/**
 * Une question ouverte : libellé, caractère obligatoire, zone de rédaction.
 * Aucune option, aucun corrigé, aucune consigne de notation : seules les
 * données de la vue `OpenQuestionView` atteignent le DOM.
 */
export function OpenQuestionField({
  question,
  value,
  onChange,
}: {
  question: OpenQuestionView;
  value: string;
  onChange: (value: string) => void;
}) {
  const answerId = `answer-${question.id}`;
  const helpId = `answer-help-${question.id}`;

  return (
    <fieldset
      id={`q-${question.id}`}
      tabIndex={-1}
      className="p-4 bg-slate-50 rounded-lg border border-slate-200 focus-visible:outline-2 focus-visible:outline-brand scroll-mt-24"
    >
      <legend className="text-sm font-semibold text-slate-700 mb-3">
        Question {question.number}
        <RequiredMark required={question.isRequired} />
      </legend>
      <p className="text-base text-slate-800 mb-4">{question.text}</p>
      <ElasticTextarea
        id={answerId}
        value={value}
        onChange={onChange}
        describedBy={helpId}
        ariaLabel={`Votre réponse à la question ${question.number}`}
      />
      <p id={helpId} className="text-xs text-app-muted mt-2 flex flex-wrap justify-between gap-2">
        <span>Réponse libre — plusieurs lignes possibles.</span>
        <span>{value.length} caractères</span>
      </p>
    </fieldset>
  );
}

/**
 * Partie `OPEN` complète. L'ordre vient de `openQuestionViews` (tri par
 * `order` configuré), l'identifiant de chaque question sert de clé React,
 * d'id DOM et de clé de réponse — une seule convention, sans `part2`/`part3`.
 */
export function OpenQuestions({
  part,
  answers,
  onAnswerChange,
}: {
  part: CandidateExamPart;
  answers: Record<string, string>;
  onAnswerChange: (questionId: string, value: string) => void;
}) {
  const questions = openQuestionViews(part);
  return (
    <div className="space-y-6">
      {questions.map((question) => (
        <OpenQuestionField
          key={question.id}
          question={question}
          value={answers[question.id] || ""}
          onChange={(value) => onAnswerChange(question.id, value)}
        />
      ))}
    </div>
  );
}
