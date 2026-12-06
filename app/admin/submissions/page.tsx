"use client";

import React, { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { Card } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import {
  Loader2,
  RefreshCw,
  Search,
  Eye,
  AlertCircle,
  Megaphone,
} from "lucide-react";
import { toast } from "sonner";
import { apiFetch } from "@/lib/api-client";
import { PageHeader } from "@/components/admin/PageHeader";
import { formatDate } from "@/lib/admin/format";
import { STATUS_TONE_CLASSES, type StatusMeta } from "@/lib/admin/status";
import { cn } from "@/lib/utils";

interface ExamOption {
  id: string;
  name?: string;
  title?: string;
}

interface SubmissionRow {
  id: string;
  status: string;
  startedAt: string;
  submittedAt: string | null;
  totalScore: number;
  finalScore: number;
  maxScore: number;
  passed: boolean;
  completed: boolean;
  pendingReview: boolean;
  candidate: {
    id: string;
    name: string | null;
    email: string;
  };
  exam: {
    id: string;
    name?: string;
    title?: string;
    type: string;
  };
}

const STATUS_FILTERS = [
  { value: "ALL", label: "Tous les statuts" },
  { value: "PENDING_REVIEW", label: "À corriger" },
  { value: "GRADED", label: "Corrigées" },
  { value: "IN_PROGRESS", label: "En cours" },
  { value: "PENDING", label: "En attente" },
] as const;

// Pas de domaine « copie » dans lib/admin/status.ts : tons partagés, libellés locaux.
function submissionMeta(sub: SubmissionRow): StatusMeta {
  if (sub.completed) return { label: "Corrigée", tone: "success" };
  if (sub.pendingReview) return { label: "À corriger", tone: "warning" };
  return { label: sub.status, tone: "neutral" };
}

function statusBadge(sub: SubmissionRow) {
  const meta = submissionMeta(sub);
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

export default function AdminSubmissionsPage() {
  const [submissions, setSubmissions] = useState<SubmissionRow[]>([]);
  const [exams, setExams] = useState<ExamOption[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [examFilter, setExamFilter] = useState("ALL");
  const [statusFilter, setStatusFilter] = useState("ALL");
  const [search, setSearch] = useState("");
  const [publishing, setPublishing] = useState(false);

  const fetchSubmissions = React.useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const data = await apiFetch<{ submissions?: SubmissionRow[] }>(
        "/api/admin/submissions",
        {},
        false,
      );
      setSubmissions(Array.isArray(data.submissions) ? data.submissions : []);
    } catch {
      toast.error("Impossible de charger les copies");
      setError("Impossible de charger les copies.");
      setSubmissions([]);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    fetchSubmissions();
  }, [fetchSubmissions]);

  // Publication groupée de la délibération pour l'examen filtré : toutes les
  // copies corrigées non publiées, avec notifications candidats. Le filtre
  // examen est exigé pour éviter une publication de masse involontaire.
  const publishBatch = React.useCallback(async () => {
    if (examFilter === "ALL" || publishing) return;
    setPublishing(true);
    try {
      const data = await apiFetch<{ published?: number; message?: string }>(
        `/api/admin/exams/${examFilter}/publish-results`,
        { method: "POST" },
        false,
      );
      toast.success(data.message || `${data.published ?? 0} copie(s) publiée(s).`);
      await fetchSubmissions();
    } catch {
      toast.error("Échec de la publication groupée.");
    } finally {
      setPublishing(false);
    }
  }, [examFilter, publishing, fetchSubmissions]);

  useEffect(() => {
    const fetchExams = async () => {
      try {
        const data = await apiFetch<ExamOption[]>("/api/admin/exams", {}, false);
        setExams(Array.isArray(data) ? data : []);
      } catch {
        // Les filtres restent utilisables sans la liste des examens.
      }
    };
    fetchExams();
  }, []);

  const filtered = useMemo(() => {
    const query = search.trim().toLowerCase();
    return submissions.filter((sub) => {
      if (examFilter !== "ALL" && sub.exam.id !== examFilter) return false;
      if (statusFilter !== "ALL" && sub.status !== statusFilter) return false;
      if (query) {
        const name = sub.candidate.name?.toLowerCase() ?? "";
        const email = sub.candidate.email?.toLowerCase() ?? "";
        if (!name.includes(query) && !email.includes(query)) return false;
      }
      return true;
    });
  }, [submissions, examFilter, statusFilter, search]);

  // Rappel correcteur : copies en attente de correction depuis plus de 24h.
  const overdueCount = useMemo(() => {
    const dayAgo = Date.now() - 24 * 60 * 60 * 1000;
    return submissions.filter(
      (sub) =>
        sub.pendingReview &&
        sub.submittedAt &&
        Date.parse(sub.submittedAt) < dayAgo,
    ).length;
  }, [submissions]);

  return (
    <div className="p-4 md:p-8 max-w-7xl mx-auto space-y-6">
      <PageHeader
        title="Copies à corriger"
        description="Consultez les soumissions et procédez à la correction manuelle."
        action={
          <div className="flex flex-wrap gap-2">
            {examFilter !== "ALL" && (
              <Button
                onClick={publishBatch}
                disabled={publishing}
                className="h-11 rounded-xl font-bold"
              >
                <Megaphone className={`w-4 h-4 mr-2 ${publishing ? "animate-pulse" : ""}`} />
                {publishing ? "Publication…" : "Publier la délibération"}
              </Button>
            )}
            <Button
              onClick={fetchSubmissions}
              variant="outline"
              className="h-11 rounded-xl font-bold"
            >
              <RefreshCw className={`w-4 h-4 mr-2 ${loading ? "animate-spin" : ""}`} />
              Actualiser
            </Button>
          </div>
        }
      />

      {overdueCount > 0 && !loading && !error && (
        <div
          role="alert"
          className="flex items-center gap-3 rounded-xl border border-amber-200 bg-amber-50 p-4 text-sm font-medium text-amber-800 dark:border-amber-900 dark:bg-amber-950 dark:text-amber-200"
        >
          <AlertCircle className="w-5 h-5 shrink-0" aria-hidden="true" />
          {overdueCount} copie(s) en attente de correction depuis plus de 24h — pensez à les corriger avant de publier la délibération.
        </div>
      )}

      {/* Filtres */}
      <Card className="p-4 border-slate-100 dark:border-slate-800 shadow-sm">
        <div className="flex flex-col lg:flex-row gap-4">
          <div className="relative flex-1">
            <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-slate-400 dark:text-slate-500" />
            <Input
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Rechercher un candidat…"
              className="pl-10 h-11 rounded-xl bg-white dark:bg-slate-900 border-slate-200 dark:border-slate-700"
            />
          </div>
          <div className="w-full lg:w-72">
            <Select value={examFilter} onValueChange={setExamFilter}>
              <SelectTrigger className="h-11 rounded-xl border-slate-200 bg-white dark:border-slate-700 dark:bg-slate-900" aria-label="Filtrer par examen">
                <SelectValue placeholder="Tous les examens" />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="ALL">Tous les examens</SelectItem>
                {exams.map((exam) => (
                  <SelectItem key={exam.id} value={exam.id}>
                    {exam.name || exam.title || "Examen"}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
          <div className="w-full lg:w-56">
            <Select value={statusFilter} onValueChange={setStatusFilter}>
              <SelectTrigger className="h-11 rounded-xl border-slate-200 bg-white dark:border-slate-700 dark:bg-slate-900" aria-label="Filtrer par statut">
                <SelectValue placeholder="Tous les statuts" />
              </SelectTrigger>
              <SelectContent>
                {STATUS_FILTERS.map((status) => (
                  <SelectItem key={status.value} value={status.value}>
                    {status.label}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
        </div>
      </Card>

      {loading ? (
        <div className="flex flex-col items-center justify-center p-20 text-slate-500 dark:text-slate-400">
          <Loader2 className="w-10 h-10 animate-spin mb-4" />
          <p className="font-bold">Chargement des copies...</p>
        </div>
      ) : error ? (
        <Card role="alert" className="p-12 text-center border-dashed border-2 border-rose-200 dark:border-rose-900">
          <AlertCircle className="w-12 h-12 text-rose-400 mx-auto mb-4" />
          <p className="text-rose-600 dark:text-rose-300 font-bold mb-4">{error}</p>
          <Button variant="outline" onClick={fetchSubmissions}>Réessayer</Button>
        </Card>
      ) : filtered.length === 0 ? (
        <Card className="p-20 text-center border-dashed border-2 border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900">
          <AlertCircle className="w-12 h-12 text-slate-300 dark:text-slate-600 mx-auto mb-4" />
          <p className="text-slate-500 dark:text-slate-400 font-bold">Aucune copie trouvée.</p>
        </Card>
      ) : (
        <Card className="border-slate-100 dark:border-slate-800 shadow-sm overflow-hidden">
          {/* Vue Bureau (Tableau) */}
          <div className="hidden lg:block overflow-x-auto">
            <Table>
              <TableHeader>
                <TableRow className="bg-slate-50/80 hover:bg-slate-50/80 dark:bg-slate-800/60 dark:hover:bg-slate-800/60">
                  <TableHead className="font-bold text-slate-500 dark:text-slate-400 text-xs">
                    Candidat
                  </TableHead>
                  <TableHead className="font-bold text-slate-500 dark:text-slate-400 text-xs">
                    Examen
                  </TableHead>
                  <TableHead className="font-bold text-slate-500 dark:text-slate-400 text-xs">
                    Soumis le
                  </TableHead>
                  <TableHead className="font-bold text-slate-500 dark:text-slate-400 text-xs">
                    Score
                  </TableHead>
                  <TableHead className="font-bold text-slate-500 dark:text-slate-400 text-xs">
                    Moyenne
                  </TableHead>
                  <TableHead className="font-bold text-slate-500 dark:text-slate-400 text-xs">
                    Statut
                  </TableHead>
                  <TableHead className="text-right font-bold text-slate-500 dark:text-slate-400 text-xs">
                    Action
                  </TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {filtered.map((sub) => (
                  <TableRow key={sub.id} className="hover:bg-slate-50/60 dark:hover:bg-slate-800/40">
                    <TableCell>
                      <p className="font-bold text-slate-900 dark:text-slate-100">
                        {sub.candidate.name || "Candidat"}
                      </p>
                      <p className="text-xs text-slate-500 dark:text-slate-400">{sub.candidate.email}</p>
                    </TableCell>
                    <TableCell className="font-medium text-slate-700 dark:text-slate-200">
                      {sub.exam.name || sub.exam.title || "Examen"}
                    </TableCell>
                    <TableCell className="text-slate-500 dark:text-slate-400">
                      {formatDate(sub.submittedAt || sub.startedAt, "--")}
                    </TableCell>
                    <TableCell className="font-bold text-slate-700 dark:text-slate-200">
                      {Math.round(sub.totalScore * 100) / 100}
                      <span className="text-slate-500 dark:text-slate-400">/{sub.maxScore}</span>
                    </TableCell>
                    <TableCell className="font-bold text-slate-700 dark:text-slate-200">
                      {sub.completed
                        ? `${(Math.round(sub.finalScore * 100) / 100).toFixed(2)}%`
                        : "--"}
                    </TableCell>
                    <TableCell>{statusBadge(sub)}</TableCell>
                    <TableCell className="text-right">
                      <Button asChild size="sm" variant="outline" className="rounded-xl">
                        <Link href={`/admin/submissions/${sub.id}`}>
                          <Eye className="w-4 h-4 mr-1" />
                          Corriger
                        </Link>
                      </Button>
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </div>

          {/* Vue Mobile (Cartes) */}
          <div className="divide-y divide-slate-100 dark:divide-slate-800 lg:hidden">
            {filtered.map((sub) => (
              <div key={sub.id} className="p-4 space-y-3 bg-white dark:bg-slate-900 hover:bg-slate-50 dark:hover:bg-slate-800 transition-colors">
                <div className="flex items-start justify-between gap-3">
                  <div className="min-w-0">
                    <p className="font-bold text-slate-900 dark:text-slate-100 truncate">
                      {sub.candidate.name || "Candidat"}
                    </p>
                    <p className="text-xs text-slate-500 dark:text-slate-400 truncate">{sub.candidate.email}</p>
                  </div>
                  {statusBadge(sub)}
                </div>
                <div className="text-sm font-medium text-slate-700 dark:text-slate-200 truncate">
                  {sub.exam.name || sub.exam.title || "Examen"}
                </div>
                <div className="flex items-center justify-between text-xs text-slate-500 dark:text-slate-400">
                  <span>Soumis le {formatDate(sub.submittedAt || sub.startedAt, "--")}</span>
                </div>
                <div className="flex items-center justify-between">
                  <div className="text-sm">
                    <span className="font-bold text-slate-700 dark:text-slate-200">
                      {Math.round(sub.totalScore * 100) / 100}
                    </span>
                    <span className="text-slate-500 dark:text-slate-400">/{sub.maxScore}</span>
                    <span className="mx-2 text-slate-300 dark:text-slate-700">|</span>
                    <span className="font-bold text-slate-700 dark:text-slate-200">
                      {sub.completed
                        ? `${(Math.round(sub.finalScore * 100) / 100).toFixed(2)}%`
                        : "--"}
                    </span>
                  </div>
                  <Button asChild size="sm" variant="outline" className="rounded-xl">
                    <Link href={`/admin/submissions/${sub.id}`}>
                      <Eye className="w-4 h-4 mr-1" />
                      Corriger
                    </Link>
                  </Button>
                </div>
              </div>
            ))}
          </div>
        </Card>
      )}
    </div>
  );
}
