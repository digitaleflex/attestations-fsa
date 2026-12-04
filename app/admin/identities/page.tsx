"use client";

import * as React from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  CheckCircle2,
  ExternalLink,
  FileWarning,
  Loader2,
  RefreshCw,
  Search,
  ShieldAlert,
  ShieldCheck,
  XCircle,
} from "lucide-react";
import { toast } from "sonner";

import { Input } from "@/components/ui/input";
import Link from "next/link";

import { PageHeader } from "@/components/admin/PageHeader";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Label } from "@/components/ui/label";
import { Skeleton } from "@/components/ui/skeleton";
import { Textarea } from "@/components/ui/textarea";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { apiFetch } from "@/lib/api-client";
import { formatDate, formatDateTime } from "@/lib/admin/format";
import {
  IDENTITY_DOC_LABELS,
  type IdentityDocType,
  type IdentityStatus,
} from "@/lib/identity";
import { cn } from "@/lib/utils";

type IdentityRow = {
  id: string;
  name: string | null;
  email: string | null;
  birthDate: string | null;
  birthPlace: string | null;
  addressStreet: string | null;
  addressCity: string | null;
  addressCountry: string | null;
  identityDocType: IdentityDocType | null;
  identityStatus: IdentityStatus;
  identitySubmittedAt: string | null;
  identityRejectReason: string | null;
  previewUrl: string | null;
  hasDocument: boolean;
  previewError: boolean;
};

type IdentityResponse = { users: IdentityRow[]; count: number; total: number };

// `NOT_SUBMITTED` est un filtre d'affichage côté API : ce sont des comptes
// PENDING sans date de dépôt (aucune pièce à vérifier pour l'instant).
type IdentityFilter = IdentityStatus | "NOT_SUBMITTED";

const FILTERS: Array<{ value: IdentityFilter; label: string }> = [
  { value: "PENDING", label: "À vérifier" },
  { value: "NOT_SUBMITTED", label: "Non soumis" },
  { value: "VERIFIED", label: "Vérifiées" },
  { value: "REJECTED", label: "Rejetées" },
];

const STATUS_STYLES: Record<IdentityStatus, string> = {
  PENDING: "border-amber-200 bg-amber-50 text-amber-800",
  VERIFIED: "border-emerald-200 bg-emerald-50 text-emerald-800",
  REJECTED: "border-rose-200 bg-rose-50 text-rose-800",
};

const STATUS_LABELS: Record<IdentityStatus, string> = {
  PENDING: "À vérifier",
  VERIFIED: "Vérifiée",
  REJECTED: "Rejetée",
};

function displayedStatus(row: IdentityRow): { label: string; className: string } {
  if (row.identityStatus === "PENDING" && !row.identitySubmittedAt) {
    return {
      label: "Non soumis",
      className: "border-slate-200 bg-slate-100 text-slate-700",
    };
  }
  return {
    label: STATUS_LABELS[row.identityStatus],
    className: STATUS_STYLES[row.identityStatus],
  };
}

