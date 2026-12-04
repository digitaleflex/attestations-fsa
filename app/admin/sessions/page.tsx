"use client";

import React, { useCallback, useEffect, useMemo, useState } from "react";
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
  AlertCircle,
  ChevronLeft,
  ChevronRight,
  Clock,
  Eye,
  Loader2,
  RefreshCw,
  Search,
} from "lucide-react";
import { toast } from "sonner";
import { apiFetch } from "@/lib/api-client";
import { PageHeader } from "@/components/admin/PageHeader";
import { formatDate } from "@/lib/admin/format";
import { STATUS_TONE_CLASSES, type StatusMeta } from "@/lib/admin/status";
import { cn } from "@/lib/utils";

type LiveStatus =
  | "DRAFT"
  | "IN_PROGRESS"
  | "PENDING_REVIEW"
  | "GRADED"
  | "EXPIRED"
  | "ABANDONED";

interface DraftMeta {
  synced: boolean;
  lastSync: string | null;
  currentPart: number | null;
  answeredCount: number;
  stale: boolean;
  reason: string | null;
  warning: string | null;
  progress: Array<{ order: number; answered: number; total: number }>;
}

interface LiveSessionRow {
  id: string;
  status: LiveStatus;
  startedAt: string;
  submittedAt: string | null;
  expiresAt: string | null;
  candidate: { id: string; name: string | null; email: string };
  exam: {
    id: string;
    name: string;
    formationId: string | null;
    formationName: string | null;
  };
  draft: DraftMeta;
  canReadDraft: boolean;
}

const STATUS_FILTERS: Array<{ value: string; label: string }> = [
  { value: "ALL", label: "Toutes les catégories" },
  { value: "DRAFT", label: "Brouillons synchronisés" },
  { value: "IN_PROGRESS", label: "En cours (non synchronisés)" },
  { value: "PENDING_REVIEW", label: "Copies soumises" },
  { value: "GRADED", label: "Copies corrigées" },
  { value: "EXPIRED", label: "Sessions expirées" },
  { value: "ABANDONED", label: "Sessions abandonnées" },
];

const STATUS_META: Record<LiveStatus, StatusMeta> = {
  DRAFT: { label: "Brouillon synchronisé", tone: "info" },
  IN_PROGRESS: { label: "En cours", tone: "warning" },
  PENDING_REVIEW: { label: "Soumise — à corriger", tone: "warning" },
  GRADED: { label: "Corrigée", tone: "success" },
  EXPIRED: { label: "Expirée", tone: "danger" },
  ABANDONED: { label: "Abandonnée", tone: "neutral" },
};

