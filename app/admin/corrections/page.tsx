"use client";

import React, { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Card } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { PageHeader } from "@/components/admin/PageHeader";
import { StatusBadge } from "@/components/admin/StatusBadge";
import { User, FileText, AlertCircle, RefreshCw, Loader2 } from "lucide-react";
import { toast } from "sonner";
import { apiFetch } from "@/lib/api-client";

interface Correction {
  id: string;
  status: string;
  field: string;
  oldValue: string;
  newValue: string;
  reason?: string;
  user: {
    name: string;
    email: string;
  };
  attestation?: {
    code: string;
  };
}

type CorrectionFilter = "PENDING" | "APPROVED" | "REJECTED" | "ALL";

const FILTERS: { value: CorrectionFilter; label: string }[] = [
  { value: "PENDING", label: "En attente" },
  { value: "APPROVED", label: "Approuvées" },
  { value: "REJECTED", label: "Rejetées" },
  { value: "ALL", label: "Toutes" },
];

const QUERY_KEY = ["admin", "corrections"] as const;

export default function AdminCorrectionsPage() {
  const queryClient = useQueryClient();
  const [filter, setFilter] = useState<CorrectionFilter>("PENDING");

  const { data, isLoading, isFetching, refetch } = useQuery({
    queryKey: QUERY_KEY,
    queryFn: async () => {
      try {
        return await apiFetch<Correction[]>("/api/admin/corrections", {}, false);
      } catch (error) {
        toast.error("Erreur de chargement");
        throw error;
      }
    },
    retry: false,
  });

  const corrections = Array.isArray(data) ? data : [];
  const loading = isLoading || isFetching;

  const updateMutation = useMutation({
    mutationFn: ({ id, status }: { id: string; status: "APPROVED" | "REJECTED" }) =>
      apiFetch("/api/admin/corrections", {
        method: "PATCH",
        body: JSON.stringify({ id, status }),
      }, false),
    onSuccess: (_res, { status }) => {
      toast.success(status === "APPROVED" ? "Demande approuvée !" : "Demande rejetée");
      queryClient.invalidateQueries({ queryKey: QUERY_KEY });
    },
    onError: () => toast.error("Erreur de mise à jour"),
  });

  const filtered = corrections.filter((c) => (filter === "ALL" ? true : c.status === filter));

  return (
    <div className="p-4 md:p-8 space-y-6 animate-in fade-in duration-500">
      <PageHeader
        title="Demandes de correction"
        description="Gérez les demandes de modification d'identité des candidats."
        action={
          <Button onClick={() => refetch()} variant="outline" className="h-11 rounded-xl font-bold">
            <RefreshCw className={`w-4 h-4 mr-2 ${loading ? "animate-spin" : ""}`} aria-hidden="true" />
            Actualiser
          </Button>
        }
      />

      {/* Filtres */}
      <div
        role="group"
        aria-label="Filtrer par statut"
        className="flex gap-2 bg-white dark:bg-slate-900 p-1.5 rounded-2xl shadow-sm border border-slate-100 dark:border-slate-800 overflow-x-auto"
      >
        {FILTERS.map(({ value, label }) => (
          <Button
            key={value}
            size="sm"
            variant={filter === value ? "default" : "ghost"}
            aria-pressed={filter === value}
            onClick={() => setFilter(value)}
            className={`rounded-xl px-4 py-2 font-bold text-xs whitespace-nowrap ${
              filter === value
                ? "bg-slate-900 dark:bg-slate-100 dark:text-slate-900 shadow-lg shadow-slate-200 dark:shadow-none"
                : "text-slate-500 dark:text-slate-400"
            }`}
          >
            {label}
          </Button>
        ))}
      </div>

      {isLoading ? (
        <div role="status" className="flex flex-col items-center justify-center p-20 text-slate-400">
          <Loader2 className="w-10 h-10 animate-spin mb-4" aria-hidden="true" />
          <p className="font-bold">Chargement des demandes...</p>
        </div>
      ) : filtered.length === 0 ? (
        <Card className="p-20 text-center border-dashed border-2 border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900">
          <AlertCircle className="w-12 h-12 text-slate-300 dark:text-slate-600 mx-auto mb-4" aria-hidden="true" />
          <p className="text-slate-500 dark:text-slate-400 font-bold">Aucune demande trouvée dans cette catégorie.</p>
        </Card>
      ) : (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
          {filtered.map((c) => (
            <Card
              key={c.id}
              className="p-6 border-slate-100 dark:border-slate-800 dark:bg-slate-900 shadow-xl shadow-slate-200/50 dark:shadow-none hover:shadow-2xl transition-all duration-300 relative overflow-hidden group"
            >
              <div className="flex justify-between items-start mb-6">
                <div className="flex items-center gap-3">
                  <div className="w-12 h-12 rounded-2xl bg-slate-50 dark:bg-slate-800 flex items-center justify-center text-slate-400 border border-slate-100 dark:border-slate-700 group-hover:scale-110 transition-transform">
                    <User className="w-6 h-6" aria-hidden="true" />
                  </div>
                  <div>
                    <p className="font-black text-slate-900 dark:text-slate-100 tracking-tight">{c.user.name}</p>
                    <p className="text-xs text-slate-500 dark:text-slate-400 font-bold">{c.user.email}</p>
                  </div>
                </div>
                <StatusBadge domain="correction" status={c.status} />
              </div>

              <div className="grid grid-cols-2 gap-4 mb-6">
                <div className="p-4 rounded-2xl bg-rose-50 dark:bg-rose-950 border border-rose-100 dark:border-rose-900">
                  <p className="text-xs font-black text-rose-600 dark:text-rose-300 uppercase tracking-widest mb-1">Actuel ({c.field})</p>
                  <p className="text-sm font-bold text-rose-900 dark:text-rose-100">{c.oldValue || "--"}</p>
                </div>
                <div className="p-4 rounded-2xl bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700">
                  <p className="text-xs font-black text-slate-600 dark:text-slate-300 uppercase tracking-widest mb-1">Souhaité</p>
                  <p className="text-sm font-bold text-slate-800 dark:text-slate-100">{c.newValue}</p>
                </div>
              </div>

              {c.reason && (
                <div className="p-4 rounded-2xl bg-slate-50 dark:bg-slate-800 mb-6 text-xs text-slate-600 dark:text-slate-300 italic">
                  &quot; {c.reason} &quot;
                </div>
              )}

              {c.status === "PENDING" && (
                <div className="flex gap-3 pt-4 border-t border-slate-100 dark:border-slate-800">
                  <Button
                    onClick={() => updateMutation.mutate({ id: c.id, status: "APPROVED" })}
                    disabled={updateMutation.isPending}
                    className="flex-1 bg-emerald-600 hover:bg-emerald-700 h-11 rounded-xl font-bold shadow-lg shadow-emerald-100 dark:shadow-none"
                  >
                    Approuver le changement
                  </Button>
                  <Button
                    onClick={() => updateMutation.mutate({ id: c.id, status: "REJECTED" })}
                    disabled={updateMutation.isPending}
                    variant="outline"
                    className="flex-1 text-rose-600 hover:text-rose-700 hover:bg-rose-50 dark:text-rose-300 dark:hover:bg-rose-950 border-rose-100 dark:border-rose-900 h-11 rounded-xl font-bold"
                  >
                    Rejeter
                  </Button>
                </div>
              )}

              {c.attestation && (
                <div className="mt-4 flex items-center gap-2 text-xs text-slate-500 dark:text-slate-400 font-bold uppercase">
                  <FileText className="w-3 h-3" aria-hidden="true" />
                  Attestation: {c.attestation.code}
                </div>
              )}
            </Card>
          ))}
        </div>
      )}
    </div>
  );
}