function IdentityCard({
  row,
  onVerify,
  onReject,
  busy,
}: {
  row: IdentityRow;
  onVerify: (row: IdentityRow) => void;
  onReject: (row: IdentityRow) => void;
  busy: boolean;
}) {
  const address = [row.addressStreet, row.addressCity, row.addressCountry]
    .filter(Boolean)
    .join(", ");
  return (
    <Card className="rounded-2xl border border-slate-200 bg-white p-5 shadow-none">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
        <div className="min-w-0">
          <Link
            href={`/admin/users/${row.id}`}
            className="truncate text-base font-bold text-brand-dark hover:underline dark:text-brand"
          >
            {row.name || "Candidat sans nom"}
          </Link>
          <p className="truncate text-sm text-slate-600 dark:text-slate-400">
            {row.email || "E-mail indisponible"}
          </p>
        </div>
        <Badge className={cn("w-fit border font-semibold", displayedStatus(row).className)}>
          {displayedStatus(row).label}
        </Badge>
      </div>

      <dl className="mt-4 grid grid-cols-1 gap-3 rounded-xl bg-slate-50 p-4 text-sm sm:grid-cols-2 dark:bg-slate-800/60">
        <div>
          <dt className="text-xs font-semibold text-slate-500 dark:text-slate-400">Date de naissance</dt>
          <dd className="mt-0.5 font-medium text-slate-800 dark:text-slate-100">{formatDate(row.birthDate, "—")}</dd>
        </div>
        <div>
          <dt className="text-xs font-semibold text-slate-500 dark:text-slate-400">Lieu de naissance</dt>
          <dd className="mt-0.5 font-medium text-slate-800 dark:text-slate-100">{row.birthPlace || "—"}</dd>
        </div>
        <div className="sm:col-span-2">
          <dt className="text-xs font-semibold text-slate-500 dark:text-slate-400">Adresse déclarée</dt>
          <dd className="mt-0.5 font-medium text-slate-800 dark:text-slate-100">{address || "—"}</dd>
        </div>
        <div>
          <dt className="text-xs font-semibold text-slate-500 dark:text-slate-400">Pièce</dt>
          <dd className="mt-0.5 font-medium text-slate-800 dark:text-slate-100">
            {row.identityDocType ? IDENTITY_DOC_LABELS[row.identityDocType] : "—"}
          </dd>
        </div>
        <div>
          <dt className="text-xs font-semibold text-slate-500 dark:text-slate-400">Déposée le</dt>
          <dd className="mt-0.5 font-medium text-slate-800 dark:text-slate-100">
            {row.identitySubmittedAt ? formatDateTime(row.identitySubmittedAt) : "—"}
          </dd>
        </div>
      </dl>

      {row.identityStatus === "REJECTED" && row.identityRejectReason && (
        <p className="mt-3 rounded-xl border border-rose-200 bg-rose-50 p-3 text-sm text-rose-800 dark:border-rose-900 dark:bg-rose-950/40 dark:text-rose-200">
          Motif du rejet : {row.identityRejectReason}
        </p>
      )}

      <div className="mt-4 flex flex-col gap-2 border-t border-slate-100 pt-4 sm:flex-row sm:items-center sm:justify-between dark:border-slate-800">
        {row.previewUrl ? (
          <a
            href={row.previewUrl}
            target="_blank"
            rel="noreferrer"
            className="inline-flex min-h-11 items-center gap-2 text-sm font-bold text-brand-dark underline-offset-4 hover:underline dark:text-brand"
          >
            <ExternalLink className="h-4 w-4" aria-hidden="true" />
            Ouvrir la pièce (lien temporaire)
          </a>
        ) : row.hasDocument ? (
          <span className="inline-flex items-center gap-1.5 text-xs font-medium text-slate-500">
            <FileWarning className="h-4 w-4" aria-hidden="true" />
            Aperçu indisponible (erreur de lecture du document)
          </span>
        ) : (
          <span className="text-xs font-medium text-slate-500">
            {row.identityStatus === "PENDING"
              ? "En attente du dépôt de la pièce"
              : "Aucune pièce déposée"}
          </span>
        )}

        {row.identityStatus === "PENDING" && row.identitySubmittedAt && (
          <div className="flex flex-col gap-2 sm:flex-row">
            <Button
              onClick={() => onVerify(row)}
              disabled={busy}
              className="min-h-11 gap-2 bg-emerald-600 font-bold hover:bg-emerald-700"
            >
              <ShieldCheck className="h-4 w-4" aria-hidden="true" />
              Vérifier
            </Button>
            <Button
              variant="outline"
              onClick={() => onReject(row)}
              disabled={busy}
              className="min-h-11 gap-2 border-rose-200 font-bold text-rose-700 hover:bg-rose-50 hover:text-rose-800"
            >
              <XCircle className="h-4 w-4" aria-hidden="true" />
              Rejeter
            </Button>
          </div>
        )}
      </div>
    </Card>
  );
}

