"use client";

import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { Card } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { apiFetch } from "@/lib/api-client";
import { PageHeader } from "@/components/admin/PageHeader";
import { StatusBadge } from "@/components/admin/StatusBadge";
import { formatDateTime } from "@/lib/admin/format";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { 
  MessageSquare, 
  AlertCircle,
  Clock, 
  CheckCircle, 
  XCircle, 
  User as UserIcon, 
  Send,
  Loader2,
} from "lucide-react";
import { useState } from "react";
import { toast } from "sonner";
import { cn } from "@/lib/utils";
import { User } from "@/types";

interface Reclamation {
  id: string;
  userId: string;
  submissionId: string | null;
  subject: string;
  message: string;
  status: "PENDING" | "RESOLVED";
  adminReply: string | null;
  createdAt: string;
  updatedAt: string;
  user?: User;
  submission?: {
    id: string;
    exam?: {
      title: string;
    };
  };
}

export default function AdminReclamationsPage() {
  const queryClient = useQueryClient();
  const [filter, setFilter] = useState("PENDING");
  const [replies, setReplies] = useState<Record<string, string>>({});

  const { data: reclamations, isLoading, isError, refetch } = useQuery({
    queryKey: ["admin-reclamations"],
    queryFn: () => apiFetch<Reclamation[]>("/api/admin/reclamations", {}, false),
  });

  const replyMutation = useMutation({
    mutationFn: async ({ id, status, adminReply }: { id: string; status: "PENDING" | "RESOLVED"; adminReply: string | null }) => {
      return apiFetch(
        `/api/admin/reclamations/${id}`,
        { method: "PATCH", body: JSON.stringify({ status, adminReply }) },
        false,
      );
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["admin-reclamations"] });
      toast.success("Réponse envoyée avec succès");
    },
    onError: () => {
      toast.error("Erreur lors de l'envoi");
    }
  });

  const filtered = reclamations?.filter((r: Reclamation) => filter === "all" || r.status === filter) || [];

  if (isLoading) {
    return (
      <div className="flex flex-col items-center justify-center p-20 gap-4">
        <Loader2 className="w-10 h-10 animate-spin text-brand" />
        <p className="text-slate-500 dark:text-slate-400 font-bold text-sm">Chargement des réclamations...</p>
      </div>
    );
  }

  if (isError) {
    return (
      <div className="p-4 md:p-8 max-w-7xl mx-auto">
        <Card role="alert" className="p-12 text-center border-dashed border-2 border-rose-200 dark:border-rose-900">
          <AlertCircle className="w-12 h-12 text-rose-400 mx-auto mb-4" />
          <p className="text-rose-600 dark:text-rose-300 font-bold mb-4">Impossible de charger les réclamations.</p>
          <Button variant="outline" onClick={() => refetch()}>Réessayer</Button>
        </Card>
      </div>
    );
  }

  return (
    <div className="p-4 md:p-8 max-w-7xl mx-auto space-y-6">
      <PageHeader
        title="Réclamations candidats"
        description="Gérez les contestations de notes et les demandes de révision."
        action={
          <div className="flex bg-slate-100 dark:bg-slate-800 p-1.5 rounded-2xl gap-1 overflow-x-auto" role="group" aria-label="Filtrer les réclamations">
            {["PENDING", "RESOLVED", "all"].map((f) => (
              <Button
                key={f}
                variant="ghost"
                size="sm"
                aria-pressed={filter === f}
                onClick={() => setFilter(f)}
                className={cn(
                  "rounded-xl px-6 font-bold text-xs h-10 transition-all",
                  filter === f
                    ? "bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 shadow-md"
                    : "text-slate-500 dark:text-slate-400"
                )}
              >
                {f === "PENDING" ? "À traiter" : f === "RESOLVED" ? "Traitées" : "Toutes"}
              </Button>
            ))}
          </div>
        }
      />

      <div className="grid gap-6">
        {filtered.length === 0 ? (
          <Card className="p-20 text-center border-dashed border-2 bg-slate-50/50 dark:bg-slate-900/50">
             <MessageSquare className="w-16 h-16 text-slate-200 dark:text-slate-700 mx-auto mb-4" />
             <h3 className="text-xl font-bold text-slate-500 dark:text-slate-400">Aucune réclamation dans cette catégorie</h3>
          </Card>
        ) : (
          filtered.map((reclamation: Reclamation) => (
            <Card key={reclamation.id} className="p-4 sm:p-8 border-none shadow-xl shadow-slate-200/50 dark:shadow-none dark:ring-1 dark:ring-slate-800 hover:shadow-2xl transition-all rounded-2xl bg-white dark:bg-slate-900 group overflow-hidden relative">
              <div className={cn(
                "absolute top-0 left-0 w-2 h-full",
                reclamation.status === 'PENDING' ? "bg-amber-400" : "bg-emerald-500"
              )} />
              
              <div className="grid lg:grid-cols-2 gap-10">
                <div className="space-y-6">
                  <div className="flex items-start justify-between">
                    <div className="space-y-1">
                      <Badge variant="outline" className="border-slate-200 dark:border-slate-700 text-slate-500 dark:text-slate-400 text-xs font-bold uppercase">
                        Sujet: {reclamation.subject}
                      </Badge>
                      <h3 className="text-xl font-bold text-slate-900  mt-2">{reclamation.submission?.exam?.title}</h3>
                    </div>
                    <StatusBadge domain="reclamation" status={reclamation.status} />
                  </div>

                  <div className="flex items-center gap-6 p-4 bg-slate-50 dark:bg-slate-800/60 rounded-2xl border border-slate-100 dark:border-slate-700">
                    <div className="w-12 h-12 rounded-xl bg-white dark:bg-slate-900 flex items-center justify-center shadow-sm">
                      <UserIcon className="w-6 h-6 text-slate-400" />
                    </div>
                    <div>
                      <p className="text-sm font-bold text-slate-900 dark:text-slate-100 uppercase">{reclamation.user?.name}</p>
                      <p className="text-xs text-slate-500 dark:text-slate-400 font-bold">{reclamation.user?.email}</p>
                    </div>
                  </div>

                  <div className="space-y-2">
                    <p className="text-xs font-bold text-slate-500 dark:text-slate-400  pl-1">Message du candidat</p>
                    <div className="p-6 bg-slate-900 dark:bg-slate-950 text-slate-300 rounded-2xl italic leading-relaxed text-sm shadow-inner">
                      "{reclamation.message}"
                    </div>
                  </div>

                  <div className="flex items-center gap-4 text-xs text-slate-500 dark:text-slate-400 font-bold  bg-slate-50 dark:bg-slate-800 p-2 px-4 rounded-xl w-fit">
                    <Clock className="w-3 h-3" />
                    Soumis le {formatDateTime(reclamation.createdAt)}
                  </div>
                </div>

                <div className="flex flex-col h-full bg-slate-50/50 dark:bg-slate-800/40 rounded-2xl p-4 sm:p-8 border border-white dark:border-slate-800 shadow-inner">
                  <div className="flex items-center gap-2 mb-6">
                    <Send className="w-4 h-4 text-brand" />
                    <span className="text-xs font-bold  text-slate-800 dark:text-slate-100">Action Corrective</span>
                  </div>

                  {reclamation.status === 'RESOLVED' ? (
                    <div className="space-y-4 flex-1 flex flex-col justify-center text-center">
                       <CheckCircle className="w-12 h-12 text-emerald-500 mx-auto" />
                       <div>
                          <p className="text-emerald-700 dark:text-emerald-300 font-bold uppercase text-sm">Réclamation traitée</p>
                          <p className="text-xs text-slate-500 dark:text-slate-400 mt-2 font-medium">Réponse envoyée :</p>
                          <p className="text-slate-800 dark:text-slate-100 text-sm mt-4 p-4 bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-700 font-medium italic">
                            "{reclamation.adminReply}"
                          </p>
                       </div>
                       <Button 
                         variant="ghost" 
                         size="sm" 
                         className="mt-4 text-xs font-bold uppercase border"
                         onClick={() => replyMutation.mutate({ id: reclamation.id, status: 'PENDING', adminReply: reclamation.adminReply })}
                       >
                         Rouvrir la réclamation
                       </Button>
                    </div>
                  ) : (
                    <div className="space-y-6 flex flex-col h-full">
                      <div className="space-y-2 flex-1">
                        <label htmlFor={`reply-${reclamation.id}`} className="text-sm font-bold text-slate-500 dark:text-slate-400 ">Réponse au candidat</label>
                        <Textarea 
                          id={`reply-${reclamation.id}`}
                          placeholder="Expliquez la décision ou annoncez une modification de note..."
                          className="min-h-[150px] bg-white dark:bg-slate-900 border-2 border-slate-200 dark:border-slate-700 rounded-2xl text-sm font-medium focus:border-brand focus:ring-2 focus:ring-brand/20 transition-colors"
                          value={replies[reclamation.id] || ""}
                          onChange={(e) => setReplies({ ...replies, [reclamation.id]: e.target.value })}
                        />
                      </div>
                      
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                        <Button 
                          onClick={() => replyMutation.mutate({ id: reclamation.id, status: 'RESOLVED', adminReply: replies[reclamation.id] })}
                          disabled={!replies[reclamation.id] || replyMutation.isPending}
                          className="bg-brand hover:bg-brand-dark text-white font-bold  text-xs h-12 rounded-xl gap-2 shadow-lg shadow-brand/20"
                        >
                          <CheckCircle className="w-4 h-4" /> Accepter / Valider
                        </Button>
                        <Button 
                          variant="outline"
                          onClick={() => replyMutation.mutate({ id: reclamation.id, status: 'RESOLVED', adminReply: replies[reclamation.id] || "Votre demande a été examinée. La note initiale est maintenue." })}
                          disabled={replyMutation.isPending}
                          className="border-slate-200 text-slate-500 font-bold  text-xs h-12 rounded-xl gap-2 bg-white"
                        >
                          <XCircle className="w-4 h-4" /> Rejeter
                        </Button>
                      </div>
                    </div>
                  )}
                </div>
              </div>
            </Card>
          ))
        )}
      </div>
    </div>
  );
}
