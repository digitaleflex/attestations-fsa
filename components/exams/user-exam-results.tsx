"use client";

import { useCallback, useEffect, useState } from "react";
import { Card } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
import { Loader2, CheckCircle2, Save, FileEdit } from "lucide-react";
import { toast } from "sonner";
import { apiFetch } from "@/lib/api-client";
import { formatDate } from "@/lib/admin/format";

type AdminExam = {
  name: string;
  title?: string | null;
  part1Points: number;
  part2Points: number;
  part3Points: number;
  part1Enabled: boolean;
  part2Enabled: boolean;
  part3Enabled: boolean;
  passingScore: number;
  showResults: boolean;
  parts?: Array<{ order: number; title: string; type: string; points: number }>;
};

type Submission = {
  id: string;
  userId: string;
  status: string;
  scorePart1: number | null;
  scorePart2: number | null;
  scorePart3: number | null;
  internshipScore: number | null;
  totalScore: number;
  finalScore: number;
  maxScore: number;
  passed: boolean;
  completed: boolean;
  pendingReview: boolean;
  partScores?: Array<{
    order: number;
    title: string;
    type: string;
    points: number;
    score: number | null;
  }>;
  submittedAt: string;
  exam: AdminExam;
};

type CorrectResponse = {
  success: boolean;
  submission: {
    id: string;
    status: string;
    scorePart1: number;
    scorePart2: number;
    scorePart3: number;
    totalScore: number;
    maxScore: number;
    finalScore: number;
    internshipScore: number;
  };
  passed: boolean;
  attestationGenerated: boolean;
  attestationError?: string;
};

