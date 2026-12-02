"use client";

import { useMemo, useState } from "react";
import Link from "next/link";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  CheckCircle2, ChevronLeft, ChevronRight, Clock, Download, Eye, EyeOff, History, Key, Loader2, MailCheck, MailWarning,
  RefreshCw, Search, Send, ShieldAlert, ShieldCheck, Users,
} from "lucide-react";
import { toast } from "sonner";
import { Card } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Skeleton } from "@/components/ui/skeleton";
import { PageHeader } from "@/components/admin/PageHeader";
import { StatCard } from "@/components/admin/StatCard";
import { formatDate, formatDateTime } from "@/lib/admin/format";
import { apiFetch } from "@/lib/api-client";
import { buildFunnel, reminderProgress, sealHealth } from "@/lib/admin/fsa-overview-calc";
import type { FsaOverview, AccountRow } from "@/lib/admin/fsa-overview";

type Row = AccountRow & { fsaCodeMasked?: string | null };
type Overview = FsaOverview & { attention: FsaOverview["attention"] & { unverifiedTotal: number | null; codesTotal: number | null } };
type AuditLog = { id: string; action: string; type: string | null; details: any; timestamp: string; actor: { id: string; name: string | null; email: string | null } | null };

function Figure({ value, label }: { value: number | null; label: string }) {
  if (value !== null) return <span>{value}</span>;
  return <span><span aria-hidden="true">—</span><span className="sr-only">{label} : indisponible</span></span>;
}
function Section({ id, title, description, children }: { id: string; title: string; description?: string; children: React.ReactNode }) {
  return <section aria-labelledby={id} className="space-y-3"><div><h2 id={id} className="text-lg font-bold text-brand-ink dark:text-slate-100">{title}</h2>{description && <p className="text-sm text-slate-600 dark:text-slate-400">{description}</p>}</div>{children}</section>;
}
function Pager({ page, total, pageSize, onChange }: { page: number; total: number | null; pageSize: number; onChange: (p: number) => void }) {
  const pages = total == null ? null : Math.max(1, Math.ceil(total / pageSize));
  return <div className="flex items-center justify-between gap-2 text-xs text-slate-600 dark:text-slate-400"><span>{total == null ? "Total indisponible" : `${total} compte(s)`}</span><div className="flex items-center gap-2"><Button variant="outline" size="sm" className="h-11 w-11 px-0" aria-label="Page précédente" disabled={page <= 1} onClick={() => onChange(page - 1)}><ChevronLeft className="h-4 w-4" aria-hidden="true" /></Button><span>Page {page}{pages ? ` / ${pages}` : ""}</span><Button variant="outline" size="sm" className="h-11 w-11 px-0" aria-label="Page suivante" disabled={pages != null ? page >= pages : false} onClick={() => onChange(page + 1)}><ChevronRight className="h-4 w-4" aria-hidden="true" /></Button></div></div>;
}

