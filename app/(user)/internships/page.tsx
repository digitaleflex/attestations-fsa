"use client";

import { Card } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Briefcase, Clock, CheckCircle, XCircle, Filter } from "lucide-react";
import {
  CandidateEmptyState,
  CandidateErrorState,
  CandidateLoading,
} from "@/components/CandidateStates";
import { useInfiniteQuery } from "@tanstack/react-query";
import { useRouter } from "next/navigation";
import Link from "next/link";
import { useState } from "react";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
  DialogFooter,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { toast } from "sonner";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { PlusCircle } from "lucide-react";

export default function UserInternshipsPage() {
  const router = useRouter();
  const [statusFilter, setStatusFilter] = useState("all");
  const queryClient = useQueryClient();
  const [isDialogOpen, setIsDialogOpen] = useState(false);
  const [filtersOpen, setFiltersOpen] = useState(false);
  const [formData, setFormData] = useState({
    university: "",
    level: "",
    position: "",
    message: "",
    cvUrl: ""
  });

  const {
    data,
    isLoading,
    isError,
    isFetching,
    refetch,
    fetchNextPage,
    hasNextPage,
    isFetchingNextPage,
  } = useInfiniteQuery({
    // Le filtre fait partie de la clé : changer de statut recharge la
    // première page côté serveur (#489), au lieu de filtrer une page locale.
    queryKey: ["user-internships", statusFilter],
    queryFn: async ({ pageParam }) => {
      const params = new URLSearchParams();
      if (statusFilter !== "all") params.set("status", statusFilter);
      if (pageParam) params.set("cursor", pageParam as string);
      const res = await fetch(`/api/user/internships?${params.toString()}`);
      if (!res.ok) {
        if (res.status === 401) router.push("/auth");
        throw new Error("Non autorisé");
      }
      return res.json();
    },
    initialPageParam: undefined as unknown as string,
    getNextPageParam: (lastPage) => lastPage.nextCursor ?? undefined,
    staleTime: 2 * 60 * 1000,
  });

  const applications: any[] = (data?.pages ?? []).flatMap((page) => page.applications ?? []);
  const stats = data?.pages[0]?.stats;

  const submitMutation = useMutation({
    mutationFn: async (newApp: any) => {
      const res = await fetch("/api/user/internships", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(newApp),
      });
      if (!res.ok) {
        const err = await res.json();
        throw new Error(err.message || "Erreur");
      }
      return res.json();
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["user-internships"] });
      toast.success("Candidature soumise !");
      setIsDialogOpen(false);
      setFormData({ university: "", level: "", position: "", message: "", cvUrl: "" });
    },
    onError: (err: any) => {
      toast.error(err.message);
    }
  });

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    submitMutation.mutate(formData);
  };

  const getStatusBadgeColor = (status: string) => {
    switch (status) {
      case "ACCEPTED": return "bg-app-success/10 text-app-success border-app-line";
      case "REJECTED": return "bg-app-error/10 text-app-error border-app-line";
      case "REVIEWING": return "bg-brand/5 text-brand border-brand/20";
      default: return "bg-app-warning/10 text-app-warning border-app-line";
    }
  };

  const getStatusLabel = (status: string) => {
    switch (status) {
      case "ACCEPTED": return "Accepté";
      case "REJECTED": return "Refusé";
      case "REVIEWING": return "En revue";
      default: return "En attente";
    }
  };

  // Titre de page réutilisé dans les états de chargement et d'erreur : la
  // candidate garde toujours son repère, même quand la liste ne s'affiche pas.
  const pageTitle = (
    <header>
      <h1 className="text-2xl lg:text-3xl font-bold text-app-ink tracking-tight">
        Stages & Projets
      </h1>
      <p className="text-app-muted text-sm font-medium mt-1">
        Suivez vos candidatures de stage et l&apos;avancement de leur traitement.
      </p>
    </header>
  );

  if (isLoading) {
    return (
      <div className="space-y-8">
        {pageTitle}
        <CandidateLoading
          label="Chargement de vos candidatures de stage…"
          className="py-16 justify-center"
        />
      </div>
    );
  }

  // Erreur réseau / serveur : ce n'est PAS « aucune candidature ». On l'annonce
  // explicitement et on propose de relancer la requête.
  if (isError) {
    return (
      <div className="space-y-8">
        {pageTitle}
        <CandidateErrorState
          onRetry={() => {
            void refetch();
          }}
          isRetrying={isFetching}
          title="Impossible de charger vos candidatures"
          description="Vérifiez votre connexion internet puis relancez le chargement. Si le problème persiste, contactez le bureau de la Ferme Saint André."
        />
      </div>
    );
  }

  return (
    <div className="space-y-8">
        {pageTitle}
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 sm:gap-4 lg:grid-cols-5">
          <Card className="p-4 bg-app-surface shadow-none border border-app-line">
            <p className="text-sm text-app-muted">Total</p>
            <p className="text-2xl font-bold text-app-ink">{stats?.total || 0}</p>
          </Card>
          <Card className="p-4 bg-app-surface shadow-none border border-app-line">
            <p className="text-sm text-app-muted">En attente</p>
            <p className="text-2xl font-bold text-app-warning">{stats?.pending || 0}</p>
          </Card>
          <Card className="p-4 bg-app-surface shadow-none border border-app-line">
            <p className="text-sm text-app-muted">En revue</p>
            <p className="text-2xl font-bold text-brand">{stats?.inReview || 0}</p>
          </Card>
          <Card className="p-4 bg-app-surface shadow-none border border-app-line">
            <p className="text-sm text-app-muted">Acceptés</p>
            <p className="text-2xl font-bold text-app-success">{stats?.accepted || 0}</p>
          </Card>
          <Card className="p-4 bg-app-surface shadow-none border border-app-line">
            <p className="text-sm text-app-muted">Refusés</p>
            <p className="text-2xl font-bold text-app-error">{stats?.rejected || 0}</p>
          </Card>
        </div>

        <Card className="p-4 bg-app-surface shadow-none border border-app-line">
          <div className="flex flex-col gap-3">
            <div className="flex min-w-0 items-center justify-between gap-3">
              <div className="flex min-w-0 items-center gap-2">
                <Filter className="h-4 w-4 shrink-0 text-app-muted" aria-hidden="true" />
                <span className="truncate text-sm font-semibold text-app-ink">Filtrer par statut</span>
              </div>
              <Button
                type="button"
                variant="outline"
                onClick={() => setFiltersOpen((v) => !v)}
                aria-expanded={filtersOpen}
                aria-controls="filtres-stage"
                className="min-h-11 shrink-0"
              >
                {filtersOpen ? "Masquer" : "Filtrer"}
              </Button>
            </div>
            <div id="filtres-stage" hidden={!filtersOpen} className="border-t border-app-line pt-3">
              <Select value={statusFilter} onValueChange={setStatusFilter}>
                <SelectTrigger className="h-11 w-full sm:max-w-xs" aria-label="Filtrer les candidatures par statut">
                  <SelectValue placeholder="Tous" />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="all">Tous</SelectItem>
                  <SelectItem value="PENDING">En attente</SelectItem>
                  <SelectItem value="REVIEWING">En revue</SelectItem>
                  <SelectItem value="ACCEPTED">Accepté</SelectItem>
                  <SelectItem value="REJECTED">Refusé</SelectItem>
                </SelectContent>
              </Select>
            </div>
            <Dialog open={isDialogOpen} onOpenChange={setIsDialogOpen}>
              <DialogTrigger asChild>
                <Button className="min-h-11 w-full gap-2 bg-brand shadow-none transition-colors hover:bg-brand-dark sm:w-auto sm:self-start">
                  <PlusCircle className="h-4 w-4 shrink-0" aria-hidden="true" />
                  Déposer une candidature
                </Button>
              </DialogTrigger>
              <DialogContent className="sm:max-w-[550px]">
                <DialogHeader>
                  <DialogTitle className="text-xl font-bold text-app-ink sm:text-2xl">Déposer une candidature</DialogTitle>
                </DialogHeader>
                <form onSubmit={handleSubmit} className="space-y-5 py-4">
                  <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                    <div className="space-y-2">
                      <Label htmlFor="univ">Université / École</Label>
                      <Input
                        id="univ"
                        placeholder="Ex: UAC, ENEAM..."
                        value={formData.university}
                        onChange={(e) => setFormData({...formData, university: e.target.value})}
                      />
                    </div>
                    <div className="space-y-2">
                      <Label htmlFor="level">Niveau d'études</Label>
                      <Input
                        id="level"
                        placeholder="Ex: Licence 3, Master 1..."
                        value={formData.level}
                        onChange={(e) => setFormData({...formData, level: e.target.value})}
                      />
                    </div>
                  </div>
                  <div className="space-y-2">
                    <Label htmlFor="pos">Poste souhaité <span className="text-app-error" aria-hidden="true">*</span><span className="sr-only"> (obligatoire)</span></Label>
                    <Input
                      id="pos"
                      placeholder="Ex: Stagiaire Comptable, Assistant de Direction..."
                      required
                      value={formData.position}
                      onChange={(e) => setFormData({...formData, position: e.target.value})}
                    />
                  </div>
                  <div className="space-y-2">
                    <Label htmlFor="cv">Lien vers CV (URL optionnelle)</Label>
                    <Input
                      id="cv"
                      type="url"
                      placeholder="https://mon-cv.pdf"
                      value={formData.cvUrl}
                      onChange={(e) => setFormData({...formData, cvUrl: e.target.value})}
                    />
                  </div>
                  <div className="space-y-2">
                    <Label htmlFor="msg">Motivation / Message</Label>
                    <Textarea
                      id="msg"
                      placeholder="Dites-nous pourquoi vous souhaitez rejoindre la Ferme FSA..."
                      rows={4}
                      value={formData.message}
                      onChange={(e) => setFormData({...formData, message: e.target.value})}
                    />
                  </div>
                  <DialogFooter>
                    <Button
                      type="submit"
                      className="min-h-11 w-full bg-brand hover:bg-brand-dark"
                      disabled={submitMutation.isPending}
                    >
                      {submitMutation.isPending ? "Envoi..." : "Soumettre ma candidature"}
                    </Button>
                  </DialogFooter>
                </form>
              </DialogContent>
            </Dialog>
          </div>
        </Card>

        {applications.length === 0 ? (
          statusFilter === "all" ? (
            <CandidateEmptyState
              icon={
                <Briefcase className="h-8 w-8 text-app-muted" aria-hidden="true" />
              }
              title="Aucune candidature envoyée"
              description="Vos candidatures de stage apparaîtront ici avec leur statut : en attente, en revue, acceptée ou refusée."
              primaryAction={{
                label: "Déposer une candidature",
                onClick: () => setIsDialogOpen(true),
              }}
            />
          ) : (
            <CandidateEmptyState
              icon={
                <Filter className="h-8 w-8 text-app-muted" aria-hidden="true" />
              }
              title="Aucune candidature avec ce statut"
              description={`Le filtre « ${getStatusLabel(statusFilter)} » ne correspond à aucune de vos candidatures.`}
              primaryAction={{
                label: "Réinitialiser le filtre",
                onClick: () => setStatusFilter("all"),
              }}
            />
          )
        ) : (
          <ul className="grid grid-cols-1 gap-3 sm:gap-4">
            {applications.map((app: any) => (
              <li key={app.id}>
              <Card className="p-4 bg-app-surface shadow-none border border-app-line rounded-xl sm:p-5">
                <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                  <div className="flex min-w-0 items-start gap-3">
                    <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-lg border border-app-line bg-app-bg">
                      <Briefcase className="h-5 w-5 text-brand" aria-hidden="true" />
                    </div>
                    <div className="min-w-0">
                      <h3 className="break-words font-bold text-app-ink">{app.position}</h3>
                      <p className="mt-0.5 text-sm text-app-muted">
                        Soumise le {new Date(app.createdAt).toLocaleDateString("fr-FR", { timeZone: "Africa/Porto-Novo", day: "2-digit", month: "long", year: "numeric" })}
                      </p>
                    </div>
                  </div>
                  <Badge className={`w-fit shrink-0 ${getStatusBadgeColor(app.status)}`}>
                    {getStatusLabel(app.status)}
                  </Badge>
                </div>
              </Card>
              </li>
            ))}
          </ul>
          {hasNextPage && (
            <div className="flex justify-center">
              <Button
                type="button"
                variant="outline"
                onClick={() => void fetchNextPage()}
                disabled={isFetchingNextPage}
                className="min-h-11 w-full sm:w-auto"
              >
                {isFetchingNextPage
                  ? "Chargement…"
                  : `Afficher plus (${applications.length} sur ${stats?.total ?? applications.length})`}
              </Button>
            </div>
          )}
        )}
    </div>
  );
}
