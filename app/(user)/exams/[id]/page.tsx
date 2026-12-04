"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Progress } from "@/components/ui/progress";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { RadioGroup, RadioGroupItem } from "@/components/ui/radio-group";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import {
  BookOpen,
  CheckCircle,
  ChevronLeft,
  ChevronRight,
  Clock,
  Eye,
  FileText,
  PenTool,
  RefreshCw,
  Save,
  WifiOff,
} from "lucide-react";
import { useMutation, useQuery } from "@tanstack/react-query";
import { useParams, useRouter } from "next/navigation";
import { toast } from "sonner";
import { apiFetch } from "@/lib/api-client";
import { ExamInstructions } from "./_components/ExamInstructions";
import {
  OpenQuestions,
  OpenQuestionField,
  RequiredMark,
} from "./_components/OpenQuestions";
import type { ExamData, ExamPart, Question, QuestionOption } from "./_components/types";
import {
  findMissingRequired,
  missingRequiredPoints,
  type CompletenessPart,
} from "@/lib/exams/completeness";
import {
  candidateAnswerKeysForPart,
  isOpenPartType,
  usesQcmRenderer,
  type OpenQuestionView,
} from "@/lib/exams/candidate-exam";

type SaveState = "idle" | "saving" | "saved" | "offline" | "error";
interface ExamSessionResponse {
  id: string;
  duration: number;
}
interface DraftResponse {
  draft: {
    answers: Record<string, string>;
    timeRemaining: number;
    currentPart: number;
    lastSync: string;
  } | null;
}

function isCaseStudyPart(part: ExamPart) {
  return part.type === "CASE_STUDY";
}

function isQcmQuestion(question: Question) {
  return (question.options?.length ?? 0) > 0;
}

function partAnswerKeys(part: ExamPart) {
  // Une seule convention pour le résumé et la sauvegarde : les identifiants
  // des questions configurées, dans l'ordre. Le repli `part3` ne concerne que
  // l'étude de cas legacy sans question ; `part2` n'est jamais réintroduit
  // pour une partie OPEN dont les questions sont rendues (#478).
  return candidateAnswerKeysForPart(part);
}