function downloadCsv(rows: Row[], filename: string) {
  const header = ["id","name","email","emailVerified","fsaCodeMasked","fsaCodeSentAt","fsaCodeConfirmedAt","remindersSent","lastReminderAt"];
  const escape = (v: unknown) => `"${String(v ?? "").replace(/"/g, '""')}"`;
  const lines = [header.join(","), ...rows.map((r) => [r.id,r.name,r.email,r.emailVerified,r.fsaCodeMasked ?? "",r.fsaCodeSentAt,r.fsaCodeConfirmedAt,r.remindersSent,r.lastReminderAt].map(escape).join(","))];
  const blob = new Blob([lines.join("\n")], { type: "text/csv;charset=utf-8;" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a"); a.href = url; a.download = filename; a.click(); URL.revokeObjectURL(url);
}

function AccountTable({
  caption, rows, max, mode, revealedCodes, onReveal, selected, onToggleSelect, onResend, sending,
}: {
  caption: string; rows: Row[] | null; max: number; mode: "verification" | "code";
  revealedCodes: Record<string, string>; onReveal: (id: string) => void;
  selected: Record<string, boolean>; onToggleSelect: (id: string) => void;
  onResend: (id: string) => void; sending: boolean;
}) {
  if (rows === null) return <p role="status" className="text-sm text-slate-600 dark:text-slate-400">Liste indisponible pour le moment.</p>;
  if (rows.length === 0) return <p className="text-sm text-slate-600 dark:text-slate-400">Aucun compte à suivre.</p>;
  return (
    <>
      {/* Vue mobile : une carte par compte. Le tableau à 48 rem obligeait à
          défiler horizontalement pour lire une ligne et atteindre l'action. */}
      <div className="space-y-3 md:hidden">
        {rows.map((row) => {
          const revealed = revealedCodes[row.id];
          const hasCode = !!(row.fsaCodeMasked || row.fsaCode || revealed);
          return (
            <article key={row.id} className="rounded-xl border border-slate-200 bg-white p-4 shadow-sm dark:border-slate-800 dark:bg-slate-900">
              <div className="flex items-start gap-3">
                <input
                  type="checkbox"
                  className="mt-0.5 h-6 w-6 shrink-0 accent-brand"
                  aria-label={`Sélectionner ${row.name || row.email}`}
                  checked={!!selected[row.id]}
                  onChange={() => onToggleSelect(row.id)}
                />
                <div className="min-w-0 flex-1">
                  <Link href={`/admin/users/${row.id}`} className="inline-flex min-h-11 items-center font-semibold text-brand-ink hover:underline dark:text-slate-100">
                    {row.name || "Sans nom"}
                  </Link>
                  <p className="truncate text-xs text-slate-600 dark:text-slate-400">{row.email}</p>
                  {mode === "code" && !row.emailVerified && (
                    <span className="mt-1 inline-block rounded-md bg-amber-100 px-1.5 py-0.5 text-xs font-bold text-amber-800 dark:bg-amber-950 dark:text-amber-300">
                      E-mail non confirmé
                    </span>
                  )}
                </div>
              </div>

              <div className="mt-3 grid grid-cols-2 gap-3 text-xs">
                <div className="col-span-2 rounded-lg bg-slate-50 px-3 py-2.5 dark:bg-slate-800/60">
                  <div className="flex items-center justify-between gap-2">
                    <div className="min-w-0">
                      <p className="font-semibold text-slate-600 dark:text-slate-300">Code FSA</p>
                      <p className="truncate font-mono text-sm text-slate-800 dark:text-slate-100">
                        {revealed || row.fsaCodeMasked || "—"}
                      </p>
                    </div>
                    {hasCode && !revealed && (
                      <Button
                        variant="ghost"
                        size="icon"
                        className="h-11 w-11 shrink-0"
                        onClick={() => onReveal(row.id)}
                        aria-label={`Révéler le code de ${row.name || row.email}`}
                      >
                        <Eye className="h-4 w-4" aria-hidden="true" />
                      </Button>
                    )}
                    {revealed && <EyeOff className="h-4 w-4 shrink-0 text-slate-500" aria-label="Code révélé" />}
                  </div>
                  {row.fsaCodeConfirmedAt && (
                    <span className="mt-1 inline-block text-xs font-semibold text-emerald-700 dark:text-emerald-300">Utilisé</span>
                  )}
                </div>
                <div>
                  <p className="font-semibold text-slate-600 dark:text-slate-300">
                    {mode === "code" ? "Code envoyé le" : "Inscrit le"}
                  </p>
                  <p className="mt-0.5 text-slate-700 dark:text-slate-200">
                    {mode === "code" && !row.since ? "Pas encore" : formatDate(row.since)}
                  </p>
                </div>
                <div>
                  <p className="font-semibold text-slate-600 dark:text-slate-300">Rappels</p>
                  <p className="mt-0.5 font-semibold tabular-nums text-slate-800 dark:text-slate-100">
                    {reminderProgress(row.remindersSent, max)}
                  </p>
                </div>
                <div className="col-span-2">
                  <p className="font-semibold text-slate-600 dark:text-slate-300">Dernier rappel</p>
                  <p className="mt-0.5 text-slate-700 dark:text-slate-200">
                    {row.lastReminderAt ? formatDateTime(row.lastReminderAt) : "Aucun"}
                  </p>
                </div>
              </div>
            </article>
          );
        })}
      </div>

      <div
        className="hidden overflow-x-auto rounded-xl border border-slate-200 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand md:block dark:border-slate-800"
        tabIndex={0}
        role="region"
        aria-label={`${caption} — tableau`}
      >
      <table className="w-full min-w-[48rem] text-left text-sm">
        <caption className="sr-only">{caption}</caption>
        <thead className="bg-slate-50 text-xs font-bold text-slate-600 dark:bg-slate-800 dark:text-slate-300">
          <tr>
            <th scope="col" className="px-3 py-2">Sel.</th>
            <th scope="col" className="px-3 py-2">Candidat</th>
            <th scope="col" className="px-3 py-2">Code FSA</th>
            <th scope="col" className="px-3 py-2">{mode === "code" ? "Code envoyé le" : "Inscrit le"}</th>
            <th scope="col" className="px-3 py-2">Rappels</th>
            <th scope="col" className="px-3 py-2">Dernier rappel</th>
            <th scope="col" className="px-3 py-2"><span className="sr-only">Action</span></th>
          </tr>
        </thead>
        <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
          {rows.map((row) => {
            const revealed = revealedCodes[row.id];
            const hasCode = !!(row.fsaCodeMasked || row.fsaCode || revealed);
            return (
              <tr key={row.id}>
                <td className="px-3 py-2"><input type="checkbox" className="h-6 w-6 accent-brand" aria-label={`Sélectionner ${row.name || row.email}`} checked={!!selected[row.id]} onChange={() => onToggleSelect(row.id)} /></td>
                <td className="px-3 py-2">
                  <Link href={`/admin/users/${row.id}`} className="font-semibold text-brand-ink hover:underline dark:text-slate-100">{row.name || "Sans nom"}</Link>
                  <span className="block truncate text-xs text-slate-600 dark:text-slate-400">{row.email}</span>
                  {mode === "code" && !row.emailVerified && <span className="mt-0.5 inline-block rounded-md bg-amber-100 px-1.5 py-0.5 text-xs font-bold text-amber-800 dark:bg-amber-950 dark:text-amber-300">E-mail non confirmé</span>}
                </td>
                <td className="px-3 py-2">
                  <div className="flex items-center gap-2">
                    <span className="font-mono text-xs text-slate-700 dark:text-slate-300">{revealed || row.fsaCodeMasked || "—"}</span>
                    {hasCode && !revealed && <Button variant="ghost" size="icon" className="h-11 w-11 shrink-0" onClick={() => onReveal(row.id)} aria-label={`Révéler le code de ${row.name || row.email}`}><Eye className="h-4 w-4" aria-hidden="true" /></Button>}
                    {revealed && <EyeOff className="w-3.5 h-3.5 text-slate-400" aria-label="Code révélé" />}
                  </div>
                  {row.fsaCodeConfirmedAt && <span className="text-xs text-emerald-700 dark:text-emerald-300">Utilisé</span>}
                </td>
                <td className="px-3 py-2 text-slate-700 dark:text-slate-300">{mode === "code" && !row.since ? "Pas encore" : formatDate(row.since)}</td>
                <td className="px-3 py-2 font-semibold tabular-nums text-slate-800 dark:text-slate-200">{reminderProgress(row.remindersSent, max)}</td>
                <td className="px-3 py-2 text-slate-700 dark:text-slate-300">{row.lastReminderAt ? formatDateTime(row.lastReminderAt) : "Aucun"}</td>
                <td className="px-3 py-2 whitespace-nowrap">
                  <Button
                    variant="outline" size="sm" className="h-8 rounded-lg text-xs"
                    disabled={sending}
                    onClick={() => onResend(row.id)}
                    aria-label={mode === "code" ? `Renvoyer le code FSA à ${row.name || row.email}` : `Renvoyer le lien de vérification à ${row.name || row.email}`}
                  >
                    <Send className="w-3.5 h-3.5 mr-1" aria-hidden="true" />Renvoyer
                  </Button>
                </td>
              </tr>
            );
          })}
        </tbody>
        </table>
      </div>
    </>
  );
}

export default function FsaCodesOverviewPage() {
  const queryClient = useQueryClient();
  const [search, setSearch] = useState("");
  const [q, setQ] = useState("");
  const [codesPage, setCodesPage] = useState(1);
  const [verifyPage, setVerifyPage] = useState(1);
  const [revealedCodes, setRevealedCodes] = useState<Record<string, string>>({});
  const [selected, setSelected] = useState<Record<string, boolean>>({});
  const pageSize = 15;

  const { data, isLoading, isError, refetch, isFetching } = useQuery<Overview>({
    queryKey: ["admin-codes-fsa", q, codesPage, verifyPage, pageSize],
    queryFn: () => apiFetch<Overview>(`/api/admin/codes-fsa?q=${encodeURIComponent(q)}&codesPage=${codesPage}&verifyPage=${verifyPage}&pageSize=${pageSize}`, {}, false),
  });
  const audit = useQuery<{ logs: AuditLog[] }>({
    queryKey: ["admin-codes-fsa-audit"],
    queryFn: () => apiFetch<{ logs: AuditLog[] }>("/api/admin/codes-fsa/audit", {}, false),
  });

  const action = useMutation({
    mutationFn: async (payload: { action: string; dryRun?: boolean; confirm?: boolean; userIds?: string[] }) =>
      apiFetch<any>("/api/admin/codes-fsa", { method: "POST", body: JSON.stringify(payload) }, false),
    onSuccess: (res) => {
      queryClient.invalidateQueries({ queryKey: ["admin-codes-fsa"] });
      queryClient.invalidateQueries({ queryKey: ["admin-codes-fsa-audit"] });
      const prefix = res.dryRun ? "Dry-run" : "Envoi";
      const parts: string[] = [];
      if (res.verification) parts.push(`vérification: ${res.verification.sent ?? 0}`);
      if (res.codes) parts.push(`codes initiaux: ${res.codes.initial ?? 0}, rappels: ${res.codes.reminders ?? 0}`);
      const failed = (res.codes?.failed ?? 0) + (res.verification?.failed ?? 0);
      if (failed) parts.push(`échecs: ${failed}`);
      const sent = (res.verification?.sent ?? 0) + (res.codes?.initial ?? 0) + (res.codes?.reminders ?? 0);
      if (!res.dryRun && res.targeted && sent === 0) {
        toast.warning("Aucun e-mail envoyé", {
          description: "Compte déjà à jour (vérifié / code utilisé), plafond de rappels atteint, e-mail non vérifié (pour un code FSA), ou compte inactif / banni.",
        });
        setSelected({});
        return;
      }
      toast.success(`${prefix} terminé${res.targeted ? " (ciblé)" : ""}`, { description: parts.join(" · ") || "Aucune action" });
      setSelected({});
    },
    onError: (e: any) => toast.error(e?.message || "Action impossible"),
  });

  const reveal = useMutation({
    mutationFn: async ({ userId, reason }: { userId: string; reason: string }) =>
      apiFetch<{ ok: boolean; userId: string; fsaCode: string | null }>("/api/admin/codes-fsa", { method: "POST", body: JSON.stringify({ action: "reveal", userId, reason }) }, false),
    onSuccess: (res) => {
      queryClient.invalidateQueries({ queryKey: ["admin-codes-fsa-audit"] });
      if (res.fsaCode) setRevealedCodes((s) => ({ ...s, [res.userId]: res.fsaCode as string }));
      else toast.error("Aucun code FSA pour ce compte");
    },
    onError: () => toast.error("Impossible de révéler le code"),
  });

  const selectedIds = useMemo(() => Object.keys(selected).filter((k) => selected[k]), [selected]);
  const runAction = (payload: { action: string; dryRun?: boolean }, targeted: boolean) => {
    const userIds = targeted ? selectedIds : undefined;
    if (targeted && !userIds?.length) { toast.error("Sélectionnez au moins un compte"); return; }
    if (!payload.dryRun) {
      const label = payload.action === "send-verification" ? "envoyer les rappels de vérification" : payload.action === "send-codes" ? "envoyer les codes/rappels FSA" : "envoyer toutes les actions FSA";
      const scope = targeted ? ` pour ${userIds!.length} compte(s) sélectionné(s) (envoi immédiat, sans attendre le délai de 70 h)` : " pour tous les comptes éligibles (respecte le délai de 70 h entre deux envois)";
      if (!window.confirm(`Confirmer l'action réelle : ${label}${scope} ?`)) return;
      action.mutate({ ...payload, confirm: true, userIds });
      return;
    }
    action.mutate({ ...payload, userIds });
  };

  const onReveal = (id: string) => {
    const reason = window.prompt("Motif de la révélation du code FSA (obligatoire, auditée) :");
    if (!reason || reason.trim().length < 3) { if (reason !== null) toast.error("Motif trop court"); return; }
    reveal.mutate({ userId: id, reason: reason.trim() });
  };
  /**
   * Renvoi en un clic depuis la ligne du tableau (sans case à cocher ni
   * confirmation : l'action est limitée à un seul compte visible et auditée).
   * Le délai de 70 h est contourné côté serveur pour les envois ciblés.
   */
  const resendTo = (id: string, sendMode: "verification" | "code") => {
    action.mutate({
      action: sendMode === "code" ? "send-codes" : "send-verification",
      confirm: true,
      userIds: [id],
    });
  };
  const toggleSelect = (id: string) => setSelected((s) => ({ ...s, [id]: !s[id] }));
  const submitSearch = () => { setCodesPage(1); setVerifyPage(1); setQ(search.trim()); };

  if (isLoading) return <div className="mx-auto max-w-6xl space-y-4 p-4 md:p-8">{Array.from({ length: 6 }).map((_, i) => <Skeleton key={i} className="h-24 w-full rounded-2xl" />)}</div>;
  if (isError || !data) {
    return <div className="mx-auto max-w-6xl p-4 md:p-8"><Card className="p-10 text-center rounded-2xl"><p className="text-slate-600 dark:text-slate-300 mb-4">Impossible de charger les codes FSA.</p><Button variant="outline" onClick={() => refetch()}><RefreshCw className="w-4 h-4 mr-2" />Réessayer</Button></Card></div>;
  }

  const funnel = buildFunnel(data.totals);
  const health = sealHealth(data.seals);
  const num = (value: number | null) => (value === null ? "—" : value);
  const allVisibleRows = [...((data.attention.codes as Row[] | null) ?? []), ...((data.attention.unverified as Row[] | null) ?? [])];

  return (
    <div className="mx-auto max-w-6xl space-y-8 p-4 md:p-8">
      <PageHeader title="Codes FSA et rappels" description="Suivi des codes personnels, des e-mails envoyés, des rappels et de l'intégrité des sceaux." />

      <Card className="p-4 rounded-2xl border-slate-100 dark:border-slate-800 shadow-sm space-y-3">
        <div className="flex flex-wrap gap-2 items-center">
          <Button variant="outline" className="rounded-xl" disabled={action.isPending} onClick={() => runAction({ action: "dry-run", dryRun: true }, false)}><RefreshCw className="w-4 h-4 mr-2" />Dry-run global</Button>
          <Button variant="outline" className="rounded-xl" disabled={action.isPending} onClick={() => runAction({ action: "send-verification" }, false)}><Send className="w-4 h-4 mr-2" />Rappels vérification</Button>
          <Button variant="outline" className="rounded-xl" disabled={action.isPending} onClick={() => runAction({ action: "send-codes" }, false)}><Send className="w-4 h-4 mr-2" />Codes/rappels FSA</Button>
          <Button variant="outline" className="rounded-xl" disabled={action.isPending || selectedIds.length === 0} onClick={() => runAction({ action: "send-verification" }, true)}><Send className="w-4 h-4 mr-2" />Ciblé vérification ({selectedIds.length})</Button>
          <Button variant="outline" className="rounded-xl" disabled={action.isPending || selectedIds.length === 0} onClick={() => runAction({ action: "send-codes" }, true)}><Send className="w-4 h-4 mr-2" />Ciblé codes ({selectedIds.length})</Button>
          <Button variant="outline" className="rounded-xl" onClick={() => downloadCsv(allVisibleRows, "codes-fsa-visibles.csv")}><Download className="w-4 h-4 mr-2" />CSV (masqué)</Button>
          <Button variant="ghost" className="rounded-xl ml-auto" disabled={isFetching} onClick={() => refetch()}><RefreshCw className={`w-4 h-4 mr-2 ${isFetching ? "animate-spin" : ""}`} />Actualiser</Button>
        </div>
        <p className="text-xs text-slate-500 dark:text-slate-400">Bouton « Renvoyer » sur chaque ligne = renvoi immédiat à ce compte (délai de 70 h contourné). Ciblé = comptes sélectionnés, même effet. Global = tous les comptes éligibles, délai respecté : un « 0 envoyé » signifie qu'aucun compte n'est dû. Codes masqués par défaut; révélation auditée avec motif. Export CSV sans code en clair.</p>
      </Card>

      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <StatCard title="Candidats" value={num(data.totals.candidates)} icon={Users} color="brand" trend={data.totals.withAttestation === null ? undefined : `${data.totals.withAttestation} avec attestation`} />
        <StatCard title="Codes attribués" value={num(data.totals.withCode)} icon={Key} color="success" trend={data.totals.codeSent === null ? undefined : `${data.totals.codeSent} envoyés par e-mail`} />
        <StatCard title="Codes utilisés" value={num(data.totals.codeUsed)} icon={CheckCircle2} color="success" trend="connexion avec le code" />
        <StatCard title="E-mails à confirmer" value={num(data.totals.unverified)} icon={MailWarning} color="warning" trend={data.verification.exhausted === null ? undefined : `${data.verification.exhausted} sans réponse après ${data.verification.maxReminders} rappels`} />
      </div>

      <Section id="funnel-title" title="Parcours des candidats" description="Part des candidats à chaque étape. Un compte qui a déjà une attestation n'a pas besoin de code personnel.">
        <Card className="rounded-2xl border-none bg-white p-5 shadow-sm dark:bg-slate-900">
          <ol className="space-y-4">{funnel.map((step) => (
            <li key={step.key}><div className="mb-1 flex items-baseline justify-between gap-3 text-sm"><span className="font-semibold text-brand-ink dark:text-slate-100">{step.label}</span><span className="tabular-nums text-slate-700 dark:text-slate-300"><strong><Figure value={step.count} label={step.label} /></strong>{step.count !== null && <span> · {step.percent} %</span>}</span></div><div role="progressbar" aria-label={step.label} aria-valuemin={0} aria-valuemax={100} aria-valuenow={step.percent} className="h-2.5 overflow-hidden rounded-full bg-slate-100 dark:bg-slate-800"><div className="h-full rounded-full bg-brand" style={{ width: `${step.percent}%` }} /></div></li>
          ))}</ol>
        </Card>
      </Section>

      <Section id="next-title" title="Prochain envoi automatique" description="Calculé avec les mêmes règles que le cron : ce qui est affiché est ce qui partira.">
        <Card className="rounded-2xl border-none bg-white p-5 shadow-sm dark:bg-slate-900">
          <p className="mb-4 flex items-center gap-2 text-sm font-semibold text-brand-ink dark:text-slate-100"><Clock aria-hidden="true" className="h-4 w-4" />{formatDateTime(data.nextRun.at)} <span className="font-normal text-slate-600 dark:text-slate-400">(08:00 UTC, 9 h au Bénin)</span></p>
          <dl className="grid grid-cols-1 gap-4 sm:grid-cols-3">
            {[{ label: "Premiers envois du code", value: data.nextRun.firstCodes }, { label: "Rappels du code", value: data.nextRun.codeReminders }, { label: "Rappels de confirmation d'e-mail", value: data.nextRun.verification }].map((item) => (
              <div key={item.label} className="rounded-xl bg-slate-50 p-4 dark:bg-slate-800"><dt className="text-xs font-bold text-slate-600 dark:text-slate-300">{item.label}</dt><dd className="mt-1 text-2xl font-bold text-brand-ink dark:text-slate-100"><Figure value={item.value} label={item.label} /></dd></div>
            ))}
          </dl>
        </Card>
      </Section>

      <Card className="p-4 rounded-2xl border-slate-100 dark:border-slate-800 shadow-sm">
        <div className="flex gap-2"><div className="relative flex-1"><Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-slate-400" /><Input value={search} onChange={(e) => setSearch(e.target.value)} onKeyDown={(e) => e.key === "Enter" && submitSearch()} placeholder="Rechercher nom, email..." className="pl-9 h-11 rounded-xl" aria-label="Rechercher dans les comptes" /></div><Button variant="outline" className="rounded-xl h-11" onClick={submitSearch}>Rechercher</Button></div>
      </Card>

      <div className="grid grid-cols-1 gap-8 lg:grid-cols-2">
        <Section id="codes-title" title="Code FSA : état des rappels" description={`Deux rappels par semaine, ${data.codes.maxReminders} au plus.`}>
          <AccountTable caption="Candidats dont le code n'a pas encore été utilisé" rows={data.attention.codes as Row[] | null} max={data.codes.maxReminders} mode="code" revealedCodes={revealedCodes} onReveal={onReveal} selected={selected} onToggleSelect={toggleSelect} onResend={(id) => resendTo(id, "code")} sending={action.isPending} />
          <Pager page={codesPage} total={data.attention.codesTotal} pageSize={pageSize} onChange={setCodesPage} />
        </Section>
        <Section id="verify-title" title="E-mails à confirmer" description={`Deux rappels par semaine, ${data.verification.maxReminders} au plus.`}>
          <AccountTable caption="Candidats dont l'adresse e-mail n'est pas confirmée" rows={data.attention.unverified as Row[] | null} max={data.verification.maxReminders} mode="verification" revealedCodes={revealedCodes} onReveal={onReveal} selected={selected} onToggleSelect={toggleSelect} onResend={(id) => resendTo(id, "verification")} sending={action.isPending} />
          <Pager page={verifyPage} total={data.attention.unverifiedTotal} pageSize={pageSize} onChange={setVerifyPage} />
        </Section>
      </div>

      <Section id="audit-title" title="Journal des actions FSA" description="Révélations et envois/rappels déclenchés depuis l'admin.">
        <Card
          className="overflow-x-auto rounded-2xl border-slate-100 shadow-sm focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand dark:border-slate-800"
          tabIndex={0}
          role="region"
          aria-label="Journal des actions FSA, tableau défilable horizontalement"
        >
          {audit.isLoading ? <div className="p-4 text-sm text-slate-500">Chargement...</div> : (audit.data?.logs?.length ?? 0) === 0 ? <div className="p-4 text-sm text-slate-500">Aucune action auditée.</div> : (
            <table className="w-full min-w-[40rem] text-left text-sm"><thead className="bg-slate-50 dark:bg-slate-800 text-xs font-bold text-slate-600 dark:text-slate-300"><tr><th className="px-3 py-2">Date</th><th className="px-3 py-2">Acteur</th><th className="px-3 py-2">Type</th><th className="px-3 py-2">Détail</th></tr></thead><tbody className="divide-y divide-slate-100 dark:divide-slate-800">{audit.data!.logs.map((l) => (
              <tr key={l.id}><td className="px-3 py-2 whitespace-nowrap">{formatDateTime(l.timestamp)}</td><td className="px-3 py-2">{l.actor?.name || l.actor?.email || "—"}</td><td className="px-3 py-2 font-mono text-xs">{l.type}</td><td className="px-3 py-2 text-xs text-slate-600 dark:text-slate-300">{l.type === "FSA_CODE_REVEALED" ? `Motif: ${l.details?.reason ?? "—"}` : `${l.details?.action ?? ""} ${l.details?.dryRun ? "(dry-run)" : ""} ${l.details?.targeted ? "(ciblé)" : ""}`}</td></tr>
            ))}</tbody></table>
          )}
        </Card>
      </Section>

      <Section id="seal-title" title="Intégrité des sceaux" description="Chaque attestation validée est recontrôlée.">
        <Card className="rounded-2xl border-none bg-white p-5 shadow-sm dark:bg-slate-900">
          {health === "unavailable" && <p role="status" className="flex items-center gap-2 text-sm font-semibold text-amber-800 dark:text-amber-300"><ShieldAlert aria-hidden="true" className="h-5 w-5" /> Contrôle indisponible.</p>}
          {health === "empty" && <p className="text-sm text-slate-700 dark:text-slate-300">Aucune attestation scellée à contrôler.</p>}
          {health === "ok" && <p className="flex items-center gap-2 text-sm font-semibold text-emerald-800 dark:text-emerald-300"><ShieldCheck aria-hidden="true" className="h-5 w-5" />{data.seals.checked} attestation(s) contrôlée(s), toutes valides.</p>}
          {health === "attention" && (
            <>
              <p className="flex items-center gap-2 text-sm font-bold text-rose-800 dark:text-rose-300"><ShieldAlert aria-hidden="true" className="h-5 w-5" />{data.seals.mismatching} attestation(s) sur {data.seals.checked} en écart{data.seals.stageMismatching > 0 ? `, dont ${data.seals.stageMismatching} de stage` : ""}.</p>
              {data.seals.stageMismatching > 0 && <p className="text-xs text-slate-600 dark:text-slate-400">Marche à suivre : reseal-stage-attestations</p>}
            </>
          )}
        </Card>
      </Section>

      <p className="flex items-center gap-2 text-xs text-slate-600 dark:text-slate-400"><MailCheck aria-hidden="true" className="h-4 w-4" />Données lues le {formatDateTime(data.generatedAt)}. Codes masqués par défaut; révélation auditée avec motif; export CSV sans code en clair.</p>
    </div>
  );
}
