"use client";

import React, { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { useParams } from "next/navigation";
import { Card } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Loader2,
  ArrowLeft,
  Save,
  CheckCircle2,
  AlertTriangle,
  User,
  Eye,
} from "lucide-react";
import { toast } from "sonner";
import { apiFetch } from "@/lib/api-client";
import { PageHeader } from "@/components/admin/PageHeader";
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
import { formatDateTime } from "@/lib/admin/format";
import { STATUS_TONE_CLASSES, type StatusMeta } from "@/lib/admin/status";
import { cn } from "@/lib/utils";

interface QuestionOption {
  id: string;
  text: string;
  isCorrect: boolean;
  feedback?: string | null;
}

interface Question {
  id: string;
  text: string;
  type: string;
  points: number;
  order: number;
  isRequired?: boolean;
  modelAnswer?: string | null;
  gradingNotes?: string | null;
  options: QuestionOption[];
}

interface ExamPart {
  id: string;
  title: string;
  type: string;
  points: number;
  order: number;
  scenario?: string | null;
  questions: Question[];
}

interface Exam {
  id: string;
  name: string;
  title: string;
  type: string;
  passingScore: number;
  showResults: boolean;
  internshipEnabled: boolean;
  totalPoints: number;
  part1Enabled: boolean;
  part1AutoGrade?: boolean | null;
  part2Enabled: boolean;
  part3Enabled: boolean;
  part1Points: number;
  part2Points: number;
  part3Points: number;
  parts: ExamPart[];
}

interface Submission {
  id: string;
  status: string;
  // Positionné par l'API admin après authentification : jamais exposé au candidat.
  canViewGradingKeys?: boolean;
  scorePart1: number;
  scorePart2: number | null;
  scorePart3: number | null;
  totalScore: number;
  finalScore: number;
  internshipScore: number;
  startedAt: string;
  submittedAt: string | null;
  gradedAt: string | null;
  resultsPublishedAt: string | null;
  answers: Record<string, unknown> | null;
  observations: string | null;
  candidate: {
    id: string;
    name: string | null;
    email: string;
    phone: string | null;
  };
  exam: Exam;
}

interface CorrectResponse {
  message?: string;
  success?: boolean;
  finalized?: boolean;
  passed?: boolean;
  attestationGenerated?: boolean;
  attestationError?: string;
  error?: string;
}

type AnswerState = "absent" | "empty" | "answered";

/**
 * Distingue une réponse jamais fournie, une réponse volontairement vide et
 * une réponse rédigée. Le texte est renvoyé INTÉGRALement : les paragraphes et
 * retours à ligne sont conservés tels quels par le `whitespace-pre-wrap`.
 */
function describeAnswer(
  value: unknown,
  question: Question,
): { state: AnswerState; text: string } {
  if (value === undefined || value === null) return { state: "absent", text: "" };
  if (typeof value === "string") {
    if (value.trim() === "") return { state: "empty", text: "" };
    return { state: "answered", text: value };
  }
  if (Array.isArray(value)) {
    const entries = value.filter(
      (item) => item !== null && item !== undefined && String(item).trim() !== "",
    );
    if (entries.length === 0) return { state: "empty", text: "" };
    const text = entries
      .map((item) => {
        const raw = String(item);
        // QCM : on affiche le libellé de l'option, pas son identifiant technique.
        return question.options.find((option) => option.id === raw)?.text ?? raw;
      })
      .join("\n");
    return { state: "answered", text };
  }
  if (typeof value === "object") {
    // Certains formulaires stockent la rédaction dans un objet ; on cherche
    // le champ texte plutôt que d'afficher « [object Object] ».
    const record = value as Record<string, unknown>;
    for (const key of ["text", "value", "content"]) {
      if (typeof record[key] === "string") {
        const nested = record[key] as string;
        return nested.trim() === ""
          ? { state: "empty", text: "" }
          : { state: "answered", text: nested };
      }
    }
    const serialized = JSON.stringify(value, null, 2);
    return serialized.trim() === ""
      ? { state: "empty", text: "" }
      : { state: "answered", text: serialized };
  }
  const text = String(value);
  return text.trim() === "" ? { state: "empty", text: "" } : { state: "answered", text };
}