export default function ExamSessionPage() {
  const router = useRouter();
  const params = useParams();
  const id = params?.id as string;

  const [currentPartIndex, setCurrentPartIndex] = useState(0);
  const [answers, setAnswers] = useState<Record<string, string>>({});
  const [timeRemaining, setTimeRemaining] = useState(3600);
  const [showInstructions, setShowInstructions] = useState(true);
  const [agreedToRules, setAgreedToRules] = useState(false);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [showSubmitDialog, setShowSubmitDialog] = useState(false);
  const [saveState, setSaveState] = useState<SaveState>("idle");
  const [lastSaved, setLastSaved] = useState<string | null>(null);
  const [announcement, setAnnouncement] = useState("");
  const [showCaseSubject, setShowCaseSubject] = useState<Record<string, boolean>>({});
  const timerRef = useRef<ReturnType<typeof setInterval> | null>(null);

  const { data: exam, isLoading: examLoading } = useQuery({
    queryKey: ["exam", id],
    queryFn: () => apiFetch(`/api/exams/${id}`) as Promise<ExamData>,
    staleTime: 5 * 60 * 1000,
  });

  const draftQuery = useQuery<DraftResponse>({
    queryKey: ["exam-draft", id],
    queryFn: () => apiFetch<DraftResponse>(`/api/exams/${id}/draft`),
    staleTime: 0,
    retry: false,
    enabled: !showInstructions && !!id,
  });

  const parts = useMemo(
    () => [...(exam?.parts ?? [])].sort((a, b) => a.order - b.order),
    [exam?.parts],
  );

  const answersRef = useRef(answers);
  const timeRef = useRef(timeRemaining);
  const partRef = useRef(currentPartIndex);
  answersRef.current = answers;
  timeRef.current = timeRemaining;
  partRef.current = currentPartIndex;

  const startTimer = useCallback(() => {
    if (timerRef.current) return;
    timerRef.current = setInterval(() => {
      setTimeRemaining((previous) => (previous <= 1 ? 0 : previous - 1));
    }, 1000);
  }, []);

  useEffect(
    () => () => {
      if (timerRef.current) clearInterval(timerRef.current);
    },
    [],
  );

  useEffect(() => {
    const threshold = [300, 60].find((value) => timeRemaining === value);
    if (threshold) {
      setAnnouncement(
        `Il reste ${threshold / 60} minute${threshold > 60 ? "s" : ""} à votre examen.`,
      );
    }
    if (timeRemaining === 0) {
      setAnnouncement("Le temps est écoulé. Votre examen va être soumis.");
    }
  }, [timeRemaining]);

  const startMutation = useMutation<ExamSessionResponse, Error, void>({
    mutationFn: () =>
      apiFetch<ExamSessionResponse>(`/api/exams/${id}/start`, { method: "POST" }),
    onSuccess: (data) => {
      setTimeRemaining(data.duration || 3600);
      startTimer();
    },
    onError: (error) => {
      toast.error(error.message || "Impossible de démarrer l'examen");
      router.push("/exams");
    },
  });

  const deleteDraftMutation = useMutation<void, Error, void>({
    mutationFn: () =>
      apiFetch<void>(`/api/exams/${id}/draft?v=${Date.now()}`, { method: "DELETE" }),
  });

  const submitMutation = useMutation<void, Error, Record<string, string>>({
    mutationFn: (finalAnswers) =>
      apiFetch<void>(`/api/exams/${id}/submit?v=${Date.now()}`, {
        method: "POST",
        body: JSON.stringify({ answers: finalAnswers }),
      }),
    onSuccess: () => {
      toast.success("Examen soumis avec succès !");
      localStorage.removeItem(`exam-${id}-draft`);
      deleteDraftMutation.mutate();
      if (timerRef.current) clearInterval(timerRef.current);
      router.push("/results");
    },
    onError: (error) => {
      // Le dialogue reste ouvert : le candidat peut réessayer sans perdre
      // ni ses réponses ni le résumé.
      const detail =
        error.message && error.message.includes("obligatoire")
          ? error.message
          : "Erreur lors de la soumission. Vos réponses sont conservées.";
      toast.error(detail);
      setIsSubmitting(false);
      setShowSubmitDialog(true);
    },
  });

  useEffect(() => {
    if (!examLoading && !exam) router.push("/exams");
  }, [examLoading, exam, router]);

  useEffect(() => {
    const draft = draftQuery.data?.draft;
    if (!draft || Object.keys(draft.answers).length === 0) return;
    setAnswers(draft.answers);
    setTimeRemaining(draft.timeRemaining);
    setCurrentPartIndex(Math.max(0, (draft.currentPart || 1) - 1));
    toast.info("Brouillon serveur récupéré");
  }, [draftQuery.data]);

  useEffect(() => {
    if (showInstructions || !id) return;
    const raw = localStorage.getItem(`exam-${id}-draft`);
    if (!raw) return;
    try {
      const saved = JSON.parse(raw) as {
        answers?: Record<string, string>;
        timeRemaining?: number;
        currentPart?: number;
      };
      setAnswers(saved.answers || {});
      setTimeRemaining(saved.timeRemaining ?? 3600);
      setCurrentPartIndex(Math.max(0, (saved.currentPart || 1) - 1));
      toast.info("Brouillon local récupéré");
    } catch {
      localStorage.removeItem(`exam-${id}-draft`);
    }
  }, [id, showInstructions]);

  useEffect(() => {
    if (showInstructions || !id) return;
    localStorage.setItem(
      `exam-${id}-draft`,
      JSON.stringify({
        answers,
        timeRemaining,
        currentPart: currentPartIndex + 1,
        lastSync: new Date().toISOString(),
      }),
    );
  }, [answers, currentPartIndex, id, showInstructions, timeRemaining]);

  const persistDraft = useCallback(async () => {
    if (showInstructions || !id) return;
    setSaveState("saving");
    try {
      await apiFetch<void>(`/api/exams/${id}/draft`, {
        method: "POST",
        body: JSON.stringify({
          answers: answersRef.current,
          timeRemaining: timeRef.current,
          currentPart: partRef.current + 1,
        }),
      });
      setSaveState("saved");
      setLastSaved(new Date().toLocaleTimeString("fr-FR"));
    } catch {
      setSaveState(navigator.onLine ? "error" : "offline");
    }
  }, [id, showInstructions]);

  useEffect(() => {
    if (showInstructions || !id) return;
    const interval = setInterval(persistDraft, 15_000);
    return () => clearInterval(interval);
  }, [id, persistDraft, showInstructions]);

  const handleAnswerChange = (questionId: string, value: string) => {
    setAnswers((previous) => ({ ...previous, [questionId]: value }));
  };

  const requestSubmitConfirmation = () => {
    if (!isSubmitting) setShowSubmitDialog(true);
  };

  // Retour direct à une question signalée comme manquante dans le résumé.
  const [focusQuestion, setFocusQuestion] = useState<string | null>(null);
  const jumpToQuestion = useCallback(
    (partIndex: number, questionId: string | null) => {
      setShowSubmitDialog(false);
      setCurrentPartIndex(partIndex);
      setFocusQuestion(questionId);
    },
    [],
  );
  useEffect(() => {
    if (!focusQuestion || showSubmitDialog) return;
    const timer = setTimeout(() => {
      document
        .getElementById(`q-${focusQuestion}`)
        ?.scrollIntoView({ behavior: "smooth", block: "center" });
      document
        .getElementById(`q-${focusQuestion}`)
        ?.focus({ preventScroll: true });
      setFocusQuestion(null);
    }, 60);
    return () => clearTimeout(timer);
  }, [focusQuestion, showSubmitDialog, currentPartIndex]);

  const handleSubmit = () => {
    if (isSubmitting) return;
    setIsSubmitting(true);
    setShowSubmitDialog(false);
    // Garantit que le serveur a la dernière version avant la soumission.
    void (async () => {
      try {
        await persistDraft();
      } catch {
        // La soumission embarque de toute façon les réponses en mémoire.
      }
      submitMutation.mutate(answersRef.current);
    })();
  };

  const handleSubmitRef = useRef(handleSubmit);
  handleSubmitRef.current = handleSubmit;
  useEffect(() => {
    if (!showInstructions && timeRemaining <= 0 && !isSubmitting) {
      handleSubmitRef.current();
    }
  }, [isSubmitting, showInstructions, timeRemaining]);

  const formatTime = (seconds: number) =>
    `${Math.floor(seconds / 60).toString().padStart(2, "0")}:${(seconds % 60)
      .toString()
      .padStart(2, "0")}`;
  const accessibleTime = (seconds: number) => {
    const minutes = Math.floor(seconds / 60);
    const remainingSeconds = seconds % 60;
    return `Temps restant : ${minutes} minute${minutes > 1 ? "s" : ""} et ${remainingSeconds} seconde${remainingSeconds > 1 ? "s" : ""}`;
  };

  if (examLoading) {
    return (
      <div className="min-h-screen flex items-center justify-center">
        <div className="text-center">
          <div className="animate-spin w-8 h-8 border-4 border-brand border-t-transparent rounded-full mx-auto mb-3" />
          <p className="text-slate-500">Chargement de l'examen...</p>
        </div>
      </div>
    );
  }

  if (showInstructions && exam) {
    return (
      <ExamInstructions
        exam={exam}
        agreedToRules={agreedToRules}
        onAgreedChange={setAgreedToRules}
        onStart={() => {
          setShowInstructions(false);
          startMutation.mutate();
        }}
      />
    );
  }

  if (!exam) {
    return (
      <div className="min-h-screen flex items-center justify-center">
        <p className="text-slate-500">Redirection...</p>
      </div>
    );
  }

  const activePart = parts[currentPartIndex];
  const totalParts = parts.length;
  const progressValue = totalParts <= 1 ? 100 : (currentPartIndex / (totalParts - 1)) * 100;

  const partSummaries = parts.map((part) => {
    const keys = partAnswerKeys(part);
    const answered = keys.filter((key) => (answers[key] || "").trim()).length;
    return { part, keys, answered, total: keys.length };
  });
  const answeredCount = partSummaries.reduce((sum, p) => sum + p.answered, 0);
  const expectedAnswers = partSummaries.reduce((sum, p) => sum + p.total, 0);
  const unansweredCount = Math.max(0, expectedAnswers - answeredCount);

  // Règles de complétude partagées avec le serveur : tant qu'une question
  // obligatoire est sans réponse, la soumission est interdite des deux côtés.
  const missingRequired = findMissingRequired(
    parts as unknown as CompletenessPart[],
    answers,
  );
  const missingByPart = new Map<number, typeof missingRequired>();
  for (const m of missingRequired) {
    const list = missingByPart.get(m.partIndex) ?? [];
    list.push(m);
    missingByPart.set(m.partIndex, list);
  }
  const missingPoints = missingRequiredPoints(missingRequired);
  const canConfirm = missingRequired.length === 0 && !isSubmitting;

  const saveLabel =
    saveState === "saving"
      ? "Sauvegarde en cours…"
      : saveState === "saved"
        ? `Sauvegardé${lastSaved ? ` à ${lastSaved}` : ""}`
        : saveState === "offline"
          ? "Hors ligne — réponses conservées sur cet appareil"
          : saveState === "error"
            ? "Erreur de sauvegarde — vos réponses restent conservées localement"
            : "Sauvegarde automatique";

  return (
    <div className="min-h-screen bg-slate-50">
      <div aria-live="assertive" aria-atomic="true" className="sr-only">
        {announcement}
      </div>
      <header className="bg-white border-b shadow-sm sticky top-0 z-10">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 py-3 sm:py-4 flex flex-col sm:flex-row gap-4 sm:items-center justify-between">
          <div className="flex items-center gap-2 sm:gap-3">
            <div className="shrink-0 w-8 h-8 sm:w-10 sm:h-10 rounded-lg flex items-center justify-center bg-brand">
              <BookOpen className="w-4 h-4 sm:w-5 sm:h-5 text-white" />
            </div>
            <div className="min-w-0">
              <h1 className="font-bold text-slate-800 text-sm sm:text-base truncate">{exam.name}</h1>
              <p className="text-xs sm:text-xs text-slate-500">
                Partie {Math.min(currentPartIndex + 1, Math.max(totalParts, 1))} sur {totalParts}
              </p>
            </div>
          </div>
          <div className="flex items-center justify-between sm:justify-end gap-3 sm:gap-4 border-t sm:border-t-0 pt-3 sm:pt-0">
            <div
              role="timer"
              aria-label={accessibleTime(timeRemaining)}
              aria-live="off"
              className={`flex items-center gap-1.5 sm:gap-2 px-3 sm:px-4 py-1.5 sm:py-2 rounded-lg ${timeRemaining < 300 ? "bg-red-100 text-red-700" : "bg-slate-100 text-slate-700"}`}
            >
              <Clock className={`w-4 h-4 sm:w-5 sm:h-5 ${timeRemaining < 300 ? "animate-pulse" : ""}`} aria-hidden="true" />
              <span className="font-mono font-bold text-sm sm:text-lg" aria-hidden="true">{formatTime(timeRemaining)}</span>
            </div>
            <Button
              variant="outline"
              size="sm"
              onClick={requestSubmitConfirmation}
              disabled={isSubmitting}
              className="gap-2 text-xs sm:text-sm h-11 sm:h-10 px-4"
            >
              <Save className="w-4 h-4" aria-hidden="true" />
              {isSubmitting ? "Soumission…" : "Soumettre"}
            </Button>
          </div>
        </div>
        <div className="max-w-7xl mx-auto px-4 sm:px-6 py-2">
          <Progress value={progressValue} className="h-2" />
        </div>
      </header>

      <div className="max-w-7xl mx-auto px-4 sm:px-6 py-2 text-xs" role="status">
        {saveState === "offline" && <WifiOff className="inline w-3 h-3 mr-1" aria-hidden="true" />}
        {saveLabel}
        {(saveState === "error" || saveState === "offline") && (
          <Button variant="link" size="sm" className="h-auto p-0 ml-1" onClick={persistDraft}>
            <RefreshCw className="w-3 h-3 mr-1" aria-hidden="true" />
            Réessayer
          </Button>
        )}
      </div>

      <main className="max-w-7xl mx-auto px-4 sm:px-6 py-6 sm:py-8">
        {!activePart ? (
          <Card className="p-6 bg-white shadow-sm">
            <p className="text-slate-600">Aucune partie disponible pour cet examen.</p>
          </Card>
        ) : (
          <Card className="p-6 bg-white shadow-sm">
            <div className="flex items-center gap-2 mb-6">
              <div className="w-10 h-10 rounded-lg bg-slate-100 flex items-center justify-center">
                {isCaseStudyPart(activePart) ? (
                  <BookOpen className="w-5 h-5 text-amber-600" />
                ) : activePart.type === "QCM" ? (
                  <FileText className="w-5 h-5 text-blue-600" />
                ) : (
                  <PenTool className="w-5 h-5 text-slate-600" />
                )}
              </div>
              <div>
                <h2 className="text-xl font-bold text-slate-800">
                  Partie {currentPartIndex + 1} - {isCaseStudyPart(activePart) ? "Étude de cas" : activePart.type === "QCM" ? "QCM" : "Questions ouvertes"}
                </h2>
                <p className="text-sm text-slate-500">
                  {activePart.title} • {activePart.questions.length} question{activePart.questions.length > 1 ? "s" : ""} • {activePart.points} points
                </p>
              </div>
            </div>

            {activePart.scenario && !isCaseStudyPart(activePart) && (
              <Alert className="bg-slate-50 border-slate-200 mb-6">
                <BookOpen className="w-4 h-4 text-slate-600" />
                <AlertTitle className="text-slate-800">Contexte</AlertTitle>
                <AlertDescription className="text-slate-700 text-sm whitespace-pre-wrap">
                  {activePart.scenario}
                </AlertDescription>
              </Alert>
            )}

            {isCaseStudyPart(activePart) ? (
              <>
                <CaseStudyPart
                  part={activePart}
                  answers={answers}
                  showSubject={!!showCaseSubject[activePart.id]}
                  onShowSubject={() => setShowCaseSubject((s) => ({ ...s, [activePart.id]: true }))}
                  onAnswerChange={handleAnswerChange}
                />
                <PartNavigation
                  currentPartIndex={currentPartIndex}
                  totalParts={totalParts}
                  isSubmitting={isSubmitting}
                  onPrev={() => setCurrentPartIndex((i) => Math.max(0, i - 1))}
                  onNext={() => setCurrentPartIndex((i) => Math.min(totalParts - 1, i + 1))}
                  onSubmit={requestSubmitConfirmation}
                />
              </>
            ) : usesQcmRenderer(activePart) ? (
              <QcmQuestions
                questions={activePart.questions}
                answers={answers}
                onAnswerChange={handleAnswerChange}
                onNextPart={() => setCurrentPartIndex((i) => Math.min(totalParts - 1, i + 1))}
                onSubmit={requestSubmitConfirmation}
                isLastPart={currentPartIndex >= totalParts - 1}
                isSubmitting={isSubmitting}
                focusQuestionId={focusQuestion}
              />
            ) : (
              <>
                {isOpenPartType(activePart.type) ? (
                  <OpenQuestions
                    part={activePart}
                    answers={answers}
                    onAnswerChange={handleAnswerChange}
                  />
                ) : (
                  <div className="space-y-6">
                    {activePart.questions.map((question, idx) => (
                      <QuestionField
                        key={question.id}
                        question={question}
                        index={idx}
                        value={answers[question.id] || ""}
                        onChange={(value) => handleAnswerChange(question.id, value)}
                      />
                    ))}
                  </div>
                )}
                <PartNavigation
                  currentPartIndex={currentPartIndex}
                  totalParts={totalParts}
                  isSubmitting={isSubmitting}
                  onPrev={() => setCurrentPartIndex((i) => Math.max(0, i - 1))}
                  onNext={() => setCurrentPartIndex((i) => Math.min(totalParts - 1, i + 1))}
                  onSubmit={requestSubmitConfirmation}
                />
              </>
            )}
          </Card>
        )}
      </main>

      <AlertDialog open={showSubmitDialog} onOpenChange={setShowSubmitDialog}>
        <AlertDialogContent className="max-h-[90dvh] overflow-y-auto">
          <AlertDialogHeader>
            <AlertDialogTitle>Résumé de votre examen</AlertDialogTitle>
            <AlertDialogDescription>
              {missingRequired.length > 0
                ? "Des questions obligatoires sont sans réponse : complétez-les pour soumettre. Vos réponses déjà saisies sont conservées."
                : "Vérifiez vos réponses avant la soumission. Cette action est définitive."}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <div className="rounded-md border p-4 text-sm">
            <p><strong>{answeredCount} / {expectedAnswers}</strong> réponses renseignées</p>
            <ul className="mt-3 space-y-2 text-slate-600" aria-label="Détail des réponses">
              {partSummaries.map(({ part, answered, total }, partIndex) => {
                const missing = missingByPart.get(partIndex) ?? [];
                return (
                  <li key={part.id} className="flex flex-wrap items-center gap-2">
                    <span>
                      {part.title} : {answered} / {total}
                      {missing.length === 0 && total > 0 && (
                        <span className="ml-2 rounded-full bg-emerald-100 px-2 py-0.5 text-xs font-bold text-emerald-700">
                          Complète
                        </span>
                      )}
                      {missing.length > 0 && (
                        <span className="ml-2 rounded-full bg-rose-100 px-2 py-0.5 text-xs font-bold text-rose-700">
                          {missing.length} obligatoire{missing.length > 1 ? "s" : ""} manquante{missing.length > 1 ? "s" : ""}
                        </span>
                      )}
                    </span>
                    {missing.length > 0 && (
                      <span className="flex flex-wrap gap-1" role="group" aria-label={`Questions manquantes de ${part.title}`}>
                        {missing.map((m) => (
                          <Button
                            key={m.key}
                            type="button"
                            variant="outline"
                            size="sm"
                            className="h-9 min-h-[36px] px-2.5 text-xs font-bold"
                            onClick={() => jumpToQuestion(m.partIndex, m.questionId ?? m.key)}
                            aria-label={`Revenir à la question ${m.number} de ${part.title}${m.points ? `, ${m.points} points en jeu` : ""}`}
                          >
                            Q{m.number} — Revoir
                          </Button>
                        ))}
                      </span>
                    )}
                  </li>
                );
              })}
            </ul>
            {missingRequired.length > 0 ? (
              <p className="mt-3 rounded-xl bg-rose-50 p-3 text-sm font-medium text-rose-800" role="alert">
                Soumission bloquée : {missingRequired.length} réponse{missingRequired.length > 1 ? "s" : ""} obligatoire{missingRequired.length > 1 ? "s" : ""} manquante{missingRequired.length > 1 ? "s" : ""}
                {missingPoints > 0 ? ` (${missingPoints} point${missingPoints > 1 ? "s" : ""} non tenté${missingPoints > 1 ? "s" : ""})` : ""}.
                Revenez aux questions ci-dessus — aucune réponse saisie n'est perdue.
              </p>
            ) : (
              unansweredCount > 0 && (
                <p className="mt-3 text-amber-700">
                  {unansweredCount} réponse{unansweredCount > 1 ? "s" : ""} facultative{unansweredCount > 1 ? "s" : ""} sans contenu : elle{unansweredCount > 1 ? "s" : ""} sera notée{unansweredCount > 1 ? "s" : ""} 0. Vous pouvez soumettre.
                </p>
              )
            )}
            <p className="mt-3 text-slate-500">Vos réponses sont conservées jusqu’à la confirmation.</p>
          </div>
          <AlertDialogFooter className="flex-col-reverse sm:flex-row gap-2">
            <AlertDialogCancel className="min-h-11">Continuer l’examen</AlertDialogCancel>
            <AlertDialogAction
              onClick={(event) => {
                event.preventDefault();
                handleSubmit();
              }}
              disabled={!canConfirm}
              aria-disabled={!canConfirm}
              title={missingRequired.length > 0 ? "Complétez les questions obligatoires pour activer la soumission" : "Soumettre définitivement"}
            >
              Confirmer la soumission
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}

function QuestionField({
  question,
  index,
  value,
  onChange,
}: {
  question: Question;
  index: number;
  value: string;
  onChange: (value: string) => void;
}) {
  // Garde absolue : même si des options historiques sont restées attachées à
  // une question OPEN, elle est rendue comme question rédactionnelle, jamais
  // comme QCM (#478).
  if (question.type === "OPEN") {
    const view: OpenQuestionView = {
      id: question.id,
      text: question.text,
      number: index + 1,
      order: question.order ?? index + 1,
      isRequired: question.isRequired !== false,
    };
    return <OpenQuestionField question={view} value={value} onChange={onChange} />;
  }

  if (isQcmQuestion(question)) {
    return (
      <fieldset id={`q-${question.id}`} tabIndex={-1} className="p-4 bg-slate-50 rounded-lg border border-slate-200 focus-visible:outline-2 focus-visible:outline-brand scroll-mt-24">
        <legend className="text-base font-medium text-slate-800 mb-4">
          <span className="font-semibold mr-2">Q{index + 1}.</span>
          {question.text}
          <RequiredMark required={question.isRequired} />
        </legend>
        <RadioGroup value={value} onValueChange={onChange} className="space-y-3">
          {question.options?.map((option: QuestionOption, idx: number) => (
            <div
              key={option.id}
              className="flex items-center space-x-3 p-4 border border-slate-200 rounded-lg hover:bg-slate-50 transition-colors cursor-pointer"
              onClick={() => onChange(option.id)}
            >
              <RadioGroupItem value={option.id} id={`question-${question.id}-option-${option.id}`} />
              <Label htmlFor={`question-${question.id}-option-${option.id}`} className="flex-1 cursor-pointer text-sm text-slate-700">
                <span className="font-semibold mr-2">{String.fromCharCode(65 + idx)}.</span>
                {option.text}
              </Label>
            </div>
          ))}
        </RadioGroup>
      </fieldset>
    );
  }

  return (
    <fieldset id={`q-${question.id}`} tabIndex={-1} className="p-4 bg-slate-50 rounded-lg border border-slate-200 focus-visible:outline-2 focus-visible:outline-brand scroll-mt-24">
      <legend className="text-sm font-semibold text-slate-700 mb-3">
        Question {index + 1}
        <RequiredMark required={question.isRequired} />
      </legend>
      <p className="text-base text-slate-800 mb-4">{question.text}</p>
      <label htmlFor={`answer-${question.id}`} className="sr-only">Votre réponse à la question {index + 1}</label>
      <Textarea
        id={`answer-${question.id}`}
        aria-describedby={`answer-help-${question.id}`}
        value={value}
        onChange={(e) => onChange(e.target.value)}
        placeholder="Rédigez votre réponse ici..."
        rows={5}
        className="resize-none"
        style={{ fontSize: "16px" }}
      />
      <p id={`answer-help-${question.id}`} className="text-xs text-slate-400 mt-2 text-right">
        {value.length} caractères
      </p>
    </fieldset>
  );
}

function CaseStudyPart({
  part,
  answers,
  showSubject,
  onShowSubject,
  onAnswerChange,
}: {
  part: ExamPart;
  answers: Record<string, string>;
  showSubject: boolean;
  onShowSubject: () => void;
  onAnswerChange: (questionId: string, value: string) => void;
}) {
  const usesLegacyKey = part.questions.length === 0;
  const answerKey = usesLegacyKey ? "part3" : part.questions[0]?.id;
  const answerValue = answerKey ? answers[answerKey] || "" : "";

  if (!showSubject) {
    return (
      <div className="text-center py-10 sm:py-16 px-2">
        <div className="w-16 h-16 sm:w-20 sm:h-20 rounded-full flex items-center justify-center mx-auto mb-4 bg-amber-500">
          <Eye className="w-8 h-8 sm:w-10 sm:h-10 text-white" />
        </div>
        <h3 className="text-lg sm:text-xl font-bold text-slate-800 mb-2">Prêt à découvrir le sujet ?</h3>
        <p className="text-sm text-slate-500 mb-6 max-w-sm mx-auto">
          Une fois le sujet affiché, vous rédigerez votre réponse directement dans la zone de texte. La sauvegarde est automatique.
        </p>
        <Button onClick={onShowSubject} size="lg" className="gap-2 w-full sm:w-auto h-12 sm:h-11 text-base sm:text-sm bg-amber-600">
          <Eye className="w-5 h-5" />
          Découvrir le sujet
        </Button>
      </div>
    );
  }

  return (
    <div className="space-y-4">
      <details open className="group rounded-xl border border-slate-200 overflow-hidden">
        <summary className="cursor-pointer flex items-center justify-between p-3 sm:p-4 bg-slate-50 select-none list-none">
          <span className="flex items-center gap-2 font-bold text-slate-700 text-xs">
            <BookOpen className="w-4 h-4 text-amber-600" />
            Énoncé du sujet
          </span>
          <ChevronRight className="w-4 h-4 text-slate-400 transition-transform group-open:rotate-90" />
        </summary>
        <div className="p-3 sm:p-4 bg-white border-t border-slate-100 space-y-3">
          <p className="text-sm sm:text-base text-slate-700 whitespace-pre-wrap leading-relaxed">{part.scenario || "Sujet non disponible"}</p>
          {part.questions.length > 0 && (
            <div className="space-y-2 pt-2 border-t border-slate-100">
              <p className="text-xs font-bold text-slate-500 flex items-center gap-1"><FileText className="w-3 h-3" /> Questions</p>
              {part.questions.map((q, idx) => (
                <div key={q.id} className="p-3 bg-blue-50 rounded-lg">
                  <p className="font-bold text-blue-900 text-xs mb-1">Q{idx + 1}</p>
                  <p className="text-slate-700 text-sm">{q.text}</p>
                </div>
              ))}
            </div>
          )}
        </div>
      </details>

      {usesLegacyKey ? (
        <fieldset className="space-y-2" id={`q-part3`} tabIndex={-1}>
          <legend className="sr-only">Composition de l’étude de cas</legend>
          <Label htmlFor={`case-${part.id}`} className="text-sm font-semibold text-slate-700">
            Votre réponse : <RequiredMark required />
          </Label>
          <Textarea
            id={`case-${part.id}`}
            value={answerValue}
            onChange={(e) => answerKey && onAnswerChange(answerKey, e.target.value)}
            placeholder="Rédigez votre composition ici. Structurez votre réponse en paragraphes..."
            className="resize-y leading-relaxed p-3 sm:p-4 min-h-[55dvh] sm:min-h-[50vh]"
            style={{ fontSize: "16px" }}
          />
          <p className="text-xs text-slate-400 mt-2 text-right">{answerValue.length} caractères</p>
        </fieldset>
      ) : (
        <div className="space-y-6">
          {part.questions.map((question, idx) => (
            <QuestionField
              key={question.id}
              question={question}
              index={idx}
              value={answers[question.id] || ""}
              onChange={(value) => onAnswerChange(question.id, value)}
            />
          ))}
        </div>
      )}
    </div>
  );
}

function QcmQuestions({
  questions,
  answers,
  onAnswerChange,
  onNextPart,
  onSubmit,
  isLastPart,
  isSubmitting,
  focusQuestionId,
}: {
  questions: Question[];
  answers: Record<string, string>;
  onAnswerChange: (questionId: string, value: string) => void;
  onNextPart: () => void;
  onSubmit: () => void;
  isLastPart: boolean;
  isSubmitting: boolean;
  focusQuestionId?: string | null;
}) {
  const [currentQuestion, setCurrentQuestion] = useState(0);
  // Retour direct depuis le résumé : afficher la question manquante.
  useEffect(() => {
    if (!focusQuestionId) return;
    const idx = questions.findIndex((q) => q.id === focusQuestionId);
    if (idx >= 0) setCurrentQuestion(idx);
  }, [focusQuestionId, questions]);
  const question = questions[currentQuestion];
  if (!question) return null;

  return (
    <div className="space-y-6">
      <div className="flex items-center justify-between">
        <p className="text-sm font-medium text-slate-700">
          Question {currentQuestion + 1} sur {questions.length}
        </p>
        <Badge variant="outline">
          {questions.length > 0 ? Math.round((currentQuestion / questions.length) * 100) : 0}% complété
        </Badge>
      </div>

      <QuestionField
        question={question}
        index={currentQuestion}
        value={answers[question.id] || ""}
        onChange={(value) => onAnswerChange(question.id, value)}
      />

      <div className="flex flex-col sm:flex-row items-stretch sm:items-center justify-between gap-3 pt-4 border-t">
        <Button
          variant="outline"
          onClick={() => setCurrentQuestion((prev) => Math.max(0, prev - 1))}
          disabled={currentQuestion === 0}
          className="gap-2 text-sm h-10"
        >
          <ChevronLeft className="w-4 h-4" />
          Précédent
        </Button>

        {currentQuestion < questions.length - 1 ? (
          <Button
            onClick={() => setCurrentQuestion((prev) => prev + 1)}
            className="gap-2 text-sm h-10"
          >
            Suivant
            <ChevronRight className="w-4 h-4" />
          </Button>
        ) : isLastPart ? (
          <Button
            onClick={onSubmit}
            disabled={isSubmitting}
            className="gap-2 shadow-lg shadow-emerald-200 text-sm h-10 bg-emerald-600"
          >
            <CheckCircle className="w-4 h-4" />
            {isSubmitting ? "Soumission…" : "Terminer l'examen"}
          </Button>
        ) : (
          <Button onClick={onNextPart} className="gap-2 text-sm h-10 bg-brand">
            Partie suivante
            <ChevronRight className="w-4 h-4" />
          </Button>
        )}
      </div>
    </div>
  );
}

function PartNavigation({
  currentPartIndex,
  totalParts,
  isSubmitting,
  onPrev,
  onNext,
  onSubmit,
}: {
  currentPartIndex: number;
  totalParts: number;
  isSubmitting: boolean;
  onPrev: () => void;
  onNext: () => void;
  onSubmit: () => void;
}) {
  return (
    <div className="flex flex-col sm:flex-row items-stretch sm:items-center justify-between gap-3 pt-6 mt-6 border-t">
      <Button
        variant="outline"
        onClick={onPrev}
        disabled={currentPartIndex === 0}
        className="gap-2 text-sm h-10"
      >
        <ChevronLeft className="w-4 h-4" />
        Partie précédente
      </Button>

      {currentPartIndex < totalParts - 1 ? (
        <Button onClick={onNext} className="gap-2 text-sm h-10 bg-brand">
          Partie suivante
          <ChevronRight className="w-4 h-4" />
        </Button>
      ) : (
        <Button
          onClick={onSubmit}
          disabled={isSubmitting}
          className="gap-2 shadow-lg shadow-emerald-200 text-sm h-10 bg-emerald-600"
        >
          <CheckCircle className="w-4 h-4" />
          {isSubmitting ? "Soumission…" : "Terminer l'examen"}
        </Button>
      )}
    </div>
  );
}