export function UserExamResults({ userId }: { userId: string }) {
  const [submissions, setSubmissions] = useState<Submission[]>([]);
  const [loading, setLoading] = useState(true);
  const [gradingId, setGradingId] = useState<string | null>(null);
  const [savingId, setSavingId] = useState<string | null>(null);
  // `null` = sentinelle « non noté » : jamais converti en 0 lors de l'édition.
  const [gradingData, setGradingData] = useState<{
    parts: Record<string, number | null>;
    p1: number | null;
    p2: number | null;
    p3: number | null;
    internship: number | null;
  }>({ parts: {}, p1: null, p2: null, p3: null, internship: null });

  const loadSubmissions = useCallback(async () => {
    try {
      const data = await apiFetch<{ submissions?: Submission[] }>(
        "/api/admin/submissions",
        {},
        false,
      );
      const list: Submission[] = Array.isArray(data?.submissions)
        ? data.submissions
        : [];
      setSubmissions(list.filter((s) => s.userId === userId));
    } catch {
      toast.error("Impossible de charger les soumissions");
    } finally {
      setLoading(false);
    }
  }, [userId]);

  useEffect(() => {
    void loadSubmissions();
  }, [loadSubmissions]);

  const handleStartGrading = (s: Submission) => {
    setGradingId(s.id);
    const byPart: Record<string, number | null> = {};
    for (const part of s.partScores ?? []) {
      // Une note absente reste absente : on ne fabrique pas un zéro qui
      // transformerait une partie non corrigée en partie notée.
      byPart[String(part.order)] = part.score ?? null;
    }
    setGradingData({
      parts: byPart,
      p1: s.scorePart1 ?? null,
      p2: s.scorePart2 ?? null,
      p3: s.scorePart3 ?? null,
      internship: s.internshipScore ?? null,
    });
  };

  const handleSaveGrade = async (id: string, submission: Submission) => {
    setSavingId(id);
    try {
      // N'envoyer que les notes réellement saisies : une clé absente
      // préserve la sentinelle `null` côté API de correction.
      const enteredParts: Record<string, number> = {};
      for (const [order, value] of Object.entries(gradingData.parts)) {
        if (value !== null) enteredParts[order] = value;
      }
      const legacyScores: Record<string, number> = {};
      if (gradingData.p1 !== null) legacyScores.part1Score = gradingData.p1;
      if (gradingData.p2 !== null) legacyScores.part2Score = gradingData.p2;
      if (gradingData.p3 !== null) legacyScores.part3Score = gradingData.p3;

      const payload: Record<string, unknown> =
        (submission.partScores?.length ?? 0) > 0
          ? { partScores: enteredParts }
          : { ...legacyScores };
      if (gradingData.internship !== null) {
        payload.internshipScore = gradingData.internship;
      }

      const response = await apiFetch<Partial<CorrectResponse>>(
        `/api/admin/submissions/${id}/correct`,
        { method: "POST", body: JSON.stringify(payload) },
        false,
      );

      const percent = Math.round(response.submission?.finalScore ?? 0);
      toast.success(
        response.attestationGenerated
          ? `Notes enregistrées — ${percent}% · Attestation générée`
          : `Notes enregistrées — ${percent}%${
              response.passed ? " · Réussi" : ""
            }`,
      );

      setGradingId(null);
      // Rafraîchissement serveur (plus de state local optimiste)
      await loadSubmissions();
    } catch (error) {
      toast.error(
        error instanceof Error
          ? error.message
          : "Erreur lors de l'enregistrement",
      );
    } finally {
      setSavingId(null);
    }
  };

  if (loading)
    return <Loader2 className="w-6 h-6 animate-spin mx-auto text-slate-300" />;

  if (submissions.length === 0) {
    return (
      <p className="text-center py-4 text-slate-400 text-sm italic">
        Aucun examen passé pour le moment.
      </p>
    );
  }

  return (
    <div className="space-y-4 pt-4 border-t mt-4">
      <h3 className="text-sm font-bold text-slate-800 dark:text-slate-100 flex items-center gap-2">
        <CheckCircle2 className="w-4 h-4 text-emerald-500" />
        Résultats des Examens
      </h3>
      <div className="grid gap-4">
        {submissions.map((s) => {
          const title = s.exam?.name || s.exam?.title || "Examen";
          const isGrading = gradingId === s.id;
          const part2Enabled = s.exam?.part2Enabled !== false;
          const part3Enabled = s.exam?.part3Enabled !== false;
          const mP1 = s.exam?.part1Points ?? 20;
          const mP2 = s.exam?.part2Points ?? 40;
          const mP3 = s.exam?.part3Points ?? 40;
          const realParts = s.partScores ?? [];
          const columnCount =
            realParts.length > 0
              ? realParts.length
              : 1 + (part2Enabled ? 1 : 0) + (part3Enabled ? 1 : 0);
          const liveTotal =
            realParts.length > 0
              ? Object.values(gradingData.parts).reduce<number>(
                  (sum, value) => sum + (value ?? 0),
                  0,
                )
              : (gradingData.p1 ?? 0) +
                (part2Enabled ? gradingData.p2 ?? 0 : 0) +
                (part3Enabled ? gradingData.p3 ?? 0 : 0);

          return (
            <Card
              key={s.id}
              className="p-4 bg-slate-50 dark:bg-slate-800 border-slate-100 dark:border-slate-800 relative overflow-hidden group"
            >
              <div className="flex flex-col gap-3">
                <div className="flex items-center justify-between">
                  <div>
                    <p className="font-bold text-slate-800 dark:text-slate-100">{title}</p>
                    <p className="text-xs text-slate-500 dark:text-slate-400 font-medium">
                      Soumis le{" "}
                      {formatDate(s.submittedAt)}
                    </p>
                  </div>
                  <Badge
                    className={
                      s.completed
                        ? "bg-emerald-100 text-emerald-700"
                        : "bg-amber-100 text-amber-700"
                    }
                  >
                    {s.completed
                      ? "Noté"
                      : s.pendingReview
                        ? "En correction"
                        : "En cours"}
                  </Badge>
                </div>

                <div
                  className="grid gap-2"
                  style={{
                    gridTemplateColumns: `repeat(${columnCount}, minmax(0, 1fr))`,
                  }}
                >
                  {realParts.length > 0 ? (
                    realParts.map((part) => {
                      const key = String(part.order);
                      return (
                        <div className="p-2 bg-white dark:bg-slate-900 rounded-lg border border-slate-100 dark:border-slate-800 text-center" key={key}>
                          <p className="text-xs text-slate-400 font-bold">
                            Partie {part.order} — {part.title}
                          </p>
                          {isGrading ? (
                            <Input
                              type="number"
                              min={0}
                              max={part.points}
                              value={gradingData.parts[key] ?? ""}
                              onChange={(e) =>
                                setGradingData({
                                  ...gradingData,
                                  parts: {
                                    ...gradingData.parts,
                                    [key]:
                                      e.target.value === ""
                                        ? null
                                        : Number(e.target.value),
                                  },
                                })
                              }
                              className="h-7 text-center font-bold text-sm mt-1"
                            />
                          ) : (
                            <p className="font-bold text-slate-700 dark:text-slate-200">
                              {part.score ?? "—"}/{part.points}
                            </p>
                          )}
                        </div>
                      );
                    })
                  ) : (
                    <>
                  <div className="p-2 bg-white dark:bg-slate-900 rounded-lg border border-slate-100 dark:border-slate-800 text-center">
                    <p className="text-xs text-slate-400 font-bold">
                      Partie 1 (QCM)
                    </p>
                    {isGrading ? (
                      <Input
                        type="number"
                        min={0}
                        max={mP1}
                        value={gradingData.p1 ?? ""}
                        onChange={(e) =>
                          setGradingData({
                            ...gradingData,
                            p1: e.target.value === "" ? null : Number(e.target.value),
                          })
                        }
                        className="h-7 text-center font-bold text-sm mt-1"
                      />
                    ) : (
                      <p className="font-bold text-slate-700 dark:text-slate-200">
                        {s.scorePart1 ?? "—"}/{mP1}
                      </p>
                    )}
                  </div>

                  {part2Enabled && (
                    <div className="p-2 bg-white dark:bg-slate-900 rounded-lg border border-slate-100 dark:border-slate-800 text-center">
                      <p className="text-xs text-slate-400 font-bold">
                        Partie 2 (Ouverte)
                      </p>
                      {isGrading ? (
                        <Input
                          type="number"
                          min={0}
                          max={mP2}
                          value={gradingData.p2 ?? ""}
                          onChange={(e) =>
                            setGradingData({
                              ...gradingData,
                              p2: e.target.value === "" ? null : Number(e.target.value),
                            })
                          }
                          className="h-7 text-center font-bold text-sm mt-1"
                        />
                      ) : (
                        <p className="font-bold text-slate-700 dark:text-slate-200">
                          {s.scorePart2 ?? "—"}/{mP2}
                        </p>
                      )}
                    </div>
                  )}

                  {part3Enabled && (
                    <div className="p-2 bg-white dark:bg-slate-900 rounded-lg border border-slate-100 dark:border-slate-800 text-center">
                      <p className="text-xs text-slate-400 font-bold">
                        Partie 3 (Cas)
                      </p>
                      {isGrading ? (
                        <Input
                          type="number"
                          min={0}
                          max={mP3}
                          value={gradingData.p3 ?? ""}
                          onChange={(e) =>
                            setGradingData({
                              ...gradingData,
                              p3: e.target.value === "" ? null : Number(e.target.value),
                            })
                          }
                          className="h-7 text-center font-bold text-sm mt-1"
                        />
                      ) : (
                        <p className="font-bold text-slate-700 dark:text-slate-200">
                          {s.scorePart3 ?? "—"}/{mP3}
                        </p>
                      )}
                    </div>
                  )}
                    </>
                  )}
                </div>

                <div className="flex items-center justify-between border-t pt-3 bg-slate-50 dark:bg-slate-800 group-hover:bg-slate-100 transition-colors">
                  <div className="flex items-baseline gap-2">
                    <span className="text-xs text-slate-400 font-bold">
                      TOTAL:
                    </span>
                    <span className="text-lg font-bold text-primary">
                      {isGrading ? liveTotal : (s.totalScore ?? 0)}/{s.maxScore}
                    </span>
                    {s.completed && !isGrading && (
                      <span className="text-xs font-bold text-emerald-600">
                        {Math.round(s.finalScore ?? 0)}%
                      </span>
                    )}
                  </div>
                  {isGrading ? (
                    <Button
                      size="sm"
                      className="h-8 gap-2"
                      onClick={() => handleSaveGrade(s.id, s)}
                      disabled={savingId === s.id}
                    >
                      {savingId === s.id ? (
                        <Loader2 className="w-3 h-3 animate-spin" />
                      ) : (
                        <Save className="w-3 h-3" />
                      )}
                      Enregistrer
                    </Button>
                  ) : (
                    <Button
                      size="sm"
                      variant="outline"
                      className="h-8 gap-2 bg-white dark:bg-slate-900"
                      onClick={() => handleStartGrading(s)}
                    >
                      <FileEdit className="w-3 h-3" /> Noter
                    </Button>
                  )}
                </div>
              </div>
            </Card>
          );
        })}
      </div>
    </div>
  );
}
