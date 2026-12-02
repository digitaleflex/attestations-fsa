"use client";

import React, { useEffect, useState } from "react";
import { Card } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import {
  Send,
  Loader2,
  Target,
  Info,
  Paperclip,
  X,
  History,
  UserPlus,
} from "lucide-react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { apiFetch } from "@/lib/api-client";
import { toast } from "sonner";
import { PageHeader } from "@/components/admin/PageHeader";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { formatDateTime } from "@/lib/admin/format";

interface FormationOption {
  id: string;
  name: string;
}

interface CandidateOption {
  id: string;
  name: string | null;
  email: string | null;
}

interface PastSend {
  id: string;
  timestamp: string;
  actor: string | null;
  title: string | null;
  count: number;
  emailed: number;
  failed: number;
  attachmentName: string | null;
  targeted: boolean;
}

type TargetMode = "all" | "formation" | "precis";

export default function AdminNotificationsPage() {
  const queryClient = useQueryClient();
  const [title, setTitle] = useState("");
  const [message, setMessage] = useState("");
  const [targetMode, setTargetMode] = useState<TargetMode>("all");
  const [formationId, setFormationId] = useState("all");
  const [sendEmail, setSendEmail] = useState(false);
  const [isSending, setIsSending] = useState(false);

  // Ciblage précis : recherche + sélection.
  const [search, setSearch] = useState("");
  const [results, setResults] = useState<CandidateOption[]>([]);
  const [searching, setSearching] = useState(false);
  const [selected, setSelected] = useState<CandidateOption[]>([]);

  // Pièce jointe (document officiel PDF, 5 Mo max).
  const [attachment, setAttachment] = useState<{ key: string; filename: string } | null>(null);
  const [uploading, setUploading] = useState(false);

  const { data: formations } = useQuery({
    queryKey: ["formations"],
    queryFn: () => apiFetch<FormationOption[]>("/api/formations"),
  });

  const history = useQuery({
    queryKey: ["admin-notifications-history"],
    queryFn: () => apiFetch<{ sends: PastSend[] }>("/api/admin/notifications/bulk", {}, false),
  });

  // Entrée depuis une fiche candidat : /admin/notifications?userId=<id>.
  useEffect(() => {
    const userId = new URLSearchParams(window.location.search).get("userId");
    if (!userId) return;
    apiFetch<CandidateOption>(`/api/users/${encodeURIComponent(userId)}`, {}, false)
      .then((u) => {
        if (u?.id) {
          setSelected([{ id: u.id, name: u.name ?? null, email: u.email ?? null }]);
          setTargetMode("precis");
        }
      })
      .catch(() => toast.error("Candidat introuvable pour le ciblage"));
    window.history.replaceState({}, "", window.location.pathname);
  }, []);

  const runSearch = async () => {
    const q = search.trim();
    if (q.length < 2) { toast.error("Tapez au moins 2 caractères"); return; }
    setSearching(true);
    try {
      const data = await apiFetch<{ items?: CandidateOption[] }>(
        `/api/users?q=${encodeURIComponent(q)}&limit=10`, {}, false,
      );
      setResults((data?.items ?? []).filter((u) => !selected.some((s) => s.id === u.id)));
    } catch {
      toast.error("Recherche impossible");
    } finally {
      setSearching(false);
    }
  };

  const handleFile = async (file: File | undefined) => {
    if (!file) return;
    if (file.type !== "application/pdf") { toast.error("Seuls les PDF sont acceptés"); return; }
    if (file.size > 5 * 1024 * 1024) { toast.error("Document trop volumineux (max 5 Mo)"); return; }
    setUploading(true);
    try {
      const form = new FormData();
      form.append("file", file);
      form.append("purpose", "temporary");
      const res = await fetch("/api/upload", { method: "POST", body: form });
      const data = (await res.json().catch(() => ({}))) as { key?: string; filename?: string; error?: string; message?: string };
      if (!res.ok || !data.key) throw new Error(data.error || data.message || "Téléversement impossible");
      setAttachment({ key: data.key, filename: data.filename || file.name });
      toast.success("Document joint prêt à envoyer");
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Téléversement impossible");
    } finally {
      setUploading(false);
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!title.trim() || !message.trim()) {
      toast.error("Veuillez remplir tous les champs");
      return;
    }
    if (targetMode === "precis" && selected.length === 0) {
      toast.error("Sélectionnez au moins un candidat");
      return;
    }
    if (targetMode === "formation" && !formationId) {
      toast.error("Choisissez une formation");
      return;
    }

    setIsSending(true);
    try {
      const res = await apiFetch<{ message?: string; failed?: number }>(
        "/api/admin/notifications/bulk",
        {
          method: "POST",
          body: JSON.stringify({
            title: title.trim(),
            message: message.trim(),
            formationId: targetMode === "formation" ? formationId : undefined,
            userIds: targetMode === "precis" ? selected.map((s) => s.id) : undefined,
            sendEmail,
            attachmentKey: attachment?.key,
            attachmentName: attachment?.filename,
          }),
        },
      );

      if ((res.failed ?? 0) > 0) toast.warning(res.message || "Envoyé avec des échecs");
      else toast.success(res.message || "Notification envoyée !");
      setTitle("");
      setMessage("");
      setSelected([]);
      setResults([]);
      setAttachment(null);
      queryClient.invalidateQueries({ queryKey: ["admin-notifications-history"] });
    } catch (error: unknown) {
      toast.error(error instanceof Error ? error.message : "Erreur lors de l'envoi");
    } finally {
      setIsSending(false);
    }
  };

  return (
    <div className="p-4 md:p-8 max-w-7xl mx-auto space-y-6">
        <PageHeader
          title="Communication groupée"
          description="Envoyez annonces et documents officiels à vos candidats"
        />

        <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
          {/* Main Form */}
          <Card className="lg:col-span-2 p-4 sm:p-8 bg-white dark:bg-slate-900 shadow-xl border-none ring-1 ring-slate-200 dark:ring-slate-800 overflow-hidden relative">
            <div className="absolute top-0 right-0 p-4 opacity-5">
              <Send className="w-32 h-32 text-slate-900 dark:text-slate-100" />
            </div>

            <form onSubmit={handleSubmit} className="space-y-6 relative z-10">
              <div className="space-y-2">
                <Label htmlFor="title" className="text-sm font-bold text-slate-700 dark:text-slate-200">Titre de l'annonce</Label>
                <Input
                  id="title"
                  placeholder="Ex: Ouverture des inscriptions pour la session de Mai"
                  value={title}
                  onChange={(e) => setTitle(e.target.value)}
                  className="h-12 border-slate-200 dark:border-slate-700 focus:ring-red-500"
                />
              </div>

              <div className="space-y-2">
                <Label htmlFor="message" className="text-sm font-bold text-slate-700 dark:text-slate-200">Message</Label>
                <Textarea
                  id="message"
                  placeholder="Rédigez votre message ici..."
                  className="min-h-[200px] border-slate-200 dark:border-slate-700 focus:ring-red-500 resize-none"
                  value={message}
                  onChange={(e) => setMessage(e.target.value)}
                />
                <p className="text-xs text-slate-500 dark:text-slate-400 italic">Ce message apparaîtra sur le tableau de bord de chaque candidat sélectionné.</p>
              </div>

              {/* Pièce jointe : document officiel PDF */}
              <div className="space-y-2">
                <Label htmlFor="attachment" className="text-sm font-bold text-slate-700 dark:text-slate-200">Document officiel joint (PDF, 5 Mo max, optionnel)</Label>
                {attachment ? (
                  <div className="flex items-center gap-2 rounded-xl bg-slate-50 dark:bg-slate-800 px-3 py-2 text-sm">
                    <Paperclip className="w-4 h-4 text-slate-500" aria-hidden="true" />
                    <span className="truncate font-medium">{attachment.filename}</span>
                    <Button type="button" variant="ghost" size="sm" className="ml-auto h-8 px-2" onClick={() => setAttachment(null)} aria-label="Retirer le document joint">
                      <X className="w-4 h-4" aria-hidden="true" />
                    </Button>
                  </div>
                ) : (
                  <Input
                    id="attachment"
                    type="file"
                    accept="application/pdf"
                    disabled={uploading}
                    onChange={(e) => void handleFile(e.target.files?.[0])}
                    className="h-12 border-slate-200 dark:border-slate-700"
                  />
                )}
                {uploading && <p className="text-xs text-slate-500">Téléversement en cours…</p>}
              </div>

              <div className="pt-4 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 border-t border-slate-100 dark:border-slate-800">
                <div className="flex items-center gap-2">
                  <input
                    type="checkbox"
                    id="sendEmail"
                    checked={sendEmail}
                    onChange={(e) => setSendEmail(e.target.checked)}
                    className="h-6 w-6 rounded border-slate-300 text-red-600 focus:ring-red-500"
                  />
                  <Label htmlFor="sendEmail" className="text-sm font-medium text-slate-600 dark:text-slate-300 cursor-pointer">
                    Doubler par Email (Confirmation d'inscription)
                  </Label>
                </div>

                <Button
                  disabled={isSending || uploading}
                  className="text-white px-8 h-12 rounded-xl shadow-lg shadow-red-200 transition-all active:scale-95 gap-2 bg-red-600 hover:bg-red-700"
                >
                  {isSending ? (
                    <Loader2 className="w-5 h-5 animate-spin" />
                  ) : (
                    <Send className="w-5 h-5" />
                  )}
                  Diffuser l'annonce
                </Button>
              </div>
            </form>
          </Card>

          {/* Sidebar / Settings */}
          <div className="space-y-6">
            <Card className="p-6 bg-white dark:bg-slate-900 shadow-lg border-none ring-1 ring-slate-200 dark:ring-slate-800">
              <div className="flex items-center gap-2 mb-4 text-slate-800 dark:text-slate-100 font-bold">
                <Target className="w-5 h-5 text-red-500" />
                Ciblage
              </div>

              <div className="space-y-3">
                <div className="flex gap-2">
                  {(["all", "formation", "precis"] as TargetMode[]).map((m) => (
                    <Button
                      key={m}
                      type="button"
                      variant={targetMode === m ? "default" : "outline"}
                      size="sm"
                      className="rounded-lg text-xs"
                      onClick={() => setTargetMode(m)}
                    >
                      {m === "all" ? "Tous" : m === "formation" ? "Formation" : "Précis"}
                    </Button>
                  ))}
                </div>

                {targetMode === "formation" && (
                  <div className="space-y-2">
                    <Label htmlFor="formation-target" className="text-sm font-bold text-slate-700 dark:text-slate-200">
                      Destinataires
                    </Label>
                    <Select value={formationId} onValueChange={setFormationId}>
                      <SelectTrigger id="formation-target">
                        <SelectValue />
                      </SelectTrigger>
                      <SelectContent>
                        <SelectItem value="all">Tous les candidats</SelectItem>
                        {formations?.map((f) => (
                          <SelectItem key={f.id} value={f.id}>
                            {f.name}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  </div>
                )}

                {targetMode === "precis" && (
                  <div className="space-y-2">
                    <Label htmlFor="candidate-search" className="text-sm font-bold text-slate-700 dark:text-slate-200">
                      Candidats précis ({selected.length} sélectionné{selected.length > 1 ? "s" : ""})
                    </Label>
                    <div className="flex gap-2">
                      <Input
                        id="candidate-search"
                        placeholder="Nom ou e-mail (2 lettres min)"
                        value={search}
                        onChange={(e) => setSearch(e.target.value)}
                        onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); void runSearch(); } }}
                        className="h-11"
                      />
                      <Button type="button" variant="outline" className="h-11" disabled={searching} onClick={() => void runSearch()}>
                        {searching ? <Loader2 className="w-4 h-4 animate-spin" /> : "OK"}
                      </Button>
                    </div>
                    {results.length > 0 && (
                      <ul className="max-h-40 space-y-1 overflow-y-auto rounded-xl border border-slate-200 dark:border-slate-700 p-2">
                        {results.map((u) => (
                          <li key={u.id} className="flex items-center gap-2 text-sm">
                            <span className="min-w-0 flex-1 truncate">{u.name || "Sans nom"} <span className="text-xs text-slate-500">{u.email}</span></span>
                            <Button
                              type="button" variant="ghost" size="sm" className="h-8 px-2"
                              onClick={() => { setSelected((s) => [...s, u]); setResults((r) => r.filter((x) => x.id !== u.id)); }}
                              aria-label={`Ajouter ${u.name || u.email}`}
                            >
                              <UserPlus className="w-4 h-4" aria-hidden="true" />
                            </Button>
                          </li>
                        ))}
                      </ul>
                    )}
                    {selected.length > 0 && (
                      <ul className="space-y-1">
                        {selected.map((u) => (
                          <li key={u.id} className="flex items-center gap-2 rounded-lg bg-emerald-50 dark:bg-emerald-950 px-2 py-1 text-xs">
                            <span className="min-w-0 flex-1 truncate font-medium">{u.name || "Sans nom"} · {u.email}</span>
                            <Button
                              type="button" variant="ghost" size="sm" className="h-7 px-1.5"
                              onClick={() => setSelected((s) => s.filter((x) => x.id !== u.id))}
                              aria-label={`Retirer ${u.name || u.email}`}
                            >
                              <X className="w-3.5 h-3.5" aria-hidden="true" />
                            </Button>
                          </li>
                        ))}
                      </ul>
                    )}
                  </div>
                )}
              </div>
            </Card>

            <Card className="p-6 bg-slate-900 dark:bg-slate-800 border-none shadow-lg text-white">
              <div className="flex items-center gap-2 mb-3 text-amber-400 font-bold">
                <Info className="w-5 h-5" />
                Conseil Admin
              </div>
              <p className="text-xs text-slate-300 leading-relaxed">
                Les notifications groupées sont un outil puissant. Pour un impact maximum :
              </p>
              <ul className="mt-3 space-y-2 text-xs text-slate-300">
                <li className="flex gap-2">
                  <div className="w-1 h-1 rounded-full bg-amber-400 mt-1.5 shrink-0" />
                  Soyez concis et clair dans vos titres.
                </li>
                <li className="flex gap-2">
                  <div className="w-1 h-1 rounded-full bg-amber-400 mt-1.5 shrink-0" />
                  Utilisez l'email uniquement pour les annonces CRITIQUES.
                </li>
              </ul>
            </Card>
          </div>
        </div>

        {/* Historique des envois */}
        <Card className="p-4 sm:p-6 bg-white dark:bg-slate-900 shadow-lg border-none ring-1 ring-slate-200 dark:ring-slate-800">
          <div className="mb-4 flex items-center gap-2 font-bold text-slate-800 dark:text-slate-100">
            <History className="w-5 h-5 text-slate-500" aria-hidden="true" />
            Derniers envois
          </div>
          {history.isLoading ? (
            <p className="text-sm text-slate-500">Chargement…</p>
          ) : (history.data?.sends?.length ?? 0) === 0 ? (
            <p className="text-sm text-slate-500 dark:text-slate-400">Aucun envoi enregistré pour le moment.</p>
          ) : (
            <div className="overflow-x-auto rounded-xl border border-slate-200 dark:border-slate-800" tabIndex={0} role="region" aria-label="Historique des envois, tableau">
              <table className="w-full min-w-[46rem] text-left text-sm">
                <thead className="bg-slate-50 text-xs font-bold text-slate-600 dark:bg-slate-800 dark:text-slate-300">
                  <tr>
                    <th scope="col" className="px-3 py-2">Date</th>
                    <th scope="col" className="px-3 py-2">Titre</th>
                    <th scope="col" className="px-3 py-2">Destinataires</th>
                    <th scope="col" className="px-3 py-2">E-mails</th>
                    <th scope="col" className="px-3 py-2">Document</th>
                    <th scope="col" className="px-3 py-2">Par</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                  {history.data!.sends.map((s) => (
                    <tr key={s.id}>
                      <td className="px-3 py-2 whitespace-nowrap text-slate-600 dark:text-slate-300">{formatDateTime(s.timestamp)}</td>
                      <td className="px-3 py-2 font-semibold">{s.title ?? "—"}</td>
                      <td className="px-3 py-2 tabular-nums">{s.count}{s.targeted ? " (ciblé)" : ""}</td>
                      <td className="px-3 py-2 tabular-nums">{s.emailed}{s.failed > 0 && <span className="text-rose-600"> · {s.failed} échec{s.failed > 1 ? "s" : ""}</span>}</td>
                      <td className="px-3 py-2">{s.attachmentName ?? "—"}</td>
                      <td className="px-3 py-2 text-slate-600 dark:text-slate-300">{s.actor ?? "—"}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </Card>
    </div>
  );
}
