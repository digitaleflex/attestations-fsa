"use client";

import React, { useCallback, useEffect, useMemo, useState } from "react";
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
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  Loader2,
  RefreshCw,
  Search,
  ScrollText,
} from "lucide-react";
import { toast } from "sonner";
import { apiFetch } from "@/lib/api-client";
import { PageHeader } from "@/components/admin/PageHeader";
import { formatDateTime } from "@/lib/admin/format";
import { cn } from "@/lib/utils";

// Actions les plus surveillées ; « ALL » laisse le serveur sans filtre.
const ACTION_FILTERS = [
  "EXAM_STARTED",
  "EXAM_SUBMITTED",
  "EXAM_SESSION_EXPIRED",
  "EXAM_SESSION_TIME_EXTENDED",
  "GRADE_EXAM",
  "PUBLISH_RESULTS",
  "IDENTITY_SUBMIT",
  "IDENTITY_VERIFY",
  "IDENTITY_REJECT",
  "ATTESTATION_ISSUE_STATE",
  "EXAM_AUTO_OPENED",
  "EXAM_UPDATED",
] as const;

interface AuditActor {
  id: string;
  name: string | null;
  email: string | null;
}

interface AuditRow {
  id: string;
  timestamp: string;
  action: string;
  resource: string;
  resourceId: string;
  oldValue: unknown;
  newValue: unknown;
  ipAddress: string | null;
  user: AuditActor | null;
}

interface AuditResponse {
  logs: AuditRow[];
  total: number;
  page: number;
  pageSize: number;
}

const PAGE_SIZE = 20;

function pretty(value: unknown): string {
  if (value == null) return "—";
  try {
    return JSON.stringify(value, null, 2);
  } catch {
    return String(value);
  }
}

