"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { useParams } from "next/navigation";
import { AlertCircle, ArrowLeft, Clock, Loader2, RefreshCw } from "lucide-react";
import { toast } from "sonner";
import { apiFetch, ApiError } from "@/lib/api-client";
import { Card } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { PageHeader } from "@/components/admin/PageHeader";
import { formatDate } from "@/lib/admin/format";

interface DraftDetail {
  available: boolean;
  reason: string | null;
  lastSync: string | null;
  currentPart: number | null;
  timeRemaining?: number | null;
  answeredCount?: number;
  warning: string | null;
  progress: Array<{ order: number; answered: number; total: number }>;
  answers?: Record<string, string>;
  questions?: Array<{
    id: string;
    text: string;
    partOrder: number;
    partTitle: string;
    options: Array<{ id: string; text: string }>;
  }>;
}

interface DetailResponse {
  id: string;
  status: string;
  startedAt: string;
  submittedAt: string | null;
  candidate: { id: string; name: string | null; email: string };
  exam: { id: string; name: string; formationName: string | null };
  canReadDraft: boolean;
  warning: string | null;
  draft: DraftDetail;
}

const LABELS: Record<string, string> = {
  DRAFT: "Brouillon synchronisé",
  IN_PROGRESS: "En cours",
  PENDING_REVIEW: "Copie soumise",
  GRADED: "Copie corrigée",
  EXPIRED: "Session expirée",
  ABANDONED: "Session abandonnée",
};

function reasonMessage(reason: string | null): string {
  switch (reason) {
    case "POLICY":
      return "Votre profil administrateur n'autorise pas la consultation des brouillons en cours.";
    case "SESSION_LOCKED":
      return "La copie a été soumise ou la session est close : aucun brouillon n'est consultable.";
    case "REDIS_UNAVAILABLE":
      return "Le service de synchronisation est indisponible : la dernière version connue n'a pas pu être lue.";
    default:
      return "Aucune réponse synchronisée pour le moment.";
  }
}

export default function AdminLiveSessionDetailPage() {
  const params = useParams<{ id: string }>();
  const id = params?.id;
  const [detail, setDetail] = useState<DetailResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    if (!id) return;
    setLoading(true);
    setError(null);
    try {
      setDetail(
        await apiFetch<DetailResponse>(`/api/admin/sessions/${id}`, {}, false),
      );
    } catch (err) {
      const message =
        err instanceof ApiError && err.status === 403
          ? reasonMessage("POLICY")
          : "Impossible de charger cette session.";
      if (!(err instanceof ApiError && err.status === 403)) {
        toast.error(message);
      }
      setError(message);
    } finally {
      setLoading(false);
    }
  }, [id]);

  useEffect(() => {
    load();
  }, [load]);

  if (loading) {
    return (
      <div className="flex items-center justify-center p-20 text-slate-500">
        <Loader2 className="w-8 h-8 animate-spin mr-3" />
        <p className="font-bold">Chargement de la session...</p>
      </div>
    );
  }

  if (error || !detail) {
    return (
      <div className="p-4 md:p-8 max-w-4xl mx-auto space-y-4">
        <PageHeader title="Session active" description="Détail de supervision" />
        <Card role="alert" className="p-10 text-center border-dashed border-2 border-rose-200">
          <AlertCircle className="w-10 h-10 text-rose-400 mx-auto mb-4" />
          <p className="font-bold text-rose-600">{error ?? "Session introuvable"}</p>
          <Button asChild variant="outline" className="mt-6">
            <Link href="/admin/sessions">
              <ArrowLeft className="w-4 h-4 mr-2" />
              Retour aux sessions
            </Link>
          </Button>
        </Card>
      </div>
    );
  }

  const { draft } = detail;
  const questionById = new Map((draft.questions ?? []).map((q) => [q.id, q]));

  return (
    <div className="p-4 md:p-8 max-w-4xl mx-auto space-y-6">
      <PageHeader
        title={detail.candidate.name || "Candidat"}
        description={`${detail.exam.name} — ${detail.exam.formationName ?? "sans formation"}`}
        action={
          <Button variant="outline" className="h-11 rounded-xl font-bold" onClick={load}>
            <RefreshCw className="w-4 h-4 mr-2" />
            Actualiser
          </Button>
        }
      />

      <Card className="p-5 space-y-3 border-slate-100 dark:border-slate-800">
        <p className="font-bold text-slate-900 dark:text-slate-100">
          Catégorie : {LABELS[detail.status] ?? detail.status}
        </p>
        <p className="text-sm text-slate-500">
          Démarrée le {formatDate(detail.startedAt, "--")} — Candidat :{" "}
          {detail.candidate.email}
        </p>
        {detail.submittedAt && (
          <p className="text-sm font-bold text-amber-700 dark:text-amber-300">
            Copie officiellement soumise le {formatDate(detail.submittedAt, "--")}.
            Les données de correction restent dans l&apos;espace de correction.
          </p>
        )}
        <p className="flex items-center gap-2 text-sm text-slate-600 dark:text-slate-300">
          <Clock className="w-4 h-4" />
          Dernière synchronisation :{" "}
          {draft.lastSync ? formatDate(draft.lastSync, "--") : "aucune"}
          {draft.currentPart ? ` — partie ${draft.currentPart}` : ""}
        </p>
        {(draft.warning || detail.warning) && (
          <p className="flex items-start gap-2 rounded-xl bg-amber-50 dark:bg-amber-950/40 p-3 text-sm text-amber-800 dark:text-amber-200">
            <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
            {draft.warning ?? detail.warning}
          </p>
        )}
        {draft.progress.length > 0 && (
          <p className="text-sm text-slate-600">
            Progression :{" "}
            {draft.progress
              .filter((part) => part.total > 0)
              .map((part) => `Partie ${part.order} : ${part.answered}/${part.total}`)
              .join(" · ")}
          </p>
        )}
      </Card>

      {draft.available ? (
        <Card className="p-5 border-slate-100 dark:border-slate-800">
          <h2 className="text-lg font-black text-slate-900 dark:text-slate-100 mb-4">
            Dernière version synchronisée
          </h2>
          <p className="text-sm text-slate-500 mb-4">
            Ces réponses proviennent du brouillon : elles ne constituent pas une
            soumission définitive et aucune correction n&apos;est affichée ici.
          </p>
          <ul className="space-y-3">
            {Object.entries(draft.answers ?? {}).map(([key, value]) => {
              const question = questionById.get(key);
              const label =
                question?.text ??
                (key.startsWith("part") ? `Partie ${key.slice(4)}` : key);
              const option = question?.options.find((o) => o.id === value);
              const displayed = option?.text ?? (value || "(vide)");
              return (
                <li key={key} className="rounded-xl border p-3">
                  <p className="text-xs font-bold text-slate-500">{label}</p>
                  <p className="text-sm text-slate-800 dark:text-slate-100 whitespace-pre-wrap">
                    {displayed}
                  </p>
                </li>
              );
            })}
          </ul>
          {Object.keys(draft.answers ?? {}).length === 0 && (
            <p className="text-sm text-slate-500">Aucune réponse synchronisée.</p>
          )}
        </Card>
      ) : (
        <Card className="p-8 text-center border-dashed border-2">
          <AlertCircle className="w-10 h-10 text-slate-300 mx-auto mb-4" />
          <p className="font-bold text-slate-600">{reasonMessage(draft.reason)}</p>
        </Card>
      )}

      <Button asChild variant="outline">
        <Link href="/admin/sessions">
          <ArrowLeft className="w-4 h-4 mr-2" />
          Retour aux sessions
        </Link>
      </Button>
    </div>
  );
}