export default function AdminIdentitiesPage() {
  const queryClient = useQueryClient();
  const [status, setStatus] = React.useState<IdentityFilter>("PENDING");
  const [search, setSearch] = React.useState("");
  const [q, setQ] = React.useState("");
  const [rejecting, setRejecting] = React.useState<IdentityRow | null>(null);
  const [verifying, setVerifying] = React.useState<IdentityRow | null>(null);
  const [reason, setReason] = React.useState("");

  const query = useQuery<IdentityResponse>({
    queryKey: ["admin-identities", status, q],
    queryFn: () =>
      apiFetch<IdentityResponse>(`/api/admin/identity?status=${status}&q=${encodeURIComponent(q)}`, {}, false),
    staleTime: 30_000,
  });

  const review = useMutation({
    mutationFn: async ({
      id,
      action,
      reason: rejectReason,
    }: {
      id: string;
      action: "VERIFY" | "REJECT";
      reason?: string;
    }) =>
      apiFetch(`/api/admin/users/${id}/identity`, {
        method: "PATCH",
        body: JSON.stringify({ action, ...(rejectReason ? { reason: rejectReason } : {}) }),
      }, false),
    onSuccess: (data, variables) => {
      const issued = (data as { attestationsIssued?: number } | undefined)?.attestationsIssued ?? 0;
      toast.success(
        variables.action === "VERIFY"
          ? issued > 0
            ? `Identité vérifiée — ${issued} attestation(s) en attente émise(s)`
            : "Identité vérifiée"
          : "Identité rejetée",
      );
      setRejecting(null);
      setReason("");
      void queryClient.invalidateQueries({ queryKey: ["admin-identities"] });
    },
    onError: (error: Error) => toast.error(error.message || "Action impossible"),
  });

  const rows = query.data?.users ?? [];

  return (
    <div className="mx-auto max-w-6xl space-y-6 p-4 md:p-8">
      <PageHeader
        title="Vérification d'identité"
        description="Contrôlez les pièces déposées. Une identité vérifiée est requise pour recevoir les attestations, pas pour passer les épreuves officielles."
        action={
          <Button
            variant="outline"
            onClick={() => query.refetch()}
            disabled={query.isFetching}
            className="min-h-11 gap-2"
          >
            <RefreshCw className={cn("h-4 w-4", query.isFetching && "animate-spin")} aria-hidden="true" />
            Actualiser
          </Button>
        }
      />

      <div className="flex flex-col gap-3 sm:flex-row sm:items-center">
        <div className="flex flex-wrap gap-2" role="tablist" aria-label="Filtrer les identités">
          {FILTERS.map((filter) => {
            const active = status === filter.value;
            return (
              <Button
                key={filter.value}
                type="button"
                role="tab"
                aria-selected={active}
                variant={active ? "default" : "outline"}
                onClick={() => setStatus(filter.value)}
                className={cn("min-h-11 rounded-xl font-bold", active ? "bg-slate-900" : "")}
              >
                {filter.label}
              </Button>
            );
          })}
        </div>
        <div className="relative flex-1 sm:max-w-xs">
          <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" aria-hidden="true" />
          <Input
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            onKeyDown={(e) => { if (e.key === "Enter") setQ(search.trim()); }}
            placeholder="Rechercher nom, e-mail…"
            className="h-11 rounded-xl pl-9"
            aria-label="Rechercher dans les dossiers d'identité"
          />
        </div>
        <p className="text-xs text-slate-500 dark:text-slate-400" role="status">
          {typeof query.data?.total === "number"
            ? `${query.data.total} dossier(s)${query.data.total > query.data.count ? ` — ${query.data.count} affiché(s)` : ""}`
            : ""}
        </p>
      </div>

      {status === "NOT_SUBMITTED" && (
        <p className="rounded-xl border border-amber-200 bg-amber-50 p-3 text-sm text-amber-900 dark:border-amber-900 dark:bg-amber-950/40 dark:text-amber-200">
          Ces candidats ont un dossier en attente mais n'ont pas encore déposé de pièce. Aucune vérification n'est possible avant le dépôt.
        </p>
      )}

      {query.isLoading ? (
        <div className="grid gap-4 lg:grid-cols-2" role="status" aria-busy="true">
          <span className="sr-only">Chargement des identités…</span>
          {[1, 2].map((i) => <Skeleton key={i} className="h-72 rounded-2xl" />)}
        </div>
      ) : query.isError ? (
        <Card role="alert" className="rounded-2xl border-rose-200 p-8 text-center">
          <ShieldAlert className="mx-auto h-10 w-10 text-rose-500" aria-hidden="true" />
          <p className="mt-3 font-bold text-slate-900">Impossible de charger la file</p>
          <p className="mt-1 text-sm text-slate-600">Vérifiez votre connexion puis réessayez.</p>
          <Button variant="outline" onClick={() => query.refetch()} className="mt-4 min-h-11">
            Réessayer
          </Button>
        </Card>
      ) : rows.length === 0 ? (
        <Card className="rounded-2xl border-2 border-dashed border-slate-200 p-12 text-center">
          <CheckCircle2 className="mx-auto h-10 w-10 text-emerald-500" aria-hidden="true" />
          <p className="mt-3 font-bold text-slate-900">
            {status === "PENDING"
              ? "Aucune identité en attente"
              : status === "NOT_SUBMITTED"
                ? "Aucun dossier en attente de dépôt"
                : "Aucun dossier dans cette catégorie"}
          </p>
          <p className="mt-1 text-sm text-slate-600">
            {status === "PENDING"
              ? "Les nouvelles pièces déposées apparaîtront ici."
              : status === "NOT_SUBMITTED"
                ? "Les candidats qui n'ont pas encore soumis leur pièce apparaîtront ici."
                : "Changez de filtre pour consulter les autres dossiers."}
          </p>
        </Card>
      ) : (
        <div className="grid gap-4 lg:grid-cols-2">
          {rows.map((row) => (
            <IdentityCard
              key={row.id}
              row={row}
              busy={review.isPending}
              onVerify={setVerifying}
              onReject={(target) => {
                setReason("");
                setRejecting(target);
              }}
            />
          ))}
        </div>
      )}

      <Dialog open={!!rejecting} onOpenChange={(open) => !open && setRejecting(null)}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>Rejeter la pièce d'identité</DialogTitle>
            <DialogDescription>
              Expliquez précisément au candidat ce qui doit être corrigé. Le motif lui sera notifié.
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-2">
            <Label htmlFor="identity-reject-reason">Motif du rejet</Label>
            <Textarea
              id="identity-reject-reason"
              value={reason}
              onChange={(event) => setReason(event.target.value)}
              placeholder="Ex : la photo est floue, la date de validité est expirée, le nom ne correspond pas…"
              rows={4}
              minLength={10}
              maxLength={1000}
            />
            <p className="text-xs text-slate-500">10 caractères minimum.</p>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setRejecting(null)} className="min-h-11">
              Annuler
            </Button>
            <Button
              variant="destructive"
              disabled={reason.trim().length < 10 || review.isPending}
              onClick={() => {
                if (rejecting && reason.trim().length >= 10) {
                  review.mutate({ id: rejecting.id, action: "REJECT", reason: reason.trim() });
                }
              }}
              className="min-h-11 gap-2"
            >
              {review.isPending && <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />}
              Confirmer le rejet
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog open={!!verifying} onOpenChange={(open) => !open && setVerifying(null)}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>Vérifier cette identité ?</DialogTitle>
            <DialogDescription>
              Vous confirmez avoir contrôlé la pièce déposée par {verifying?.name ?? "le candidat"}.
              Cette validation peut émettre ses attestations en attente et déverrouiller ses
              documents après publication des résultats. Elle est définitive et journalisée.
            </DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button variant="outline" onClick={() => setVerifying(null)} className="min-h-11">
              Annuler
            </Button>
            <Button
              disabled={review.isPending}
              onClick={() => {
                if (verifying) {
                  review.mutate(
                    { id: verifying.id, action: "VERIFY" },
                    { onSettled: () => setVerifying(null) },
                  );
                }
              }}
              className="min-h-11 gap-2 bg-emerald-600 font-bold hover:bg-emerald-700"
            >
              {review.isPending && <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />}
              Confirmer la vérification
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