export default function AdminAuditPage() {
  const [logs, setLogs] = useState<AuditRow[]>([]);
  const [total, setTotal] = useState(0);
  const [page, setPage] = useState(1);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [actionFilter, setActionFilter] = useState("ALL");
  const [search, setSearch] = useState("");
  const [appliedSearch, setAppliedSearch] = useState("");
  const [from, setFrom] = useState("");
  const [to, setTo] = useState("");
  const [openId, setOpenId] = useState<string | null>(null);

  const totalPages = useMemo(
    () => Math.max(1, Math.ceil(total / PAGE_SIZE)),
    [total],
  );

  const fetchLogs = useCallback(
    async (nextPage: number) => {
      setLoading(true);
      setError(null);
      try {
        const params = new URLSearchParams({
          page: String(nextPage),
          pageSize: String(PAGE_SIZE),
        });
        if (actionFilter !== "ALL") params.set("action", actionFilter);
        if (appliedSearch.trim()) params.set("search", appliedSearch.trim());
        if (from) params.set("from", from);
        if (to) params.set("to", to);
        const data = await apiFetch<AuditResponse>(
          `/api/admin/audit?${params.toString()}`,
          {},
          false,
        );
        setLogs(Array.isArray(data.logs) ? data.logs : []);
        setTotal(typeof data.total === "number" ? data.total : 0);
        setPage(nextPage);
      } catch {
        toast.error("Impossible de charger le journal d'audit");
        setError("Impossible de charger le journal d'audit.");
        setLogs([]);
      } finally {
        setLoading(false);
      }
    },
    [actionFilter, appliedSearch, from, to],
  );

  useEffect(() => {
    fetchLogs(1);
  }, [fetchLogs]);

  return (
    <div className="p-4 md:p-8 max-w-7xl mx-auto space-y-6">
      <PageHeader
        title="Journal d'audit"
        description="Traçabilité complète : examens, corrections, identités, attestations. Les attestations restent verrouillées tant que la délibération n'est pas publiée."
        action={
          <Button
            onClick={() => fetchLogs(page)}
            variant="outline"
            className="h-11 rounded-xl font-bold"
          >
            <RefreshCw className={cn("w-4 h-4 mr-2", loading && "animate-spin")} />
            Actualiser
          </Button>
        }
      />

      <Card className="p-4 border-slate-100 dark:border-slate-800 shadow-sm">
        <form
          className="flex flex-col lg:flex-row gap-4"
          onSubmit={(event) => {
            event.preventDefault();
            setAppliedSearch(search);
          }}
        >
          <div className="relative flex-1">
            <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-slate-400" />
            <Input
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Acteur, e-mail ou ID de ressource…"
              className="pl-10 h-11 rounded-xl"
              aria-label="Rechercher dans le journal"
            />
          </div>
          <div className="w-full lg:w-64">
            <Select value={actionFilter} onValueChange={setActionFilter}>
              <SelectTrigger className="h-11 rounded-xl" aria-label="Filtrer par action">
                <SelectValue placeholder="Toutes les actions" />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="ALL">Toutes les actions</SelectItem>
                {ACTION_FILTERS.map((action) => (
                  <SelectItem key={action} value={action}>
                    {action}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
          <div className="flex gap-2">
            <Input
              type="date"
              value={from}
              onChange={(e) => setFrom(e.target.value)}
              className="h-11 rounded-xl"
              aria-label="Depuis le"
            />
            <Input
              type="date"
              value={to}
              onChange={(e) => setTo(e.target.value)}
              className="h-11 rounded-xl"
              aria-label="Jusqu'au"
            />
          </div>
          <Button type="submit" className="h-11 rounded-xl font-bold">
            Filtrer
          </Button>
        </form>
      </Card>

      {loading ? (
        <div className="flex flex-col items-center justify-center p-20 text-slate-500">
          <Loader2 className="w-10 h-10 animate-spin mb-4" />
          <p className="font-bold">Chargement du journal…</p>
        </div>
      ) : error ? (
        <Card role="alert" className="p-12 text-center border-dashed border-2 border-rose-200">
          <AlertCircle className="w-12 h-12 text-rose-400 mx-auto mb-4" />
          <p className="text-rose-600 font-bold mb-4">{error}</p>
          <Button variant="outline" onClick={() => fetchLogs(page)}>Réessayer</Button>
        </Card>
      ) : logs.length === 0 ? (
        <Card className="p-20 text-center border-dashed border-2 border-slate-200 bg-slate-50">
          <ScrollText className="w-12 h-12 text-slate-300 mx-auto mb-4" />
          <p className="text-slate-500 font-bold">Aucune entrée pour ces filtres.</p>
        </Card>
      ) : (
        <Card className="border-slate-100 shadow-sm overflow-hidden">
          <div className="overflow-x-auto">
            <Table>
              <TableHeader>
                <TableRow className="bg-slate-50/80 hover:bg-slate-50/80">
                  <TableHead className="font-bold text-xs">Date</TableHead>
                  <TableHead className="font-bold text-xs">Action</TableHead>
                  <TableHead className="font-bold text-xs">Acteur</TableHead>
                  <TableHead className="font-bold text-xs">Ressource</TableHead>
                  <TableHead className="text-right font-bold text-xs">Détail</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {logs.map((row) => (
                  <React.Fragment key={row.id}>
                    <TableRow className="hover:bg-slate-50/60">
                      <TableCell className="whitespace-nowrap text-slate-500">
                        {formatDateTime(row.timestamp, "--")}
                      </TableCell>
                      <TableCell>
                        <span className="inline-flex rounded-full border border-slate-200 bg-slate-100 px-3 py-1 text-xs font-bold text-slate-700">
                          {row.action}
                        </span>
                      </TableCell>
                      <TableCell>
                        <p className="font-bold text-slate-900">{row.user?.name || "—"}</p>
                        <p className="text-xs text-slate-500">{row.user?.email || row.user?.id || ""}</p>
                      </TableCell>
                      <TableCell className="text-slate-700">
                        {row.resource}
                        <span className="block max-w-48 truncate font-mono text-xs text-slate-500">
                          {row.resourceId}
                        </span>
                      </TableCell>
                      <TableCell className="text-right">
                        <Button
                          size="sm"
                          variant="outline"
                          className="rounded-xl"
                          onClick={() => setOpenId(openId === row.id ? null : row.id)}
                          aria-expanded={openId === row.id}
                        >
                          <ChevronDown
                            className={cn("w-4 h-4 transition-transform", openId === row.id && "rotate-180")}
                          />
                        </Button>
                      </TableCell>
                    </TableRow>
                    {openId === row.id && (
                      <TableRow className="bg-slate-50/60 hover:bg-slate-50/60">
                        <TableCell colSpan={5}>
                          <div className="grid gap-2 md:grid-cols-2">
                            <div>
                              <p className="text-xs font-bold text-slate-500 mb-1">Avant</p>
                              <pre className="max-h-48 overflow-auto rounded-lg bg-white p-3 text-xs text-slate-700 border">
                                {pretty(row.oldValue)}
                              </pre>
                            </div>
                            <div>
                              <p className="text-xs font-bold text-slate-500 mb-1">Après</p>
                              <pre className="max-h-48 overflow-auto rounded-lg bg-white p-3 text-xs text-slate-700 border">
                                {pretty(row.newValue)}
                              </pre>
                            </div>
                          </div>
                          {row.ipAddress && (
                            <p className="mt-2 font-mono text-xs text-slate-400">IP : {row.ipAddress}</p>
                          )}
                        </TableCell>
                      </TableRow>
                    )}
                  </React.Fragment>
                ))}
              </TableBody>
            </Table>
          </div>
          <div className="flex items-center justify-between border-t p-4">
            <p className="text-sm text-slate-500">
              Page {page} / {totalPages} — {total} entrée(s)
            </p>
            <div className="flex gap-2">
              <Button
                variant="outline"
                size="sm"
                className="rounded-xl"
                disabled={page <= 1 || loading}
                onClick={() => fetchLogs(page - 1)}
                aria-label="Page précédente"
              >
                <ChevronLeft className="w-4 h-4" />
              </Button>
              <Button
                variant="outline"
                size="sm"
                className="rounded-xl"
                disabled={page >= totalPages || loading}
                onClick={() => fetchLogs(page + 1)}
                aria-label="Page suivante"
              >
                <ChevronRight className="w-4 h-4" />
              </Button>
            </div>
          </div>
        </Card>
      )}
    </div>
  );
}
