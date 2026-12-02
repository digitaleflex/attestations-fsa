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
} from "lucide-react";
import { toast } from "sonner";
import { apiFetch } from "@/lib/api-client";
import { PageHeader } from "@/components/admin/PageHeader";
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
  scorePart1: number;
  scorePart2: number | null;
  scorePart3: number | null;
  totalScore: number;
  finalScore: number;
  internshipScore: number;
  startedAt: string;
  submittedAt: string | null;
  gradedAt: string | null;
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
  passed?: boolean;
  attestationGenerated?: boolean;
  attestationError?: string;
  error?: string;
}

function normalizeAnswer(value: unknown): string[] {
  if (value === undefined || value === null) return [];
  if (Array.isArray(value)) return value.map((item) => String(item)).filter(Boolean);
  if (typeof value === "string") return value ? [value] : [];
  return [String(value)];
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

  const [part1Score, setPart1Score] = useState("");
  const [part2Score, setPart2Score] = useState("");
  const [part3Score, setPart3Score] = useState("");
  const [internshipScore, setInternshipScore] = useState("0");
  const [observations, setObservations] = useState("");

  const applyScores = useCallback((data: Submission) => {
    setPart1Score(data.scorePart1 == null ? "" : String(data.scorePart1));
    setPart2Score(data.scorePart2 == null ? "" : String(data.scorePart2));
    setPart3Score(data.scorePart3 == null ? "" : String(data.scorePart3));
    setInternshipScore(String(data.internshipScore ?? 0));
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

  const handleCorrect = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!id || !submission) return;
    setSaving(true);
    try {
      const payload: Record<string, number | null | string> = {
        observations: observations || null,
      };
      if (submission.exam.internshipEnabled) {
        payload.internshipScore = Number(internshipScore) || 0;
      }
      // Partie 1 : lecture seule en correction auto, saisissable quand
      // l'auto est désactivée pour l'examen (`part1AutoGrade: false`).
      if (submission.exam.part1AutoGrade === false) {
        payload.part1Score = part1Score === "" ? null : Number(part1Score);
      }
      if (submission.exam.part2Enabled) {
        payload.part2Score = part2Score === "" ? null : Number(part2Score);
      }
      if (submission.exam.part3Enabled) {
        payload.part3Score = part3Score === "" ? null : Number(part3Score);
      }

      const data = await apiFetch<CorrectResponse>(
        `/api/admin/submissions/${id}/correct`,
        { method: "POST", body: JSON.stringify(payload) },
        false,
      );

      if (data.attestationGenerated) {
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
  const maxScore =
    (exam.part1Enabled ? exam.part1Points : 0) +
      (exam.part2Enabled ? exam.part2Points : 0) +
      (exam.part3Enabled ? exam.part3Points : 0) || exam.totalPoints || 100;
  const answers = submission.answers ?? {};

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
          <p className="text-xs text-slate-500 dark:text-slate-400 mt-3">
            Soumis le{" "}
            {formatDateTime(submission.submittedAt)}
          </p>
        </Card>

        {/* Scores par partie */}
        <Card className="p-6 border-slate-100 dark:border-slate-800 shadow-sm lg:col-span-2">
          <h2 className="font-bold text-slate-900 dark:text-slate-100 mb-4">Scores par partie</h2>
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
            <div className="p-4 rounded-2xl bg-slate-50 dark:bg-slate-800/60 border border-slate-100 dark:border-slate-700">
              <p className="text-xs font-bold text-slate-500 dark:text-slate-400 mb-1">
                Partie 1 (QCM)
              </p>
              <p className="text-lg font-bold text-slate-900 dark:text-slate-100">
                {submission.scorePart1}
                <span className="text-slate-500 dark:text-slate-400 text-sm">/{exam.part1Points}</span>
              </p>
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
                {exam.part1AutoGrade === false ? "Correction manuelle" : "Correction automatique"}
              </p>
            </div>
            <div className="p-4 rounded-2xl bg-slate-50 dark:bg-slate-800/60 border border-slate-100 dark:border-slate-700">
              <p className="text-xs font-bold text-slate-500 dark:text-slate-400 mb-1">
                Partie 2
              </p>
              <p className="text-lg font-bold text-slate-900 dark:text-slate-100">
                {submission.scorePart2 == null ? "—" : submission.scorePart2}
                <span className="text-slate-500 dark:text-slate-400 text-sm">/{exam.part2Points}</span>
              </p>
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
                {exam.part2Enabled ? "Correction manuelle" : "Désactivée"}
              </p>
            </div>
            <div className="p-4 rounded-2xl bg-slate-50 dark:bg-slate-800/60 border border-slate-100 dark:border-slate-700">
              <p className="text-xs font-bold text-slate-500 dark:text-slate-400 mb-1">
                Partie 3
              </p>
              <p className="text-lg font-bold text-slate-900 dark:text-slate-100">
                {submission.scorePart3 == null ? "—" : submission.scorePart3}
                <span className="text-slate-500 dark:text-slate-400 text-sm">/{exam.part3Points}</span>
              </p>
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
                {exam.part3Enabled ? "Correction manuelle" : "Désactivée"}
              </p>
            </div>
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
        <h2 className="font-bold text-slate-900 dark:text-slate-100 mb-6">Correction manuelle</h2>
        <form onSubmit={handleCorrect} className="space-y-6">
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
            <div className="space-y-2">
              <Label className="text-slate-600 dark:text-slate-300 font-bold">
                Partie 1 {exam.part1AutoGrade === false ? "(manuelle)" : "(lecture)"}
              </Label>
              {exam.part1AutoGrade === false ? (
                <>
                  <Input
                    type="number"
                    min={0}
                    max={exam.part1Points}
                    step="0.5"
                    value={part1Score}
                    onChange={(e) => setPart1Score(e.target.value)}
                    className="h-11 rounded-xl bg-white dark:bg-slate-900 border-slate-200 dark:border-slate-700"
                  />
                  <p className="text-xs text-slate-500 dark:text-slate-400">
                    Max {exam.part1Points} pts — notée par vous (auto désactivée)
                  </p>
                </>
              ) : (
                <>
                  <Input
                    value={submission.scorePart1}
                    readOnly
                    disabled
                    className="h-11 rounded-xl bg-slate-50 dark:bg-slate-800 border-slate-200 dark:border-slate-700"
                  />
                  <p className="text-xs text-slate-500 dark:text-slate-400">
                    Max {exam.part1Points} pts — corrigé automatiquement
                  </p>
                </>
              )}
            </div>

            {exam.part2Enabled && (
              <div className="space-y-2">
                <Label className="text-slate-600 dark:text-slate-300 font-bold">Partie 2</Label>
                <Input
                  type="number"
                  min={0}
                  max={exam.part2Points}
                  step="0.5"
                  value={part2Score}
                  onChange={(e) => setPart2Score(e.target.value)}
                  className="h-11 rounded-xl bg-white dark:bg-slate-900 border-slate-200 dark:border-slate-700"
                />
                <p className="text-xs text-slate-500 dark:text-slate-400">Max {exam.part2Points} pts</p>
              </div>
            )}

            {exam.part3Enabled && (
              <div className="space-y-2">
                <Label className="text-slate-600 dark:text-slate-300 font-bold">Partie 3</Label>
                <Input
                  type="number"
                  min={0}
                  max={exam.part3Points}
                  step="0.5"
                  value={part3Score}
                  onChange={(e) => setPart3Score(e.target.value)}
                  className="h-11 rounded-xl bg-white dark:bg-slate-900 border-slate-200 dark:border-slate-700"
                />
                <p className="text-xs text-slate-500 dark:text-slate-400">Max {exam.part3Points} pts</p>
              </div>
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

          <div className="flex justify-end">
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
                    {part.order}. {part.title}
                    <span className="text-slate-500 dark:text-slate-400 font-medium text-sm ml-2">
                      ({part.points} pts)
                    </span>
                  </h3>
                  <div className="space-y-3">
                    {part.questions
                      .slice()
                      .sort((a, b) => a.order - b.order)
                      .map((question) => {
                        // #128 — partie 3 : la composition est stockée sous la clé
                        // "part3" (une zone de rédaction pour tout le cas pratique),
                        // pas sous l'id de chaque question → fallback pour que
                        // l'admin voie la réponse à corriger.
                        const rawAnswer =
                          answers[question.id] ??
                          (part.type === "CASE_STUDY" ? answers.part3 : undefined);
                        const selectedIds = normalizeAnswer(rawAnswer);
                        const answerText =
                          selectedIds.length === 0
                            ? "—"
                            : selectedIds
                                .map(
                                  (optionId) =>
                                    question.options.find((o) => o.id === optionId)?.text ??
                                    optionId
                                )
                                .join(", ");
                        const correctText = question.options
                          .filter((o) => o.isCorrect)
                          .map((o) => o.text)
                          .join(", ");

                        return (
                          <div
                            key={question.id}
                            className="p-4 rounded-2xl bg-slate-50 dark:bg-slate-800/60 border border-slate-100 dark:border-slate-700"
                          >
                            <p className="text-sm font-bold text-slate-800 dark:text-slate-100 mb-2">
                              {question.text}
                            </p>
                            {(question.modelAnswer || question.gradingNotes) && (
                              <div className="rounded-xl border border-emerald-200 dark:border-emerald-900 bg-emerald-50/60 dark:bg-emerald-950/30 p-3 text-xs space-y-1">
                                <p className="font-bold text-emerald-800 dark:text-emerald-200">
                                  Corrigé type (admin) — {question.points} pts
                                </p>
                                {question.modelAnswer && (
                                  <p className="text-emerald-900 dark:text-emerald-100 font-medium whitespace-pre-wrap">
                                    {question.modelAnswer}
                                  </p>
                                )}
                                {question.gradingNotes && (
                                  <p className="text-emerald-700 dark:text-emerald-300 italic whitespace-pre-wrap">
                                    Notation : {question.gradingNotes}
                                  </p>
                                )}
                              </div>
                            )}
                            <div className="flex flex-col sm:flex-row sm:items-center gap-2 text-xs">
                              <span className="font-bold text-slate-500 dark:text-slate-400">
                                Réponse :
                              </span>
                              <span className="text-slate-800 dark:text-slate-100 font-medium">
                                {answerText}
                              </span>
                              {question.options.length > 0 && correctText && (
                                <span className="sm:ml-auto text-emerald-700 dark:text-emerald-300 font-medium">
                                  Attendu : {correctText}
                                </span>
                              )}
                            </div>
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
    </div>
  );
}
