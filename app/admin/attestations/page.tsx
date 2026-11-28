"use client";

import { useEffect, useState, useCallback } from "react";
import { useRouter, useSearchParams, usePathname } from "next/navigation";
import { useDebounce } from "@/hooks/use-debounce";
import { Card } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { PageHeader } from "@/components/admin/PageHeader";
import { StatusBadge } from "@/components/admin/StatusBadge";
import { formatDate } from "@/lib/admin/format";
import { Label } from "@/components/ui/label";
import { EmptyState } from "@/components/EmptyState";
import { ErrorState } from "@/components/ErrorState";
import {
  Loader2, Plus, Download, Eye, Edit, Trash2, Copy, Check, Search, Filter, X,
  FileText, GraduationCap, Award, Calendar, User
} from "lucide-react";
import Link from "next/link";
import { toast } from "sonner";
import { apiFetch } from "@/lib/api-client";
import { SoftDeleteAttestationDialog } from "@/components/admin/attestations/SoftDeleteAttestationDialog";

const STATUS_VALUES = ["PENDING", "VALIDATED", "REJECTED", "CLAIMED", "REVOKED"];
const ALL = "ALL";

type Attestation = {
  id: string;
  code: string;
  fullName: string;
  formation: { name: string };
  type: string;
  status: string;
  /** Renseigné par l'API : ligne retirée du vérificateur, preuve conservée. */
  deletedAt?: string | null;
  issuedAt: string;
  userId?: string;
};