function StatusBadge({ status }: { status: LiveStatus }) {
  const meta = STATUS_META[status] ?? { label: status, tone: "neutral" };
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

interface PageResponse {
  sessions?: LiveSessionRow[];
  stats?: Record<string, number>;
  pagination?: { page: number; pageSize: number; total: number; totalPages: number };
}

export default function AdminLiveSessionsPage() {
  const [sessions, setSessions] = useState<LiveSessionRow[]>([]);
  const [stats, setStats] = useState<Record<string, number>>({});
  const [pagination, setPagination] = useState({
    page: 1,
    pageSize: 20,
    total: 0,
    totalPages: 1,
  });
  const [exams, setExams] = useState<Array<{ id: string; name: string }>>([]);
  const [formations, setFormations] = useState<Array<{ id: string; name: string }>>([]);
  const [examFilter, setExamFilter] = useState("ALL");
  const [formationFilter, setFormationFilter] = useState("ALL");
  const [statusFilter, setStatusFilter] = useState("ALL");
  const [search, setSearch] = useState("");
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const fetchSessions = useCallback(async (page = 1) => {
    setLoading(true);
    setError(null);
    try {
      const params = new URLSearchParams({ page: String(page), pageSize: "20" });
      if (examFilter !== "ALL") params.set("examId", examFilter);
      if (formationFilter !== "ALL") params.set("formationId", formationFilter);
      if (statusFilter !== "ALL") params.set("status", statusFilter);
      if (search.trim()) params.set("candidate", search.trim());
      const data = await apiFetch<PageResponse>(
        `/api/admin/sessions?${params.toString()}`,
        {},
        false,
      );
      setSessions(Array.isArray(data.sessions) ? data.sessions : []);
      setStats(data.stats ?? {});
      setPagination(
        data.pagination ?? { page, pageSize: 20, total: 0, totalPages: 1 },
      );
    } catch {
      toast.error("Impossible de charger les sessions actives");
      setError("Impossible de charger les sessions actives.");
      setSessions([]);
    } finally {
      setLoading(false);
    }
  }, [examFilter, formationFilter, statusFilter, search]);

  useEffect(() => {
    // Tout changement de filtre repart de la page 1.
    fetchSessions(1);
  }, [fetchSessions]);

  useEffect(() => {
    const loadOptions = async () => {
      try {
        const [examData, formationData] = await Promise.all([
          apiFetch<Array<{ id: string; name: string }>>("/api/admin/exams", {}, false),
          apiFetch<Array<{ id: string; name: string }>>("/api/formations", {}, false),
        ]);
        setExams(Array.isArray(examData) ? examData : []);
        setFormations(Array.isArray(formationData) ? formationData : []);
      } catch {
        // Les filtres textuel et statut restent utilisables.
      }
    };
    loadOptions();
  }, []);

  const resetAndFetch = (update: () => void) => {
    update();
    setPagination((p) => ({ ...p, page: 1 }));
  };

  const goToPage = (page: number) => {
    setPagination((p) => ({ ...p, page }));
    fetchSessions(page);
  };

  const summary = useMemo(
    () => [
      { label: "Brouillons", value: stats.DRAFT ?? 0 },
      { label: "En cours", value: stats.IN_PROGRESS ?? 0 },
      { label: "Soumises", value: stats.PENDING_REVIEW ?? 0 },
      { label: "Corrigées", value: stats.GRADED ?? 0 },
      { label: "Expirées", value: stats.EXPIRED ?? 0 },
    ],
    [stats],
  );

  return (
    <div className="p-4 md:p-8 max-w-7xl mx-auto space-y-6">
      <PageHeader
        title="Sessions actives"
        description="Suivre les candidats en composition sans confondre brouillon synchronisé et copie soumise."
        action={
          <Button
            variant="outline"
            className="h-11 rounded-xl font-bold"
            onClick={() => fetchSessions(pagination.page)}
          >
            <RefreshCw className={cn("w-4 h-4 mr-2", loading && "animate-spin")} />
            Actualiser
          </Button>
        }
      />

      <div className="grid grid-cols-2 md:grid-cols-5 gap-3">
        {summary.map((item) => (
          <Card key={item.label} className="p-4 border-slate-100 dark:border-slate-800">
            <p className="text-xs font-bold uppercase tracking-wide text-slate-500 dark:text-slate-400">
              {item.label}
            </p>
            <p className="text-2xl font-black text-slate-900 dark:text-slate-100">
              {item.value}
            </p>
          </Card>
        ))}
      </div>

      <Card className="p-4 border-slate-100 dark:border-slate-800 shadow-sm">
        <div className="flex flex-col lg:flex-row gap-4">
          <div className="relative flex-1">
            <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-slate-400" />
            <Input
              value={search}
              onChange={(e) => resetAndFetch(() => setSearch(e.target.value))}
              placeholder="Rechercher un candidat…"
              className="pl-10 h-11 rounded-xl"
              aria-label="Rechercher un candidat"
            />
          </div>
          <Select
            value={examFilter}
            onValueChange={(value) => resetAndFetch(() => setExamFilter(value))}
          >
            <SelectTrigger className="h-11 rounded-xl lg:w-56" aria-label="Filtrer par examen">
              <SelectValue placeholder="Tous les examens" />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="ALL">Tous les examens</SelectItem>
              {exams.map((exam) => (
                <SelectItem key={exam.id} value={exam.id}>
                  {exam.name}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
          <Select
            value={formationFilter}
            onValueChange={(value) => resetAndFetch(() => setFormationFilter(value))}
          >
            <SelectTrigger className="h-11 rounded-xl lg:w-56" aria-label="Filtrer par formation">
              <SelectValue placeholder="Toutes les formations" />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="ALL">Toutes les formations</SelectItem>
              {formations.map((formation) => (
                <SelectItem key={formation.id} value={formation.id}>
                  {formation.name}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
          <Select
            value={statusFilter}
            onValueChange={(value) => resetAndFetch(() => setStatusFilter(value))}
          >
            <SelectTrigger className="h-11 rounded-xl lg:w-64" aria-label="Filtrer par statut">
              <SelectValue placeholder="Toutes les catégories" />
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
      </Card>

      {loading ? (
        <div className="flex flex-col items-center justify-center p-20 text-slate-500">
          <Loader2 className="w-10 h-10 animate-spin mb-4" />
          <p className="font-bold">Chargement des sessions...</p>
        </div>
      ) : error ? (
        <Card role="alert" className="p-12 text-center border-dashed border-2 border-rose-200">
          <AlertCircle className="w-12 h-12 text-rose-400 mx-auto mb-4" />
          <p className="text-rose-600 font-bold mb-4">{error}</p>
          <Button variant="outline" onClick={() => fetchSessions(pagination.page)}>
            Réessayer
          </Button>
        </Card>
      ) : sessions.length === 0 ? (
        <Card className="p-20 text-center border-dashed border-2">
          <AlertCircle className="w-12 h-12 text-slate-300 mx-auto mb-4" />
          <p className="text-slate-500 font-bold">Aucune session trouvée.</p>
        </Card>
      ) : (
        <Card className="border-slate-100 dark:border-slate-800 shadow-sm overflow-hidden">
          <div className="hidden lg:block overflow-x-auto">
            <Table>
              <TableHeader>
                <TableRow className="bg-slate-50/80 dark:bg-slate-800/60">
                  <TableHead className="text-xs font-bold">Candidat</TableHead>
                  <TableHead className="text-xs font-bold">Examen / formation</TableHead>
                  <TableHead className="text-xs font-bold">Catégorie</TableHead>
                  <TableHead className="text-xs font-bold">Progression</TableHead>
                  <TableHead className="text-xs font-bold">Dernière synchro</TableHead>
                  <TableHead className="text-right text-xs font-bold">Action</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {sessions.map((session) => (
                  <TableRow key={session.id} className="hover:bg-slate-50/60">
                    <TableCell>
                      <p className="font-bold text-slate-900 dark:text-slate-100">
                        {session.candidate.name || "Candidat"}
                      </p>
                      <p className="text-xs text-slate-500">{session.candidate.email}</p>
                    </TableCell>
                    <TableCell>
                      <p className="font-medium">{session.exam.name}</p>
                      <p className="text-xs text-slate-500">
                        {session.exam.formationName ?? "—"}
                      </p>
                    </TableCell>
                    <TableCell>
                      <StatusBadge status={session.status} />
                      {session.submittedAt && (
                        <p className="text-xs text-slate-500 mt-1">
                          Soumise le {formatDate(session.submittedAt, "--")}
                        </p>
                      )}
                    </TableCell>
                    <TableCell>
                      <p className="text-sm font-bold">
                        {session.draft.answeredCount} réponse(s)
                        {session.draft.currentPart
                          ? ` · partie ${session.draft.currentPart}`
                          : ""}
                      </p>
                      <p className="text-xs text-slate-500">
                        {session.draft.progress
                          .filter((part) => part.total > 0)
                          .map((part) => `P${part.order}: ${part.answered}/${part.total}`)
                          .join(" · ") || "—"}
                      </p>
                    </TableCell>
                    <TableCell>
                      <p className="flex items-center gap-1 text-sm text-slate-600">
                        <Clock className="w-4 h-4" />
                        {session.draft.lastSync
                          ? formatDate(session.draft.lastSync, "--")
                          : "Jamais synchronisé"}
                      </p>
                      {session.draft.warning && (
                        <p className="flex items-start gap-1 text-xs text-amber-700 dark:text-amber-300 mt-1 max-w-xs">
                          <AlertCircle className="w-3 h-3 shrink-0 mt-0.5" />
                          {session.draft.warning}
                        </p>
                      )}
                    </TableCell>
                    <TableCell className="text-right">
                      <Button asChild size="sm" variant="outline" className="rounded-xl">
                        <Link href={`/admin/sessions/${session.id}`}>
                          <Eye className="w-4 h-4 mr-1" />
                          Détail
                        </Link>
                      </Button>
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </div>

          <div className="divide-y divide-slate-100 lg:hidden">
            {sessions.map((session) => (
              <div key={session.id} className="p-4 space-y-3">
                <div className="flex items-start justify-between gap-3">
                  <div className="min-w-0">
                    <p className="font-bold truncate">{session.candidate.name || "Candidat"}</p>
                    <p className="text-xs text-slate-500 truncate">{session.exam.name}</p>
                  </div>
                  <StatusBadge status={session.status} />
                </div>
                <p className="text-xs text-slate-500">
                  {session.draft.answeredCount} réponse(s) · dernière synchro :{" "}
                  {session.draft.lastSync
                    ? formatDate(session.draft.lastSync, "--")
                    : "jamais"}
                </p>
                {session.draft.warning && (
                  <p className="flex items-start gap-1 text-xs text-amber-700">
                    <AlertCircle className="w-3 h-3 shrink-0 mt-0.5" />
                    {session.draft.warning}
                  </p>
                )}
                <Button asChild size="sm" variant="outline" className="rounded-xl">
                  <Link href={`/admin/sessions/${session.id}`}>
                    <Eye className="w-4 h-4 mr-1" />
                    Détail
                  </Link>
                </Button>
              </div>
            ))}
          </div>
        </Card>
      )}

      <div className="flex items-center justify-between gap-4">
        <p className="text-sm text-slate-500">
          Page {pagination.page} / {pagination.totalPages} — {pagination.total} session(s)
        </p>
        <div className="flex gap-2">
          <Button
            variant="outline"
            size="sm"
            disabled={pagination.page <= 1 || loading}
            onClick={() => goToPage(pagination.page - 1)}
            aria-label="Page précédente"
          >
            <ChevronLeft className="w-4 h-4" />
            Précédent
          </Button>
          <Button
            variant="outline"
            size="sm"
            disabled={pagination.page >= pagination.totalPages || loading}
            onClick={() => goToPage(pagination.page + 1)}
            aria-label="Page suivante"
          >
            Suivant
            <ChevronRight className="w-4 h-4" />
          </Button>
        </div>
      </div>
    </div>
  );
}