function answerStateLabel(state: AnswerState, required: boolean): string {
  if (state === "answered") return "Réponse fournie";
  if (state === "empty") {
    return required ? "Réponse vide (obligatoire)" : "Réponse vide (facultative)";
  }
  return required ? "Réponse absente (obligatoire)" : "Réponse absente (facultative)";
}

// Pas de domaine « copie » dans lib/admin/status.ts : tons partagés, libellés locaux.
function statusBadge(status: string) {
  const meta: StatusMeta =
    status === "GRADED" || status === "COMPLETED"
      ? { label: "Corrigée", tone: "success" }
      : status === "PENDING_REVIEW"
        ? { label: "À corriger", tone: "warning" }
        : { label: status, tone: "neutral" };
  return (
    <span
      className={cn(
        "inline-flex items-center rounded-full border px-3 py-1 text-xs font-bold",
        STATUS_TONE_CLASSES[meta.tone],
      )}
    >
      {meta.label}
    </span>
  );
}

export default function AdminSubmissionDetailPage() {
  const params = useParams<{ id: string }>();
  const id = params?.id;

  const [submission, setSubmission] = useState<Submission | null>(null);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [publishing, setPublishing] = useState(false);

  const [part1Score, setPart1Score] = useState("");
  const [part2Score, setPart2Score] = useState("");
  const [part3Score, setPart3Score] = useState("");
  // Notes par partie RÉELLE (A, B, C, D…), clé = `order` de l'ExamPart.
  const [partScores, setPartScores] = useState<Record<string, string>>({});
  // Chaîne vide = sentinelle « non noté » : aucun 0 implicite dans le payload.
  const [internshipScore, setInternshipScore] = useState("");
  const [observations, setObservations] = useState("");
  const [confirmFinal, setConfirmFinal] = useState(false);

  const applyScores = useCallback((data: Submission) => {
    // Un brouillon legacy est repris depuis answers, sans écraser les notes
    // déjà validées dans les colonnes scorePartN.
    const draftLegacy =
      data.answers && typeof data.answers === "object"
        ? (data.answers as { _draftLegacyScores?: Record<string, number> })._draftLegacyScores
        : undefined;
    setPart1Score(
      draftLegacy?.part1Score != null
        ? String(draftLegacy.part1Score)
        : data.scorePart1 == null ? "" : String(data.scorePart1),
    );
    setPart2Score(
      draftLegacy?.part2Score != null
        ? String(draftLegacy.part2Score)
        : data.scorePart2 == null ? "" : String(data.scorePart2),
    );
    setPart3Score(
      draftLegacy?.part3Score != null
        ? String(draftLegacy.part3Score)
        : data.scorePart3 == null ? "" : String(data.scorePart3),
    );
    const stored =
      data.answers && typeof data.answers === "object"
        ? (data.answers as { _partScores?: Record<string, number> })._partScores
        : undefined;
    const qcmParts = (data.exam.parts ?? []).filter((p) => p.type === "QCM");
    const next: Record<string, string> = {};
    for (const part of data.exam.parts ?? []) {
      const key = String(part.order);
      const saved = stored?.[key];
      next[key] =
        saved !== undefined
          ? String(saved)
          : part.type === "QCM" && qcmParts.length === 1 && data.scorePart1 != null
            ? String(data.scorePart1)
            : "";
    }
    setPartScores(next);
    setInternshipScore(data.internshipScore == null ? "" : String(data.internshipScore));
    setObservations(data.observations ?? "");
  }, []);

  const fetchSubmission = useCallback(async () => {
    if (!id) return;
    setLoading(true);
    try {
      const data = await apiFetch<Submission>(`/api/admin/submissions/${id}`, {}, false);
      setSubmission(data);
      applyScores(data);
    } catch {
      toast.error("Impossible de charger la copie");
      setSubmission(null);
    } finally {
      setLoading(false);
    }
  }, [id, applyScores]);

  useEffect(() => {
    fetchSubmission();
  }, [fetchSubmission]);

  // `finalize=false` enregistre un brouillon : l'API garde les notes sans
  // passer la copie en GRADED. Le bouton principal valide (finalise) toujours.
  const submitCorrection = async (finalize: boolean) => {
    if (!id || !submission) return;
    setSaving(true);
    try {
      const payload: Record<string, unknown> = {
        observations: observations || null,
        finalize: finalize,
      };
      if (submission.exam.internshipEnabled && internshipScore !== "") {
        // Pas de `|| 0` : une note non saisie reste absente de la requête.
        payload.internshipScore = Number(internshipScore);
      }
      if (submission.exam.parts.length > 0) {
        // Examen à parties réelles (A–D) : on envoie une note PAR PARTIE.
        // L'API agrège par type dans scorePart1/2/3 (rétrocompatibilité).
        const byPart: Record<string, number> = {};
        for (const [order, value] of Object.entries(partScores)) {
          if (value !== "") byPart[order] = Number(value);
        }
        if (Object.keys(byPart).length > 0) payload.partScores = byPart;
      } else {
        // Examen legacy sans ExamPart : champs Partie 1/2/3.
        if (part1Score !== "") payload.part1Score = Number(part1Score);
        if (part2Score !== "") payload.part2Score = Number(part2Score);
        if (part3Score !== "") payload.part3Score = Number(part3Score);
      }

      const data = await apiFetch<CorrectResponse>(
        `/api/admin/submissions/${id}/correct`,
        { method: "POST", body: JSON.stringify(payload) },
        false,
      );

      if (data.finalized === false) {
        toast.success("Brouillon enregistré — la copie n'est pas encore validée.");
      } else if (data.attestationGenerated) {
        toast.success(
          "Correction enregistrée. Attestation générée."
        );
      } else if (data.attestationError) {
        toast.warning(`Correction enregistrée, mais attestation non générée : ${data.attestationError}`);
      } else {
        toast.success("Correction enregistrée avec succès.");
      }

      await fetchSubmission();
    } catch (err) {
      const message = err instanceof Error ? err.message : "Erreur inconnue";
      toast.error(message);
    } finally {
      setSaving(false);
    }
  };

  const handleCorrect = (e: React.FormEvent) => {
    e.preventDefault();
    setConfirmFinal(true);
  };

  const handlePublishNotes = async () => {
    if (!id || !submission) return;
    setPublishing(true);
    try {
      await apiFetch(
        `/api/admin/submissions/${id}/publish-notes`,
        { method: "POST" },
        false,
      );
      toast.success("Notes et corrigé publiés pour ce candidat.");
      await fetchSubmission();
    } catch (err) {
      const message = err instanceof Error ? err.message : "Erreur inconnue";
      toast.error(message);
    } finally {
      setPublishing(false);
    }
  };

  if (loading) {
    return (
      <div className="flex flex-col items-center justify-center p-20 text-slate-500 dark:text-slate-400">
        <Loader2 className="w-10 h-10 animate-spin mb-4" />
        <p className="font-bold">Chargement de la copie...</p>
      </div>
    );
  }

  if (!submission) {
    return (
      <div className="p-4 md:p-8 max-w-7xl mx-auto space-y-6">
        <Card className="p-16 text-center border-dashed border-2 border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900">
          <AlertTriangle className="w-12 h-12 text-slate-300 dark:text-slate-600 mx-auto mb-4" />
          <p className="text-slate-500 font-bold mb-6">Copie introuvable.</p>
          <Button asChild variant="outline" className="rounded-xl">
            <Link href="/admin/submissions">
              <ArrowLeft className="w-4 h-4 mr-2" />
              Retour aux copies
            </Link>
          </Button>
        </Card>
      </div>
    );
  }

  const { exam, candidate } = submission;
  const isCorrectedCopy =
    submission.status === "GRADED" || submission.status === "COMPLETED";
  const notesPublished =
    exam.showResults || submission.resultsPublishedAt !== null;
  // Le barème réel de chaque partie peut venir des ExamPart (somme) plutôt que
  // du champ récapitulatif (exams legacy / multi-parties). Une partie sans
  // barème reste saisissable manuellement : pas de `max=0` bloquant.
  const partMax = (type: string, fallback: number) => {
    const fromParts = exam.parts
      .filter((part) => part.type === type)
      .reduce((sum, part) => sum + (part.points || 0), 0);
    return fromParts > 0 ? fromParts : fallback;
  };
  const part1Max = partMax("QCM", exam.part1Points);
  const part2Max = partMax("OPEN", exam.part2Points);
  const part3Max = partMax("CASE_STUDY", exam.part3Points);
  const partHint = (max: number) =>
    max > 0 ? `Max ${max} pts` : "Sans barème défini — note libre";
  const maxScore =
    (exam.part1Enabled ? exam.part1Points : 0) +
      (exam.part2Enabled ? exam.part2Points : 0) +
      (exam.part3Enabled ? exam.part3Points : 0) || exam.totalPoints || 100;
  const answers = submission.answers ?? {};
  const storedPartScores =
    answers && typeof answers === "object"
      ? (answers as { _partScores?: Record<string, number> })._partScores
      : undefined;
  const scoredPartsCount = exam.parts.filter((part) => {
    const value = partScores[String(part.order)];
    return value !== undefined && value !== "";
  }).length;
  const canViewGradingKeys = submission.canViewGradingKeys !== false;

  return (
    <div className="p-4 md:p-8 max-w-7xl mx-auto space-y-6">
      <Button asChild variant="ghost" size="sm" className="-ml-3 text-slate-500 dark:text-slate-400">
        <Link href="/admin/submissions">
          <ArrowLeft className="w-4 h-4 mr-2" />
          Retour aux copies
        </Link>
      </Button>
      <PageHeader
        title={exam.name || exam.title}
        description={`${candidate.name || "Candidat"} · ${candidate.email}`}
        action={
          <div className="flex flex-wrap items-center gap-4">
            {isCorrectedCopy && !notesPublished && (
              <Button
                onClick={handlePublishNotes}
                disabled={publishing}
                className="gap-2 bg-brand hover:bg-brand-dark text-white font-bold rounded-xl min-h-11"
              >
                {publishing ? (
                  <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
                ) : (
                  <Eye className="h-4 w-4" aria-hidden="true" />
                )}
                Publier les notes
              </Button>
            )}
            {notesPublished && (
              <span className="inline-flex items-center gap-1.5 rounded-full border border-emerald-200 bg-emerald-50 px-3 py-1 text-xs font-bold text-emerald-700 dark:border-emerald-800 dark:bg-emerald-950 dark:text-emerald-300">
                <CheckCircle2 className="h-3.5 w-3.5" aria-hidden="true" />
                Notes publiées
              </span>
            )}
            {statusBadge(submission.status)}
            <Card className="px-5 py-3 border-slate-100 dark:border-slate-800 shadow-sm">
              <p className="text-xs font-bold text-slate-500 dark:text-slate-400">Score total</p>
              <p className="text-xl font-bold text-slate-900 dark:text-slate-100">
                {Math.round(submission.totalScore * 100) / 100}
                <span className="text-slate-500 dark:text-slate-400 text-base">/{maxScore}</span>
              </p>
            </Card>
            <Card className="px-5 py-3 border-slate-100 dark:border-slate-800 shadow-sm">
              <p className="text-xs font-bold text-slate-500 dark:text-slate-400">Moyenne</p>
              <p className="text-xl font-bold text-slate-900 dark:text-slate-100">
                {submission.status === "GRADED" || submission.status === "COMPLETED"
                  ? `${submission.finalScore.toFixed(2)}%`
                  : "--"}
              </p>
            </Card>
          </div>
        }
      />

      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        {/* Candidat */}
        <Card className="p-6 border-slate-100 dark:border-slate-800 shadow-sm">
          <div className="flex items-center gap-3 mb-4">
            <div className="w-10 h-10 rounded-2xl bg-brand/10 flex items-center justify-center">
              <User className="w-5 h-5 text-brand" />
            </div>
            <h2 className="font-bold text-slate-900 dark:text-slate-100">Candidat</h2>
          </div>
          <p className="font-bold text-slate-900 dark:text-slate-100">{candidate.name || "Candidat"}</p>
          <p className="text-sm text-slate-500 dark:text-slate-400">{candidate.email}</p>
          {candidate.phone && (
            <p className="text-sm text-slate-500 dark:text-slate-400">{candidate.phone}</p>
          )}
          <div className="mt-3 space-y-1 text-xs text-slate-500 dark:text-slate-400">
            <p>Commencée le {formatDateTime(submission.startedAt)}</p>
            <p>Soumis le {formatDateTime(submission.submittedAt)}</p>
            {(submission.status === "GRADED" || submission.status === "COMPLETED") && (
              <p>Corrigée le {formatDateTime(submission.gradedAt)}</p>
            )}
            <p>{statusBadge(submission.status)}</p>
          </div>
        </Card>

        {/* Scores par partie */}
        <Card className="p-6 border-slate-100 dark:border-slate-800 shadow-sm lg:col-span-2">
          <h2 className="font-bold text-slate-900 dark:text-slate-100 mb-4">Scores par partie</h2>
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
            {exam.parts.length > 0 ? (
              exam.parts.map((part) => {
                const key = String(part.order);
                const saved = storedPartScores?.[key];
                return (
                  <div className="p-4 rounded-2xl bg-slate-50 dark:bg-slate-800/60 border border-slate-100 dark:border-slate-700" key={part.id || key}>
                    <p className="text-xs font-bold text-slate-500 dark:text-slate-400 mb-1">
                      Partie {part.order} — {part.title}
                    </p>
                    <p className="text-lg font-bold text-slate-900 dark:text-slate-100">
                      {saved ?? "—"}
                      <span className="text-slate-500 dark:text-slate-400 text-sm">/{part.points}</span>
                    </p>
                    <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
                      {part.type === "QCM" && exam.part1AutoGrade !== false
                        ? "Correction automatique (modifiable)"
                        : "Correction manuelle"}
                    </p>
                  </div>
                );
              })
            ) : (
              <>
                <div className="p-4 rounded-2xl bg-slate-50 dark:bg-slate-800/60 border border-slate-100 dark:border-slate-700">
                  <p className="text-xs font-bold text-slate-500 dark:text-slate-400 mb-1">
                    Partie 1 (QCM)
                  </p>
                  <p className="text-lg font-bold text-slate-900 dark:text-slate-100">
                    {submission.scorePart1}
                    <span className="text-slate-500 dark:text-slate-400 text-sm">/{part1Max}</span>
                  </p>
                  <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
                    {exam.part1AutoGrade === false
                      ? "Correction manuelle"
                      : "Correction automatique (modifiable)"}
                  </p>
                </div>
                <div className="p-4 rounded-2xl bg-slate-50 dark:bg-slate-800/60 border border-slate-100 dark:border-slate-700">
                  <p className="text-xs font-bold text-slate-500 dark:text-slate-400 mb-1">
                    Partie 2
                  </p>
                  <p className="text-lg font-bold text-slate-900 dark:text-slate-100">
                    {submission.scorePart2 == null ? "—" : submission.scorePart2}
                    <span className="text-slate-500 dark:text-slate-400 text-sm">/{part2Max}</span>
                  </p>
                  <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
                    Correction manuelle
                  </p>
                </div>
                <div className="p-4 rounded-2xl bg-slate-50 dark:bg-slate-800/60 border border-slate-100 dark:border-slate-700">
                  <p className="text-xs font-bold text-slate-500 dark:text-slate-400 mb-1">
                    Partie 3
                  </p>
                  <p className="text-lg font-bold text-slate-900 dark:text-slate-100">
                    {submission.scorePart3 == null ? "—" : submission.scorePart3}
                    <span className="text-slate-500 dark:text-slate-400 text-sm">/{part3Max}</span>
                  </p>
                  <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
                    Correction manuelle
                  </p>
                </div>
              </>
            )}
            {exam.internshipEnabled && (
              <div className="p-4 rounded-2xl bg-slate-50 dark:bg-slate-800/60 border border-slate-100 dark:border-slate-700">
                <p className="text-xs font-bold text-slate-500 dark:text-slate-400 mb-1">
                  Note de stage
                </p>
                <p className="text-lg font-bold text-slate-900 dark:text-slate-100">
                  {submission.internshipScore ?? 0}
                  <span className="text-slate-500 dark:text-slate-400 text-sm">/20</span>
                </p>
                <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
                  Correction manuelle
                </p>
              </div>
            )}
          </div>
        </Card>
      </div>

      {/* Formulaire de correction */}
      <Card className="p-6 border-slate-100 dark:border-slate-800 shadow-sm">
        <div className="mb-6 flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="font-bold text-slate-900 dark:text-slate-100">Correction manuelle</h2>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
              {exam.parts.length > 0
                ? `Notes saisies : ${scoredPartsCount}/${exam.parts.length} — toutes les parties obligatoires doivent être notées avant validation.`
                : "Chaque partie obligatoire doit être notée avant validation."}
            </p>
          </div>
          {exam.part1AutoGrade === false && (
            <span className="inline-flex items-center rounded-full border border-amber-200 bg-amber-50 px-3 py-1 text-xs font-bold text-amber-800 dark:border-amber-900 dark:bg-amber-950/30 dark:text-amber-200">
              Partie 1 — correction manuelle
            </span>
          )}
        </div>
        <form onSubmit={handleCorrect} className="space-y-6">
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
            {exam.parts.length > 0 ? (
              // Examen à parties réelles : une note par partie (A, B, C, D…),
              // avec le libellé et le barème exacts de l'épreuve.
              exam.parts.map((part) => {
                const key = String(part.order);
                return (
                  <div className="space-y-2" key={part.id || key}>
                    <Label className="text-slate-600 dark:text-slate-300 font-bold">
                      Partie {part.order} — {part.title}
                    </Label>
                    <Input
                      type="number"
                      min={0}
                      max={part.points > 0 ? part.points : undefined}
                      step="0.5"
                      value={partScores[key] ?? ""}
                      onChange={(e) =>
                        setPartScores((prev) => ({ ...prev, [key]: e.target.value }))
                      }
                      className="h-11 rounded-xl bg-white dark:bg-slate-900 border-slate-200 dark:border-slate-700"
                    />
                    <p className="text-xs text-slate-500 dark:text-slate-400">
                      {partHint(part.points)} — {part.type}
                    </p>
                  </div>
                );
              })
            ) : (
              <>
                {/* Examen legacy sans ExamPart : champs Partie 1/2/3. */}
                <div className="space-y-2">
                  <Label className="text-slate-600 dark:text-slate-300 font-bold">
                    Partie 1 (saisie manuelle)
                  </Label>
                  <Input
                    type="number"
                    min={0}
                    max={part1Max > 0 ? part1Max : undefined}
                    step="0.5"
                    value={part1Score}
                    onChange={(e) => setPart1Score(e.target.value)}
                    className="h-11 rounded-xl bg-white dark:bg-slate-900 border-slate-200 dark:border-slate-700"
                  />
                  <p className="text-xs text-slate-500 dark:text-slate-400">
                    {partHint(part1Max)} — note pré-remplie et modifiable
                  </p>
                </div>

                <div className="space-y-2">
                  <Label className="text-slate-600 dark:text-slate-300 font-bold">Partie 2</Label>
                  <Input
                    type="number"
                    min={0}
                    max={part2Max > 0 ? part2Max : undefined}
                    step="0.5"
                    value={part2Score}
                    onChange={(e) => setPart2Score(e.target.value)}
                    className="h-11 rounded-xl bg-white dark:bg-slate-900 border-slate-200 dark:border-slate-700"
                  />
                  <p className="text-xs text-slate-500 dark:text-slate-400">{partHint(part2Max)}</p>
                </div>

                <div className="space-y-2">
                  <Label className="text-slate-600 dark:text-slate-300 font-bold">Partie 3</Label>
                  <Input
                    type="number"
                    min={0}
                    max={part3Max > 0 ? part3Max : undefined}
                    step="0.5"
                    value={part3Score}
                    onChange={(e) => setPart3Score(e.target.value)}
                    className="h-11 rounded-xl bg-white dark:bg-slate-900 border-slate-200 dark:border-slate-700"
                  />
                  <p className="text-xs text-slate-500 dark:text-slate-400">{partHint(part3Max)}</p>
                </div>
              </>
            )}

            {exam.internshipEnabled && (
              <div className="space-y-2">
                <Label className="text-slate-600 dark:text-slate-300 font-bold">Note de stage</Label>
                <Input
                  type="number"
                  min={0}
                  max={20}
                  step="0.5"
                  value={internshipScore}
                  onChange={(e) => setInternshipScore(e.target.value)}
                  className="h-11 rounded-xl bg-white dark:bg-slate-900 border-slate-200 dark:border-slate-700"
                />
                <p className="text-xs text-slate-500 dark:text-slate-400">Sur 20 (optionnel)</p>
              </div>
            )}
          </div>

          <div className="flex flex-wrap justify-end gap-3">
            <Button
              type="button"
              variant="outline"
              disabled={saving}
              onClick={() => void submitCorrection(false)}
              className="h-11 rounded-xl font-bold"
            >
              Enregistrer le brouillon
            </Button>
            <Button
              type="submit"
              disabled={saving}
              className="h-11 rounded-xl font-bold bg-brand hover:bg-brand-dark"
            >
              {saving ? (
                <Loader2 className="w-4 h-4 mr-2 animate-spin" />
              ) : (
                <Save className="w-4 h-4 mr-2" />
              )}
              Enregistrer la correction
            </Button>
          </div>
        </form>
      </Card>

      {/* Réponses */}
      <Card className="p-6 border-slate-100 dark:border-slate-800 shadow-sm">
        <h2 className="font-bold text-slate-900 dark:text-slate-100 mb-6">Réponses du candidat</h2>
        {exam.parts.length === 0 ? (
          <p className="text-sm text-slate-500 dark:text-slate-400">Aucune structure de questions disponible.</p>
        ) : (
          <div className="space-y-8">
            {exam.parts
              .slice()
              .sort((a, b) => a.order - b.order)
              .map((part) => (
                <div key={part.id} className="space-y-4">
                  <h3 className="font-bold text-slate-700 dark:text-slate-200 border-b border-slate-100 dark:border-slate-800 pb-2">
                    Partie {part.order}. {part.title}
                    <span className="text-slate-500 dark:text-slate-400 font-medium text-sm ml-2">
                      ({part.points} pts)
                    </span>
                    {part.order === 1 && (part.type !== "QCM" || exam.part1AutoGrade === false) && (
                      <span className="ml-2 rounded-full bg-amber-100 px-2 py-0.5 text-xs font-bold text-amber-800 dark:bg-amber-950/40 dark:text-amber-200">
                        Correction manuelle
                      </span>
                    )}
                  </h3>
                  {part.scenario && (
                    <p className="whitespace-pre-wrap break-words rounded-xl bg-white/70 dark:bg-slate-900/50 p-3 text-sm text-slate-700 dark:text-slate-200">
                      {part.scenario}
                    </p>
                  )}
                  <div className="space-y-3">
                    {part.questions
                      .slice()
                      .sort((a, b) => a.order - b.order)
                      .map((question) => {
                        // #128 — partie 3 : la composition est stockée sous la clé
                        // "part3" (une zone de rédaction pour tout le cas pratique),
                        // pas sous l'id de chaque question → fallback pour que
                        // l'admin voie la réponse à corriger.
                        // Un `null` explicite est une réponse absente, pas une
                        // chaîne vide : les deux cas sont distingués plus bas.
                        const rawAnswer =
                          answers[question.id] !== undefined
                            ? answers[question.id]
                            : (part.type === "CASE_STUDY" ? answers.part3 : undefined);
                        const { state, text } = describeAnswer(rawAnswer, question);
                        const required = question.isRequired !== false;
                        const correctText = question.options
                          .filter((o) => o.isCorrect)
                          .map((o) => o.text)
                          .join(", ");

                        return (
                          <div
                            key={question.id}
                            id={`q-${question.id}`}
                            className="p-4 rounded-2xl bg-slate-50 dark:bg-slate-800/60 border border-slate-100 dark:border-slate-700"
                          >
                            <p className="text-sm font-bold text-slate-800 dark:text-slate-100 mb-1 whitespace-pre-wrap break-words">
                              {question.order}. {question.text}
                              <span className="ml-2 text-xs font-medium text-slate-500 dark:text-slate-400">
                                ({question.points} pts)
                              </span>
                            </p>
                            {canViewGradingKeys && (question.modelAnswer || question.gradingNotes) && (
                              <div className="rounded-xl border border-emerald-200 dark:border-emerald-900 bg-emerald-50/60 dark:bg-emerald-950/30 p-3 text-xs space-y-1">
                                <p className="font-bold text-emerald-800 dark:text-emerald-200">
                                  Corrigé type (admin) — {question.points} pts
                                </p>
                                {question.modelAnswer && (
                                  <p className="text-emerald-900 dark:text-emerald-100 font-medium whitespace-pre-wrap break-words">
                                    {question.modelAnswer}
                                  </p>
                                )}
                                {question.gradingNotes && (
                                  <p className="text-emerald-700 dark:text-emerald-300 italic whitespace-pre-wrap break-words">
                                    Notation : {question.gradingNotes}
                                  </p>
                                )}
                              </div>
                            )}
                            <div className="mt-3 flex flex-wrap items-center gap-2 text-xs">
                              <span
                                className={cn(
                                  "rounded-full border px-2 py-0.5 font-bold",
                                  state === "answered"
                                    ? "border-emerald-200 bg-emerald-50 text-emerald-800 dark:border-emerald-900 dark:bg-emerald-950/30 dark:text-emerald-200"
                                    : "border-slate-200 bg-slate-100 text-slate-600 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-300",
                                )}
                              >
                                {answerStateLabel(state, required)}
                              </span>
                              {canViewGradingKeys && question.options.length > 0 && correctText && (
                                <span className="text-emerald-700 dark:text-emerald-300 font-medium">
                                  Attendu : {correctText}
                                </span>
                              )}
                            </div>
                            {state === "answered" ? (
                              <p className="mt-2 rounded-xl bg-white dark:bg-slate-900/60 p-3 text-sm text-slate-800 dark:text-slate-100 font-medium whitespace-pre-wrap break-words">
                                {text}
                              </p>
                            ) : (
                              <p className="mt-2 text-sm italic text-slate-500 dark:text-slate-400">
                                {state === "absent"
                                  ? "Aucune réponse enregistrée pour cette question."
                                  : "Réponse enregistrée mais vide."}
                              </p>
                            )}
                          </div>
                        );
                      })}
                  </div>
                </div>
              ))}
          </div>
        )}
      </Card>

      {/* Observations de correction */}
      <Card className="p-6 border-slate-100 dark:border-slate-800 shadow-sm">
        <div className="mb-4">
          <h2 className="font-bold text-slate-900 dark:text-slate-100 flex items-center gap-2">
            Observations de correction
          </h2>
          <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
            Notes, commentaires et retour pour le candidat.
          </p>
        </div>
        <textarea
          value={observations}
          onChange={(e) => setObservations(e.target.value)}
          placeholder="Ajoutez vos observations, commentaires ou retour sur la copie..."
          rows={6}
          className="w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-4 py-3 text-sm text-slate-800 dark:text-slate-100 placeholder:text-slate-500 dark:text-slate-400 focus:outline-none focus:ring-2 focus:ring-brand/20 focus:border-brand resize-y"
        />
      </Card>

      {/* Résumé attestation */}
      {submission.status === "GRADED" && (
        <Card className="p-5 border-slate-100 dark:border-slate-800 shadow-sm flex items-center gap-3">
          <CheckCircle2 className="w-5 h-5 text-emerald-600 dark:text-emerald-400" />
          <p className="text-sm font-bold text-slate-700 dark:text-slate-200">
            Copie corrigée le{" "}
            {formatDateTime(submission.gradedAt)}
          </p>
        </Card>
      )}
      <AlertDialog open={confirmFinal} onOpenChange={setConfirmFinal}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Publier cette correction ?</AlertDialogTitle>
            <AlertDialogDescription>
              Cette action passe la copie en « Corrigée », rend les notes visibles au candidat
              si la publication est autorisée, et peut émettre son attestation. Cette
              opération est définitive et journalisée.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={saving}>Annuler</AlertDialogCancel>
            <AlertDialogAction
              disabled={saving}
              onClick={() => {
                setConfirmFinal(false);
                void submitCorrection(true);
              }}
            >
              Confirmer et publier
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}
