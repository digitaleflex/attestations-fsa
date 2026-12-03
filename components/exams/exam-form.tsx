"use client";

import React, { useState } from "react";
import { Card } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import {
  ChevronRight,
  ChevronLeft,
  CheckCircle2,
  Layout,
  ListTodo,
  MessageSquare,
  BookOpen,
  Save,
  ShieldCheck,
} from "lucide-react";
import { toast } from "sonner";
import { useRouter } from "next/navigation";
import { ExamFormData, DEFAULT_PARTS, Part } from "./types";
import {
  APP_TIMEZONE_SHORT,
  formatAppDateTime,
  fromAppWallClock,
} from "@/lib/exams/schedule-ui";
import { apiFetch } from "@/lib/api-client";
import { StepGeneral } from "./form-steps/step-general";
import { StepPartBuilder } from "./form-steps/step-part-builder";
import { StepSummary } from "./form-steps/step-summary";

export function ExamForm({ initialData }: { initialData?: Partial<ExamFormData> & { id?: string } }) {
  const router = useRouter();
  const [step, setStep] = useState(0);
  const [saving, setSaving] = useState(false);
  const [stepError, setStepError] = useState<string | null>(null);
  const [lastSaved, setLastSaved] = useState<string | null>(null);
  const [formData, setFormData] = useState<ExamFormData>({
    title: initialData?.title || "",
    description: initialData?.description || "",
    status: initialData?.status || "DRAFT",
    scheduledAt: initialData?.scheduledAt || "",
    // Repli : le jour d'ouverture suit la date d'épreuve tant que l'admin ne
    // l'a pas choisi. Le serveur fait de même pour les examens existants dont
    // `opensOn` est nul.
    opensOn:
      initialData?.opensOn ||
      initialData?.scheduledAt?.split("T")[0] ||
      "",
    session: initialData?.session || "",
    duration: initialData?.duration ?? 3600,
    passingScore: initialData?.passingScore ?? 65,
    randomizeQuestions: initialData?.randomizeQuestions ?? false,
    showResults: initialData?.showResults ?? false,
    internshipEnabled: initialData?.internshipEnabled ?? false,
    part1AutoGrade: initialData?.part1AutoGrade ?? true,
    parts: initialData?.parts || DEFAULT_PARTS,
    formationId: initialData?.formationId || "",
    type: initialData?.type || "OFFICIAL",
  });

  // Le nombre de parties est variable (ex. épreuve Tilapia : 4 parties OPEN).
  // Le stepper et la validation suivent LES parties réelles, pas un plateau
  // figé à 3 — sinon la partie D n'est ni visible ni validable.
  const partCount = formData.parts.length;
  const steps = [
    { label: "Informations", icon: Layout },
    ...formData.parts.map((part, index) => ({
      label: `Partie ${index + 1}: ${part.title}`,
      icon: part.type === "QCM" ? ListTodo : part.type === "CASE_STUDY" ? BookOpen : MessageSquare,
    })),
    { label: "Récapitulatif", icon: Save },
  ];

  // AUTO-SAVE LOGIC
  const STORAGE_KEY = "fsa_exam_draft";

  // Load draft on mount (only for new exams)
  React.useEffect(() => {
    if (!initialData) {
      const saved = localStorage.getItem(STORAGE_KEY);
      if (saved) {
        try {
          const parsed = JSON.parse(saved);
          setFormData(parsed);
          toast.info("Brouillon d'examen restauré automatiquement", {
            action: {
              label: "Effacer",
              onClick: () => {
                localStorage.removeItem(STORAGE_KEY);
                window.location.reload();
              }
            }
          });
        } catch (e) {
          console.error("Failed to parse draft", e);
        }
      }
    }
  }, [initialData]);

  // Save to localStorage whenever formData changes
  React.useEffect(() => {
    if (!initialData) {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(formData));
      setLastSaved(new Date().toLocaleTimeString("fr-FR", { hour: '2-digit', minute: '2-digit', second: '2-digit' }));
    }
  }, [formData, initialData]);

  // Un examen programmé porte deux dates : son ouverture (jour J) et son heure
  // de démarrage. Les deux sont obligatoires, et le démarrage ne peut pas
  // précéder l'ouverture — sinon le candidat verrait une épreuve qu'il ne peut
  // pas ouvrir, sans explication.
  const scheduleError = (() => {
    if (formData.status !== "SCHEDULED") return null;
    if (!formData.scheduledAt) {
      return "La date et l'heure de programmation sont requises pour un examen programmé.";
    }
    if (!formData.opensOn) {
      return "Le jour d'ouverture est requis pour un examen programmé.";
    }
    const startInstant = fromAppWallClock(formData.scheduledAt);
    const openInstant = fromAppWallClock(`${formData.opensOn}T00:00`);
    if (!startInstant || !openInstant) {
      return "La date d'ouverture ou l'heure de programmation est illisible.";
    }
    if (startInstant.getTime() < openInstant.getTime()) {
      return `L'heure de démarrage doit être postérieure à l'ouverture (${formatAppDateTime(
        openInstant,
      )}, ${APP_TIMEZONE_SHORT}).`;
    }
    return null;
  })();
  const scheduleInvalid = scheduleError !== null;
  const scheduleErrorMessage = scheduleError ?? "";

  const validateStep = (stepToValidate: number): string | null => {
    if (stepToValidate === 0) {
      if (!formData.title.trim()) return "Le titre de l'examen est requis.";
      if (!formData.formationId) return "Sélectionnez une formation.";
      if (!formData.duration || formData.duration <= 0) return "La durée totale doit être supérieure à zéro.";
      if (scheduleInvalid) return scheduleErrorMessage;
    }

    if (stepToValidate >= 1 && stepToValidate <= partCount) {
      const part = formData.parts[stepToValidate - 1];
      if (!part) return "Cette partie est introuvable.";
      if (part.duration <= 0) return `La durée de « ${part.title} » doit être supérieure à zéro.`;
      if (part.questions.length === 0) return `Ajoutez au moins une question à « ${part.title} ».`;
      if (part.questions.some((question) => !question.text.trim() || question.points <= 0)) {
        return `Renseignez le texte et les points de chaque question de « ${part.title} ».`;
      }
      if (part.questions.some((question) => question.type !== "OPEN" && (
        !question.options?.length || question.options.some((option) => !option.text.trim()) ||
        !question.options.some((option) => option.isCorrect)
      ))) {
        return `Renseignez les options et la bonne réponse de « ${part.title} ».`;
      }
      if (part.type === "CASE_STUDY" && !part.scenario?.trim()) {
        return `Renseignez le scénario de « ${part.title} ».`;
      }
    }
    return null;
  };

  const canNavigateTo = (target: number) => {
    if (target < 0 || target >= steps.length || target > step + 1) return false;
    if (target <= step) return true;
    for (let index = 0; index < step; index++) {
      if (validateStep(index)) return false;
    }
    return !validateStep(step);
  };

  const navigateToStep = (target: number) => {
    if (target === step) {
      setStepError(null);
      return;
    }
    const error = target > step ? validateStep(step) : null;
    if (error) {
      setStepError(error);
      toast.error(error);
      return;
    }
    if (canNavigateTo(target)) {
      setStepError(null);
      setStep(target);
    }
  };

  const handleNext = () => {
    const error = validateStep(step);
    if (error) {
      setStepError(error);
      toast.error(error);
      return;
    }
    setStepError(null);
    setStep((s) => Math.min(s + 1, steps.length - 1));
  };
  const handlePrev = () => setStep((s) => Math.max(s - 1, 0));

  const updateFormData = (updates: Partial<ExamFormData>) => {
    setFormData((prev) => ({ ...prev, ...updates }));
  };

  const updatePart = (index: number, updates: Partial<Part>) => {
    const newParts = [...formData.parts];
    newParts[index] = { ...newParts[index], ...updates };
    setFormData({ ...formData, parts: newParts });
  };

  const handleSubmit = async () => {
    // 0 = étape « Informations » (titre, formation, planning), puis les parties.
    for (let index = 0; index <= partCount; index++) {
      const error = validateStep(index);
      if (error) {
        setStepError(error);
        toast.error(error);
        setStep(index);
        return;
      }
    }
    setSaving(true);
    try {
      // Use admin API endpoint
      const url = initialData
        ? `/api/admin/exams/${initialData.id}`
        : "/api/admin/exams";
      const method = initialData ? "PATCH" : "POST";

      // Build the parts array from formData
      const partsData = formData.parts
        .filter((p) => p.enabled)
        .map((p, i) => ({
          title: p.title,
          type: p.type,
          duration: p.duration,
          points: p.points,
          order: i + 1,
          enabled: p.enabled,
          scenario: p.scenario || "",
          mode: p.mode || "digital",
          questions: p.questions.map((q, qIdx) => ({
            text: q.text,
            type: q.type,
            points: q.points,
            order: qIdx + 1,
            isRequired: q.isRequired !== false,
            modelAnswer: q.modelAnswer || undefined,
            gradingNotes: q.gradingNotes || undefined,
            options: q.options?.map((o) => ({
              text: o.text,
              isCorrect: o.isCorrect,
              feedback: o.feedback || "",
            })),
          })),
        }));

      await apiFetch(
        url,
        {
        method,
        body: JSON.stringify({
          name: formData.title,
          title: formData.title,
          description: formData.description,
          status: formData.status,
          type: formData.type || "OFFICIAL",
          // #126 — convertir en ISO UTC côté navigateur : le serveur stocke
          // l'instant exact, plus d'interprétation dans le fuseau du serveur.
          // Heures saisies en Africa/Porto-Novo, envoyées en UTC : c'est le
          // navigateur qui décide du décalage, jamais la machine du serveur.
          scheduledAt: formData.scheduledAt
            ? fromAppWallClock(formData.scheduledAt)?.toISOString()
            : undefined,
          // Minuit du jour d'ouverture, interprété dans le fuseau de
          // l'application — pas le minuit UTC, qui serait la veille.
          opensOn: formData.opensOn
            ? fromAppWallClock(`${formData.opensOn}T00:00`)?.toISOString()
            : undefined,
          formationId: formData.formationId,
          session: formData.session,
          duration: formData.duration,
          passingScore: formData.passingScore,
          randomizeQuestions: formData.randomizeQuestions,
          showResults: formData.showResults,
          internshipEnabled: formData.internshipEnabled,
          part1AutoGrade: formData.part1AutoGrade !== false,
          parts: partsData,
        }),
        },
        false,
      );

      // Clear draft on success
      localStorage.removeItem(STORAGE_KEY);

      toast.success(initialData ? "Examen modifié !" : "Examen créé !");
      router.push("/admin/exams");
    } catch (err: unknown) {
      toast.error(err instanceof Error ? err.message : "Erreur inconnue");
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="space-y-8 max-w-4xl mx-auto">
      {/* Stepper */}
      <nav aria-label="Étapes de construction de l'examen" className="overflow-x-auto">
        <ol className="flex min-w-max items-center justify-between px-4">
        {steps.map((s, i) => {
          const Icon = s.icon;
          const isActive = step === i;
          const isDone = step > i;
          return (
            <React.Fragment key={s.label}>
              <button
                type="button"
                className="flex flex-col items-center gap-2 group cursor-pointer rounded-lg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
                onClick={() => navigateToStep(i)}
                disabled={i > step && !canNavigateTo(i)}
                aria-current={isActive ? "step" : undefined}
                aria-describedby={stepError && isActive ? "exam-step-error" : undefined}
                aria-label={`Étape ${i + 1} sur ${steps.length} : ${s.label}`}
              >
                <div
                  className={`w-10 h-10 rounded-full flex items-center justify-center border-2 transition-all duration-300 ${
                    isActive
                      ? "border-primary bg-primary text-white scale-110 shadow-lg"
                      : isDone
                        ? "border-emerald-500 bg-emerald-50 dark:bg-emerald-950 text-emerald-500"
                        : "border-slate-200 dark:border-slate-700 text-slate-400"
                  }`}
                >
                  {isDone ? (
                    <CheckCircle2 className="w-6 h-6" />
                  ) : (
                    <Icon className="w-5 h-5" />
                  )}
                </div>
                <span
                  className={`text-xs font-bold hidden sm:block ${
                    isActive
                      ? "text-primary"
                      : isDone
                        ? "text-emerald-500"
                        : "text-slate-400"
                  }`}
                >
                  {s.label}
                </span>
              </button>
              {i < steps.length - 1 && (
                <div
                  className={`flex-1 h-[2px] mx-1 sm:mx-4 transition-colors duration-300 ${step > i ? "bg-emerald-500" : "bg-slate-200"}`}
                />
              )}
            </React.Fragment>
          );
        })}
        </ol>
      </nav>

      {stepError && (
        <p id="exam-step-error" role="alert" className="text-sm font-semibold text-rose-600">
          {stepError}
        </p>
      )}

      {/* AUTO-SAVE INDICATOR */}
      {!initialData && (
        <div className="flex justify-center -mb-4">
          <div className="flex items-center gap-2 px-3 py-1 bg-emerald-50 dark:bg-emerald-950 border border-emerald-100 rounded-full shadow-sm animate-in fade-in zoom-in duration-500">
            <div className="relative flex h-2 w-2">
              <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-emerald-400 opacity-75"></span>
              <span className="relative inline-flex rounded-full h-2 w-2 bg-emerald-500"></span>
            </div>
            <span className="text-xs font-bold text-emerald-700 tracking-tight flex items-center gap-1">
              <ShieldCheck className="w-3 h-3" />
              Sauvegarde auto active {lastSaved && `• ${lastSaved}`}
            </span>
          </div>
        </div>
      )}

      <Card className="p-4 sm:p-8 shadow-xl border-slate-100 dark:border-slate-800 animate-in fade-in slide-in-from-bottom-4 duration-500">
        {step === 0 && (
          <StepGeneral formData={formData} updateFormData={updateFormData} />
        )}

        {step >= 1 && step <= partCount && (
          <StepPartBuilder
            part={formData.parts[step - 1]}
            onUpdatePart={(updates) => updatePart(step - 1, updates)}
          />
        )}

        {step === partCount + 1 && (
          <StepSummary
            formData={formData}
            saving={saving}
            onSave={handleSubmit}
          />
        )}

        {/* Navigation Buttons */}
        {step < partCount + 1 && (
          <div className="flex flex-col-reverse sm:flex-row sm:items-center sm:justify-between gap-3 pt-8 border-t mt-8 bg-white dark:bg-slate-900 sticky bottom-0 pb-[env(safe-area-inset-bottom)]">
            <Button
              variant="ghost"
              onClick={handlePrev}
              disabled={step === 0}
              className="h-11 px-6 gap-2 w-full sm:w-auto"
            >
              <ChevronLeft className="w-4 h-4" /> Précédent
            </Button>
            <Button
              onClick={handleNext}
              className="h-11 px-8 gap-2 bg-slate-800 hover:bg-slate-900 w-full sm:w-auto"
            >
              Suivant <ChevronRight className="w-4 h-4" />
            </Button>
          </div>
        )}
      </Card>
    </div>
  );
}