export default function AdminAttestationsPage() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const pathname = usePathname();

  const [attestations, setAttestations] = useState<Attestation[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState(false);
  // État initial lu depuis l'URL (lien partagé / Back-Forward)
  const [search, setSearch] = useState(() => searchParams.get("q") || "");
  const [status, setStatus] = useState(() => {
    const st = searchParams.get("status") || "";
    return STATUS_VALUES.includes(st) ? st : "";
  });
  const [type, setType] = useState(() => {
    const ty = searchParams.get("type") || "";
    return ["FORMATION", "STAGE", "CERTIFICATION"].includes(ty) ? ty : "";
  });
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [viewMode, setViewMode] = useState<"grid" | "list">(() => {
    const vw = searchParams.get("view");
    return vw === "list" ? "list" : "grid";
  });
  // Cible de la suppression logique en cours de confirmation (le motif est
  // demandé par le dialogue, jamais ici).
  const [deleteTarget, setDeleteTarget] = useState<Attestation | null>(null);
  const [isMounted, setIsMounted] = useState(false);
  const debouncedSearch = useDebounce(search, 500);
  

  // Statistiques
  const stats = {
    // L'API renvoie tout le résultat filtré (sans pagination) : le total est
    // donc celui des filtres actifs, pas un total global de la base.
    total: attestations.length,
    validated: attestations.filter(a => a.status === "VALIDATED").length,
    pending: attestations.filter(a => a.status === "PENDING").length,
    rejected: attestations.filter(a => a.status === "REJECTED").length,
    claimed: attestations.filter(a => a.status === "CLAIMED").length,
    revoked: attestations.filter(a => a.status === "REVOKED").length,
  };

  useEffect(() => {
    setIsMounted(true);
  }, []);

  const writeUrl = useCallback(
    (next: { q: string; status: string; type: string; view: string }) => {
      const params = new URLSearchParams();
      if (next.q) params.set("q", next.q);
      if (next.status) params.set("status", next.status);
      if (next.type) params.set("type", next.type);
      if (next.view && next.view !== "grid") params.set("view", next.view);
      const query = params.toString();
      router.push(query ? `${pathname}?${query}` : pathname, { scroll: false });
    },
    [pathname, router],
  );

  const fetchAttestations = useCallback(
    async (q: string, st: string, ty: string) => {
      setLoading(true);
      try {
        const params = new URLSearchParams();
        if (q) params.append("search", q);
        if (st) params.append("status", st);
        if (ty) params.append("type", ty);

        const data = await apiFetch(`/api/attestations?${params.toString()}`);
        setAttestations(Array.isArray(data) ? data : []);
        setLoadError(false);
      } catch (err) {
        console.error("[admin/attestations] chargement impossible:", err);
        setAttestations([]);
        setLoadError(true);
        toast.error("Impossible de charger les attestations.");
      } finally {
        setLoading(false);
      }
    },
    [],
  );

  // Recherche debouncée + selects → URL (partageable) + rechargement serveur
  useEffect(() => {
    if (!isMounted) return;
    writeUrl({ q: debouncedSearch, status, type, view: viewMode });
    fetchAttestations(debouncedSearch, status, type);
  }, [debouncedSearch, status, type, viewMode, isMounted, writeUrl, fetchAttestations]);

  // Back/Forward ou lien partagé → les contrôles suivent l'URL
  // (sauf la frappe en cours dans la recherche)
  useEffect(() => {
    if (document.activeElement?.id !== "attestations-search") {
      const q = searchParams.get("q") || "";
      if (q !== search) setSearch(q);
    }
    const st = searchParams.get("status") || "";
    if (st !== status) setStatus(STATUS_VALUES.includes(st) ? st : "");
    const ty = searchParams.get("type") || "";
    if (ty !== type) setType(["FORMATION", "STAGE", "CERTIFICATION"].includes(ty) ? ty : "");
    const vw = searchParams.get("view");
    if ((vw === "grid" || vw === "list") && vw !== viewMode) setViewMode(vw);
  }, [searchParams]);

  const handleCopyCode = async (code: string, id: string) => {
    try {
      await navigator.clipboard.writeText(code);
      setCopiedId(id);
      toast.success("Code copié");
      setTimeout(() => setCopiedId(null), 2000);
    } catch {
      toast.error("Impossible de copier le code");
    }
  };

  // Le dialogue partagé exécute le DELETE (avec motif obligatoire) ; la page
  // se contente de retirer la ligne de l'affichage courant.
  const handleDeleted = useCallback((result: { id: string }) => {
    setAttestations((prev) => prev.filter((a) => a.id !== result.id));
    setDeleteTarget(null);
  }, []);

  const handleExport = () => {
    window.open("/api/admin/attestations/export", "_blank");
    toast.success("Préparation de l'exportation complète...");
  };

  // handleDownloadTranscript was removed to use shared logic

  const getTypeIcon = (type: string) => {
    switch (type) {
      case "FORMATION": return GraduationCap;
      case "STAGE": return FileText;
      case "CERTIFICATION": return Award;
      default: return FileText;
    }
  };

  // Le filtrage est effectué côté serveur (search/status/type) — source unique
  const filteredAttestations = attestations;

  return (
    <div className="p-4 md:p-8 max-w-7xl mx-auto space-y-6">
      <div>
        <PageHeader
          title="Attestations"
          description="Gérez toutes les attestations délivrées"
          action={
            <div className="flex flex-wrap gap-2 w-full sm:w-auto">
              <Button onClick={handleExport} variant="outline" className="gap-2 border-brand/30 text-brand-dark hover:bg-brand/10 dark:text-brand flex-1 sm:flex-none">
                <Download className="w-4 h-4" aria-hidden="true" />
                Exporter Excel
              </Button>
              <Button asChild className="gap-2 bg-gradient-to-r from-brand to-brand-dark hover:from-brand-dark hover:to-brand-dark flex-1 sm:flex-none">
                <Link href="/admin/attestations/new">
                  <Plus className="w-4 h-4" aria-hidden="true" />
                  Nouvelle
                </Link>
              </Button>
            </div>
          }
        />

        {/* Statistiques */}
        <div className="grid grid-cols-1 sm:grid-cols-3 lg:grid-cols-6 gap-4">
          <Card className="p-4 bg-white dark:bg-slate-900 shadow-sm hover:shadow-md transition-shadow">
            <div className="flex items-center gap-3">
              <div className="p-2 bg-brand/10 rounded-lg">
                <FileText className="w-5 h-5 text-brand" />
              </div>
              <div>
                <p className="text-xs text-slate-500 dark:text-slate-400 uppercase font-bold tracking-wider">Total (filtres actifs)</p>
                <p className="text-xl font-black text-slate-900 dark:text-slate-50">{stats.total}</p>
              </div>
            </div>
          </Card>
          <Card className="p-4 bg-white dark:bg-slate-900 shadow-sm border-l-4 border-emerald-500 hover:shadow-md transition-shadow">
            <div className="flex items-center gap-3">
              <div className="p-2 bg-emerald-50 rounded-lg">
                <Check className="w-5 h-5 text-emerald-600" />
              </div>
              <div>
                <p className="text-xs text-slate-500 dark:text-slate-400 uppercase font-bold tracking-wider">Validées</p>
                <p className="text-xl font-black text-emerald-600">{stats.validated}</p>
              </div>
            </div>
          </Card>
          <Card className="p-4 bg-white dark:bg-slate-900 shadow-sm border-l-4 border-amber-500 hover:shadow-md transition-shadow">
            <div className="flex items-center gap-3">
              <div className="p-2 bg-amber-50 rounded-lg">
                <Loader2 className="w-5 h-5 text-amber-600" />
              </div>
              <div>
                <p className="text-xs text-slate-500 dark:text-slate-400 uppercase font-bold tracking-wider">En attente</p>
                <p className="text-xl font-black text-amber-600">{stats.pending}</p>
              </div>
            </div>
          </Card>
          <Card className="p-4 bg-white dark:bg-slate-900 shadow-sm border-l-4 border-rose-500 hover:shadow-md transition-shadow">
            <div className="flex items-center gap-3">
              <div className="p-2 bg-rose-50 rounded-lg">
                <Trash2 className="w-5 h-5 text-rose-600" />
              </div>
              <div>
                <p className="text-xs text-slate-500 dark:text-slate-400 uppercase font-bold tracking-wider">Rejetées</p>
                <p className="text-xl font-black text-rose-600">{stats.rejected}</p>
              </div>
            </div>
          </Card>
          <Card className="p-4 bg-white dark:bg-slate-900 shadow-sm border-l-4 border-blue-500 hover:shadow-md transition-shadow">
            <div className="flex items-center gap-3">
              <div className="p-2 bg-blue-50 dark:bg-blue-950 rounded-lg">
                <Download className="w-5 h-5 text-blue-600" aria-hidden="true" />
              </div>
              <div>
                <p className="text-xs text-slate-500 dark:text-slate-400 uppercase font-bold tracking-wider">Récupérées</p>
                <p className="text-xl font-black text-blue-600">{stats.claimed}</p>
              </div>
            </div>
          </Card>
          <Card className="p-4 bg-white dark:bg-slate-900 shadow-sm border-l-4 border-rose-500 hover:shadow-md transition-shadow">
            <div className="flex items-center gap-3">
              <div className="p-2 bg-rose-50 dark:bg-rose-950 rounded-lg">
                <X className="w-5 h-5 text-rose-600" aria-hidden="true" />
              </div>
              <div>
                <p className="text-xs text-slate-500 dark:text-slate-400 uppercase font-bold tracking-wider">Révoquées</p>
                <p className="text-xl font-black text-rose-600">{stats.revoked}</p>
              </div>
            </div>
          </Card>
        </div>

        {/* Filtres */}
        <Card className="p-4 bg-white dark:bg-slate-900 shadow-sm">
          <div className="flex items-center gap-2 mb-3">
            <Filter className="w-4 h-4 text-slate-500 dark:text-slate-400" aria-hidden="true" />
            <span id="attestations-filters-title" className="text-sm font-semibold text-slate-700 dark:text-slate-300">Filtres</span>
          </div>
          {isMounted && (
            <div className="grid grid-cols-1 md:grid-cols-4 gap-4" role="group" aria-labelledby="attestations-filters-title">
              <div className="md:col-span-2">
                <Label htmlFor="attestations-search">Rechercher</Label>
                <div className="relative mt-1">
                  <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-slate-500 dark:text-slate-400" aria-hidden="true" />
                  <Input
                    id="attestations-search"
                    value={search}
                    onChange={(e) => setSearch(e.target.value)}
                    placeholder="Rechercher par nom, code ou formation..."
                    autoComplete="off"
                    className="pl-10 min-h-[44px]"
                  />
                </div>
              </div>
              <div>
                <Label htmlFor="attestations-filter-status">Statut</Label>
                <Select value={status || ALL} onValueChange={(v) => setStatus(v === ALL ? "" : v)}>
                  <SelectTrigger id="attestations-filter-status" className="mt-1 dark:bg-slate-900 dark:border-slate-700">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value={ALL}>Tous les statuts</SelectItem>
                    <SelectItem value="PENDING">En attente</SelectItem>
                    <SelectItem value="VALIDATED">Validée</SelectItem>
                    <SelectItem value="REJECTED">Rejetée</SelectItem>
                    <SelectItem value="CLAIMED">Récupérée</SelectItem>
                    <SelectItem value="REVOKED">Révoquée</SelectItem>
                  </SelectContent>
                </Select>
              </div>
              <div>
                <Label htmlFor="attestations-filter-type">Type</Label>
                <Select value={type || ALL} onValueChange={(v) => setType(v === ALL ? "" : v)}>
                  <SelectTrigger id="attestations-filter-type" className="mt-1 dark:bg-slate-900 dark:border-slate-700">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value={ALL}>Tous les types</SelectItem>
                    <SelectItem value="FORMATION">Formation</SelectItem>
                    <SelectItem value="STAGE">Stage</SelectItem>
                    <SelectItem value="CERTIFICATION">Certification</SelectItem>
                  </SelectContent>
                </Select>
              </div>
            </div>
          )}
          {(search || status || type) && (
            <div className="mt-3 flex flex-wrap items-center gap-2">
              <Button
                variant="outline"
                onClick={() => {
                  setSearch("");
                  setStatus("");
                  setType("");
                }}
                className="gap-2 text-xs min-h-[44px]"
              >
                <X className="w-3 h-3" aria-hidden="true" />
                Réinitialiser les filtres
              </Button>
              <Badge variant="secondary" aria-live="polite">{filteredAttestations.length} résultat(s)</Badge>
            </div>
          )}
        </Card>

        {/* Toggle Vue */}
        <div className="flex items-center gap-2" role="group" aria-label="Mode d'affichage">
          <Button
            variant={viewMode === "grid" ? "default" : "outline"}
            onClick={() => setViewMode("grid")}
            aria-pressed={viewMode === "grid"}
            className="text-xs min-h-[44px]"
          >
            Grille
          </Button>
          <Button
            variant={viewMode === "list" ? "default" : "outline"}
            onClick={() => setViewMode("list")}
            aria-pressed={viewMode === "list"}
            className="text-xs min-h-[44px]"
          >
            Liste
          </Button>
        </div>

        {/* Contenu */}
        {loading && attestations.length === 0 ? (
          <Card className="p-6 sm:p-12 bg-white dark:bg-slate-900 shadow-sm">
            <div className="flex flex-col items-center justify-center" role="status" aria-label="Chargement des attestations">
              <Loader2 className="animate-spin w-8 h-8 text-slate-500 dark:text-slate-400 mb-3" aria-hidden="true" />
              <p className="text-sm text-slate-500 dark:text-slate-400">Chargement des attestations...</p>
            </div>
          </Card>
        ) : loadError && attestations.length === 0 ? (
          <Card className="bg-white dark:bg-slate-900 shadow-sm">
            <ErrorState
              title="Impossible de charger les attestations"
              description="Une erreur est survenue lors du chargement des données."
              onRetry={() => fetchAttestations(debouncedSearch, status, type)}
            />
          </Card>
        ) : filteredAttestations.length === 0 ? (
          <Card className="bg-white dark:bg-slate-900 shadow-sm">
            <EmptyState
              title={(search || status || type) ? "Aucune attestation trouvée" : "Aucune attestation"}
              description={(search || status || type)
                ? "Nous n'avons trouvé aucune attestation correspondant à vos critères."
                : "Aucune attestation délivrée pour le moment."}
              primaryAction={(search || status || type)
                ? { label: "Réinitialiser les filtres", onClick: () => { setSearch(""); setStatus(""); setType(""); } }
                : { label: "Nouvelle attestation", onClick: () => router.push("/admin/attestations/new") }}
            />
          </Card>
        ) : viewMode === "grid" ? (
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
            {filteredAttestations.map((a) => {
              const TypeIcon = getTypeIcon(a.type);
              // Une ligne déjà supprimée logiquement est figée côté serveur (409) :
              // on le dit dans la ligne plutôt que de laisser confirmer un refus acquitté.
              const isSoftDeleted = Boolean(a.deletedAt);
              return (
                <Card key={a.id} className="p-5 bg-white dark:bg-slate-900 shadow-sm hover:shadow-md transition-all duration-200">
                  <div className="flex items-start justify-between mb-3">
                    <div className="flex items-center gap-2">
                      <div className="w-10 h-10 rounded-lg bg-gradient-to-br from-brand to-brand-dark flex items-center justify-center shadow-lg shadow-brand/20">
                        <TypeIcon className="w-5 h-5 text-white" />
                      </div>
                      <div>
                        <p className="text-xs text-slate-500 dark:text-slate-400 uppercase font-bold tracking-tighter">{a.type}</p>
                        <p className="font-bold text-slate-800 dark:text-slate-100 truncate max-w-[150px]">{a.formation?.name || "-"}</p>
                      </div>
                    </div>
                    <div className="flex flex-col items-end gap-1">
                      <StatusBadge domain="attestation" status={a.status} />
                      {isSoftDeleted ? (
                        <Badge variant="outline" className="border-rose-200 bg-rose-50 text-rose-700 text-xs">
                          Supprimée (logique)
                        </Badge>
                      ) : null}
                    </div>
                  </div>

                  <div className="space-y-2 mb-4">
                    <div className="flex items-center gap-2 text-sm text-slate-700 dark:text-slate-300">
                      <User className="w-4 h-4 text-slate-500 dark:text-slate-400" aria-hidden="true" />
                      <span className="font-bold">{a.fullName}</span>
                    </div>
                    <div className="flex items-center gap-2 text-sm text-slate-500 dark:text-slate-400">
                      <Calendar className="w-4 h-4 text-slate-500 dark:text-slate-400" aria-hidden="true" />
                      <span>{formatDate(a.issuedAt, "-")}</span>
                    </div>
                    <div className="flex items-center gap-2 text-xs font-mono bg-slate-50 dark:bg-slate-800 border border-slate-100 dark:border-slate-700 px-2 py-1.5 rounded-lg group">
                      <Copy className="w-3 h-3 text-slate-500 dark:text-slate-400" aria-hidden="true" />
                      <span className="text-slate-600 dark:text-slate-400 flex-1 truncate">{a.code}</span>
                      <Button
                        type="button"
                        variant="ghost"
                        onClick={() => handleCopyCode(a.code, a.id)}
                        aria-label={`Copier le code ${a.code}`}
                        className="h-11 w-11 p-0 -my-2 rounded-xl hover:bg-white dark:hover:bg-slate-800 hover:shadow-sm"
                      >
                        {copiedId === a.id ? (
                          <Check className="w-3 h-3 text-emerald-500" aria-hidden="true" />
                        ) : (
                          <Copy className="w-3 h-3 text-slate-500 dark:text-slate-400" aria-hidden="true" />
                        )}
                      </Button>
                    </div>
                  </div>

                  <div className="flex gap-2 pt-3 border-t dark:border-slate-700">
                    <Link href={`/admin/attestations/${a.id}`} className="flex-1">
                      <Button variant="outline" className="w-full gap-2 text-xs min-h-[44px]">
                        <Eye className="w-3 h-3" aria-hidden="true" />
                        Voir
                      </Button>
                    </Link>
                    <Link href={`/admin/attestations/${a.id}/edit`} className="flex-1">
                      <Button variant="outline" className="w-full gap-2 text-xs min-h-[44px]">
                        <Edit className="w-3 h-3" aria-hidden="true" />
                        Modif.
                      </Button>
                    </Link>
                    <Button
                      variant="outline"
                      onClick={() => setDeleteTarget(a)}
                      disabled={isSoftDeleted}
                      aria-label={
                        isSoftDeleted
                          ? `Attestation de ${a.fullName} déjà supprimée logiquement`
                          : `Supprimer logiquement l'attestation de ${a.fullName}`
                      }
                      title={isSoftDeleted ? "Déjà supprimée logiquement" : "Suppression logique (motif obligatoire)"}
                      className="h-11 w-11 p-0 text-rose-400 hover:text-rose-600 hover:bg-rose-50 border-transparent hover:border-rose-100 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-rose-600"
                    >
                      <Trash2 className="w-4 h-4" aria-hidden="true" />
                    </Button>
                  </div>
                </Card>
              );
            })}
          </div>
        ) : (
          <Card className="bg-white dark:bg-slate-900 shadow-sm overflow-hidden border border-slate-100 dark:border-slate-800 rounded-xl">
            <div className="divide-y divide-slate-50 dark:divide-slate-800">
              {filteredAttestations.map((a) => {
                const TypeIcon = getTypeIcon(a.type);
                // Une ligne déjà supprimée logiquement est figée côté serveur (409) :
                // on le dit dans la ligne plutôt que de laisser confirmer un refus acquitté.
                const isSoftDeleted = Boolean(a.deletedAt);
                return (
                  <div key={a.id} className="p-4 flex flex-col md:flex-row md:items-center gap-4 hover:bg-slate-50/50 dark:hover:bg-slate-800/50 transition-colors group">
                    <div className="flex items-center gap-4 flex-1 min-w-0">
                      <div className="w-10 h-10 rounded-xl bg-slate-100 dark:bg-slate-800 flex items-center justify-center flex-shrink-0 group-hover:bg-brand group-hover:text-white transition-colors">
                        <TypeIcon className="w-5 h-5 text-slate-500 dark:text-slate-400 group-hover:text-white" />
                      </div>
                      <div className="flex-1 min-w-0">
                        <p className="font-bold text-slate-800 dark:text-slate-100 truncate">{a.fullName}</p>
                        <p className="text-xs text-slate-500 dark:text-slate-400 truncate mt-0.5">
                          {a.formation?.name || "-"} • <span className="uppercase font-black text-xs tracking-widest">{a.type}</span>
                        </p>
                      </div>
                    </div>
                    
                    <div className="flex flex-wrap items-center justify-between md:justify-end gap-3 md:gap-6">
                      <div className="flex items-center gap-3">
                        <div className="flex items-center gap-2">
                          <StatusBadge domain="attestation" status={a.status} />
                          {isSoftDeleted ? (
                            <Badge variant="outline" className="border-rose-200 bg-rose-50 text-rose-700 text-xs uppercase tracking-tighter">
                              Supprimée
                            </Badge>
                          ) : null}
                        </div>
                        <div className="flex items-center gap-2 text-xs font-mono bg-slate-100 dark:bg-slate-800 px-2 py-1 rounded-lg text-slate-500 dark:text-slate-400">
                          <span>{a.code.slice(-10)}</span>
                        </div>
                      </div>

                      <div className="flex items-center gap-2">
                        <div className="flex gap-1">
                          <Link href={`/admin/attestations/${a.id}`}>
                            <Button variant="ghost" aria-label={`Voir ${a.fullName}`} className="h-11 w-11 text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-50 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand">
                              <Eye className="w-4 h-4" aria-hidden="true" />
                            </Button>
                          </Link>
                           <Link href={`/admin/attestations/${a.id}/edit`}>
                            <Button variant="ghost" aria-label={`Modifier ${a.fullName}`} className="h-11 w-11 text-slate-500 dark:text-slate-400 hover:text-brand focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand">
                              <Edit className="w-4 h-4" aria-hidden="true" />
                            </Button>
                          </Link>
                          <Button
                            variant="ghost"
                            onClick={() => setDeleteTarget(a)}
                            disabled={isSoftDeleted}
                            aria-label={
                              isSoftDeleted
                                ? `Attestation de ${a.fullName} déjà supprimée logiquement`
                                : `Supprimer logiquement l'attestation de ${a.fullName}`
                            }
                            title={isSoftDeleted ? "Déjà supprimée logiquement" : "Suppression logique (motif obligatoire)"}
                            className="text-slate-500 dark:text-slate-400 hover:text-rose-600 h-11 w-11 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-rose-600"
                          >
                            <Trash2 className="w-4 h-4" aria-hidden="true" />
                          </Button>
                        </div>
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          </Card>
        )}
      </div>

      <SoftDeleteAttestationDialog
        open={!!deleteTarget}
        onOpenChange={(open: boolean) => !open && setDeleteTarget(null)}
        attestation={deleteTarget}
        onDeleted={handleDeleted}
      />

      {/* Removed duplicated template rendering */}
    </div>
  );
}
