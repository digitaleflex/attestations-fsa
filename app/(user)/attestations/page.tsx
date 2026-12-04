"use client";

import { useState } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  FileText, Download, Search, Filter, X, QrCode, Eye,
  ChevronRight, ChevronDown, Clock, Lock, AlertCircle, Send,
  Loader2, Award, Briefcase, RefreshCw, Copy,
} from "lucide-react";
import { cn } from "@/lib/utils";
import {
  attestationStatusLabel,
  type StatusTone,
} from "@/lib/candidate/status-labels";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { QRCodeSVG } from "qrcode.react";
import { SkeletonCard, SkeletonStats } from "@/components/SkeletonLoader";
import {
  CandidateEmptyState,
  CandidateErrorState,
} from "@/components/CandidateStates";
import type { CandidateAttestation } from "@/lib/candidate/types";
import {
  attestationVerificationPath,
  isOfficialPdfDownloadable,
  startOfficialPdfDownload,
} from "@/lib/attestations/client-download";
import {
  documentLockMessage,
  type DocumentLockReason,
} from "@/lib/documents/unlock";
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
} from "@/components/ui/dialog";

/** Un point accompagne le libellé : le texte porte toujours l'information. */
const STATUS_DOT: Record<StatusTone, string> = {
  positive: "bg-emerald-600",
  negative: "bg-rose-600",
  warning: "bg-amber-600",
  info: "bg-blue-600",
  neutral: "bg-brand-accent",
};

export default function CandidateAttestationsPage() {
  const router = useRouter();
  const queryClient = useQueryClient();
  const [search, setSearch] = useState("");
  const [statusFilter, setStatusFilter] = useState("all");
  const [typeFilter, setTypeFilter] = useState("all");
  const [filtersOpen, setFiltersOpen] = useState(false);
  const [selectedAttestation, setSelectedAttestation] = useState<CandidateAttestation | null>(null);
  const [qrDialogOpen, setQrDialogOpen] = useState(false);
  const [downloading, setDownloading] = useState<string | null>(null);
  const [reportLostOpen, setReportLostOpen] = useState(false);
  const [reportingAtt, setReportingAtt] = useState<CandidateAttestation | null>(null);
  const [reportReason, setReportReason] = useState("");
  const [submittingReport, setSubmittingReport] = useState(false);

  const { data, isLoading, isError, isFetching, refetch } = useQuery({
    queryKey: ["user-attestations"],
    queryFn: async () => {
      const res = await fetch("/api/user/attestations");
      if (!res.ok) {
        if (res.status === 401) router.push("/auth");
        throw new Error("Non autorisé");
      }
      return res.json();
    },
    staleTime: 2 * 60 * 1000,
  });

  // #258 : le PDF est généré, scellé et stocké par le serveur. Le navigateur
  // ne fait que déclencher le téléchargement du document probant.
  const handleDownload = async (att: CandidateAttestation) => {
    if (!isOfficialPdfDownloadable(att.status)) {
      toast.error("Ce document n'est pas encore disponible au téléchargement.");
      return;
    }
    setDownloading(att.code);
    try {
      if (!startOfficialPdfDownload(att.code)) {
        toast.error("Téléchargement impossible : le code de cette attestation est invalide.");
        return;
      }
      toast.success("Téléchargement du document officiel lancé.");
      try {
        const claimRes = await fetch(`/api/user/attestations/${att.id}/claim`, { method: "POST" });
        if (!claimRes.ok) {
          throw new Error("claim-failed");
        }
        queryClient.invalidateQueries({ queryKey: ["user-attestations"] });
      } catch (claimError) {
        console.error("Claim Error:", claimError);
        toast.warning("Document téléchargé, mais le statut de récupération n'a pas pu être mis à jour. Réessayez plus tard.");
      }
    } catch (error) {
      console.error("Download Error:", error);
      toast.error("Erreur lors du téléchargement du document officiel.");
    } finally {
      setDownloading(null);
    }
  };

  // Un seul gestionnel pour l'action principale des documents récupérés et
  // pour l'icône PDF : mêmes contrôles, mêmes messages, aucun traitement maison.
  const handleDownloadClick = (att: CandidateAttestation) => {
    if (att.isLocked) {
      toast.warning("Le téléchargement sera disponible après la délibération.");
      return;
    }
    if (att.status === "CLAIMED") {
      toast.info("Vous avez déjà téléchargé cette attestation. Un nouveau téléchargement est possible.");
    }
    void handleDownload(att);
  };

  const copyCode = async (code: string) => {
    try {
      await navigator.clipboard.writeText(code);
      toast.success("Code FSA copié.");
    } catch {
      toast.error("Impossible de copier le code.");
    }
  };

  const clearFilters = () => {
    setSearch("");
    setStatusFilter("all");
    setTypeFilter("all");
  };

  const hasActiveFilters =
    search.trim() !== "" || statusFilter !== "all" || typeFilter !== "all";

  const filteredAttestations = (data?.attestations as CandidateAttestation[] | undefined)?.filter((att) => {
    const matchSearch = att.fullName.toLowerCase().includes(search.toLowerCase()) ||
      att.code.toLowerCase().includes(search.toLowerCase()) ||
      (att.formation?.name || "").toLowerCase().includes(search.toLowerCase());
    const matchStatus = statusFilter === "all" || att.status === statusFilter;
    const matchType = typeFilter === "all" || att.type === typeFilter;
    return matchSearch && matchStatus && matchType;
  });

  // Le serveur ne compte pas `REVOKED` dans `stats.rejected` : le compteur
  // « Rejetées » est calculé sur les documents affichés, sans sous-compter.
  const allAttestations = (data?.attestations as CandidateAttestation[] | undefined) ?? [];
  const rejectedCount = data?.attestations
    ? allAttestations.filter(
        (att) => att.status === "REJECTED" || att.status === "REVOKED",
      ).length
    : (data?.stats?.rejected ?? 0);

  const totalCount = data?.stats?.total ?? 0;
  const readyCount = data?.stats?.validated ?? 0;
  const pendingCount = data?.stats?.pending ?? 0;

  // Résumé factuel : aucun chiffre décoratif, seulement ce qui attend l'usager.
  const summaryParts: string[] = [];
  if (readyCount > 0) {
    summaryParts.push(
      `${readyCount} attestation${readyCount > 1 ? "s" : ""} prête${readyCount > 1 ? "s" : ""} à télécharger`,
    );
  }
  if (pendingCount > 0) {
    summaryParts.push(`${pendingCount} en validation`);
  }
  if (rejectedCount > 0) {
    summaryParts.push(`${rejectedCount} refusée${rejectedCount > 1 ? "s" : ""}`);
  }
  const summaryText = summaryParts.length > 0
    ? `${summaryParts.join(" · ")}.`
    : "Vos documents officiels apparaîtront ici.";

  if (isLoading) {
    return (
      <div className="min-h-dvh bg-app-bg px-4 py-6 text-app-ink sm:px-6 lg:px-8 lg:py-8">
        <div className="mx-auto w-full max-w-6xl space-y-4">
      <div
        className="space-y-4"
        // Zone en cours de mise à jour : annoncée poliment, jamais en
        // interruption, et marquée occupée le temps du chargement.
        role="status"
        aria-live="polite"
        aria-busy="true"
      >
        <span className="sr-only">Chargement de vos attestations…</span>
        <SkeletonStats />
        <div className="h-16 animate-pulse rounded-2xl border border-app-line bg-app-surface" aria-hidden="true" />
        <div className="space-y-3" aria-hidden="true">
          {[1, 2, 3].map((i) => <SkeletonCard key={i} />)}
        </div>
      </div>
        </div>
      </div>
    );
  }

  // Échec de chargement : message d'erreur + relance, jamais « zéro document ».
  if (isError) {
    return (
      <div className="min-h-dvh bg-app-bg px-4 py-6 text-app-ink sm:px-6 lg:px-8 lg:py-8">
        <div className="mx-auto w-full max-w-6xl space-y-6">
      <div className="space-y-6">
        <header>
          <h1 className="text-2xl font-semibold text-app-ink sm:text-3xl">
            Mes attestations
          </h1>
          <p className="mt-1 text-sm text-app-muted">
            Vos documents officiels.
          </p>
        </header>
        <CandidateErrorState
          title="Impossible de charger vos attestations"
          description="Vos documents n'ont pas pu être récupérés. Vérifiez votre connexion internet puis relancez le chargement."
        />
        {/* La relance est portée par la page : le libellé d'attente (« Nouvelle
            tentative… ») dépend de `isFetching`, et le bouton doit rester
            atteignable au clavier juste sous le message d'erreur. */}
        <div className="flex justify-center">
          <Button
            type="button"
            variant="outline"
            onClick={() => refetch()}
            disabled={isFetching}
            aria-busy={isFetching}
            className="min-h-11 gap-2 rounded-xl border-app-line font-semibold text-brand-dark"
          >
            <RefreshCw
              className={cn("h-4 w-4", isFetching && "animate-spin")}
              aria-hidden="true"
            />
            {isFetching ? "Nouvelle tentative…" : "Réessayer"}
          </Button>
        </div>
      </div>
        </div>
      </div>
    );
  }

  return (
    <div className="min-h-dvh bg-app-bg px-4 py-6 text-app-ink sm:px-6 lg:px-8 lg:py-8">
      <div className="mx-auto w-full max-w-6xl space-y-6">
      <header className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <h1 className="text-2xl font-semibold text-app-ink sm:text-3xl">
            Mes attestations
          </h1>
          <p className="mt-1 text-sm text-app-muted">{summaryText}</p>
        </div>
        <Link
          href="/results"
          className="inline-flex min-h-11 shrink-0 items-center gap-1.5 rounded-xl text-sm font-semibold text-brand-dark hover:underline"
        >
          Voir mes résultats
          <ChevronRight className="h-4 w-4" aria-hidden="true" />
        </Link>
      </header>

      {/* Résumé : une seule bande, valeurs narrées par le texte, pas par la couleur. */}
      <section
        aria-label="Résumé de vos attestations"
        className="rounded-xl border border-app-line bg-app-surface p-4"
      >
        <dl className="grid grid-cols-2 gap-4 sm:grid-cols-4">
          <div>
            <dt className="text-sm text-app-muted">Totales</dt>
            <dd className="mt-1 text-base font-semibold text-app-ink">{totalCount}</dd>
          </div>
          <div>
            <dt className="text-sm text-app-muted">Prêtes à télécharger</dt>
            <dd className="mt-1 text-base font-semibold text-app-ink">{readyCount}</dd>
          </div>
          <div>
            <dt className="text-sm text-app-muted">En validation</dt>
            <dd className="mt-1 text-base font-semibold text-app-ink">{pendingCount}</dd>
          </div>
          <div>
            <dt className="text-sm text-app-muted">Refusées</dt>
            <dd className="mt-1 text-base font-semibold text-app-ink">{rejectedCount}</dd>
          </div>
        </dl>
      </section>

      {/* Filtres repliables : la liste reste visible en premier sur mobile. */}
      <section aria-label="Filtrer mes attestations" className="space-y-3">
        <Button
          type="button"
          variant="outline"
          onClick={() => setFiltersOpen((open) => !open)}
          aria-expanded={filtersOpen}
          aria-controls="filtres-attestations"
          className="min-h-11 w-full justify-between gap-2 rounded-xl border-app-line bg-app-surface font-semibold text-app-ink sm:w-auto"
        >
          <span className="inline-flex items-center gap-2">
            <Filter className="h-4 w-4 text-brand" aria-hidden="true" />
            Filtrer mes documents
            {hasActiveFilters && (
              <span className="rounded-full bg-brand/10 px-2 py-0.5 text-sm font-semibold text-brand-dark">
                Actifs
              </span>
            )}
          </span>
          <ChevronDown
            className={cn("h-4 w-4 transition-transform", filtersOpen && "rotate-180")}
            aria-hidden="true"
          />
        </Button>

        <div
          id="filtres-attestations"
          hidden={!filtersOpen}
          className="space-y-3 rounded-xl border border-app-line bg-app-surface p-4"
        >
          <div className="relative">
            <Search
              className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-brand-accent"
              aria-hidden="true"
            />
            <Input
              type="search"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Nom, code FSA ou formation"
              aria-label="Rechercher une attestation"
              className="h-12 rounded-xl border-app-line pl-10 text-base md:text-base"
            />
          </div>
          <div className="grid gap-3 sm:grid-cols-2">
            <Select value={statusFilter} onValueChange={setStatusFilter}>
              <SelectTrigger
                aria-label="Filtrer par statut"
                className="h-11 rounded-xl border-app-line text-base md:text-base"
              >
                <SelectValue placeholder="Tous les statuts" />
              </SelectTrigger>
              <SelectContent className="rounded-xl">
                <SelectItem value="all">Tous les statuts</SelectItem>
                {(["VALIDATED", "CLAIMED", "PENDING", "REJECTED", "REVOKED"] as const).map((status) => (
                  <SelectItem key={status} value={status}>
                    {attestationStatusLabel(status).label}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
            <Select value={typeFilter} onValueChange={setTypeFilter}>
              <SelectTrigger
                aria-label="Filtrer par type"
                className="h-11 rounded-xl border-app-line text-base md:text-base"
              >
                <SelectValue placeholder="Tous les types" />
              </SelectTrigger>
              <SelectContent className="rounded-xl">
                <SelectItem value="all">Tous les types</SelectItem>
                <SelectItem value="FORMATION">Formation</SelectItem>
                <SelectItem value="STAGE">Stage</SelectItem>
                <SelectItem value="CERTIFICATION">Certification</SelectItem>
              </SelectContent>
            </Select>
          </div>
          <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
            <p className="text-sm text-app-muted">
              {filteredAttestations?.length ?? 0} document(s)
            </p>
            {hasActiveFilters && (
              <Button
                type="button"
                variant="ghost"
                onClick={clearFilters}
                className="min-h-11 gap-2 rounded-xl font-semibold text-brand-dark"
              >
                <X className="h-4 w-4" aria-hidden="true" />
                Effacer les filtres
              </Button>
            )}
          </div>
        </div>
      </section>

      {!filteredAttestations || filteredAttestations.length === 0 ? (
        hasActiveFilters ? (
          <CandidateEmptyState
            icon={
              <Search className="h-8 w-8 text-brand-accent" aria-hidden="true" />
            }
            title="Aucune attestation ne correspond à ces filtres"
            description="Aucune attestation ne correspond à vos filtres actuels. Ajustez la recherche, le statut ou le type sélectionné, ou réinitialisez les filtres pour revoir tous vos documents."
            primaryAction={{
              label: "Réinitialiser les filtres",
              onClick: clearFilters,
            }}
          />
        ) : (
          <div className="space-y-4">
            <CandidateEmptyState
              icon={
                <FileText className="h-8 w-8 text-brand-accent" aria-hidden="true" />
              }
              title="Vous n'avez pas encore d'attestation"
              description="Vos attestations apparaîtront ici dès qu'elles seront émises et validées par la Ferme Saint André."
            />
            <div className="flex justify-center">
              <Button asChild className="min-h-11 rounded-xl bg-brand px-6 text-white hover:bg-brand-dark">
                <Link href="/exams">
                  Voir mes épreuves
                  <ChevronRight className="h-4 w-4" aria-hidden="true" />
                </Link>
              </Button>
            </div>
          </div>
        )
      ) : (
        <div className="space-y-3">
          {filteredAttestations.map((att) => {
            const status = attestationStatusLabel(att.status, {
              locked: att.isLocked,
              lockReason: att.lockReason,
            });
            const TypeIcon = att.type === "FORMATION"
              ? FileText
              : att.type === "STAGE"
                ? Briefcase
                : Award;
            const typeLabel = att.type === "FORMATION"
              ? "Formation"
              : att.type === "STAGE"
                ? "Stage"
                : "Certification";
            const isDownloadable = att.status === "VALIDATED" || att.status === "CLAIMED";

            return (
              <article key={att.id} className="rounded-xl border border-app-line bg-app-surface p-4">
                <div className="flex items-start gap-3">
                  <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-brand/10 text-brand">
                    <TypeIcon className="h-5 w-5" aria-hidden="true" />
                  </div>
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-start gap-2">
                      <h2 className="min-w-0 flex-1 break-words text-base font-semibold text-app-ink">
                        {att.fullName}
                      </h2>
                      <span className="inline-flex shrink-0 items-center gap-1.5 rounded-xl border border-app-line px-2.5 py-1 text-sm font-semibold text-app-ink">
                        {att.isLocked ? (
                          <Lock className="h-3.5 w-3.5" aria-hidden="true" />
                        ) : (
                          <span
                            className={cn("h-1.5 w-1.5 rounded-full", STATUS_DOT[status.tone])}
                            aria-hidden="true"
                          />
                        )}
                        {status.label}
                      </span>
                    </div>
                    <p className="mt-1 break-words text-sm text-app-muted">
                      {att.formation?.name || "Formation non précisée"}
                    </p>
                    <p className="mt-0.5 text-sm text-app-muted">{typeLabel}</p>

                    <div className="mt-3 flex flex-wrap items-center gap-x-4 gap-y-2">
                      {att.isLocked ? (
                        <p className="text-sm text-app-muted">
                          Disponible après la délibération finale
                        </p>
                      ) : (
                        <div className="flex items-center gap-2">
                          <span className="break-all font-mono text-sm text-app-ink">
                            {att.code}
                          </span>
                          <button
                            type="button"
                            onClick={() => void copyCode(att.code)}
                            aria-label="Copier le code"
                            className="inline-flex h-11 w-11 shrink-0 items-center justify-center rounded-xl border border-app-line text-brand focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2"
                          >
                            <Copy className="h-4 w-4" aria-hidden="true" />
                          </button>
                        </div>
                      )}
                      {att.issuedAt && (
                        <p className="inline-flex items-center gap-1.5 text-sm text-app-muted">
                          <Clock className="h-4 w-4" aria-hidden="true" />
                          Obtenue le {new Date(att.issuedAt).toLocaleDateString("fr-FR", { timeZone: "Africa/Porto-Novo", day: "2-digit", month: "long", year: "numeric" })}
                        </p>
                      )}
                    </div>
                  </div>
                </div>

                <div className="mt-4 space-y-2">
                  {att.isLocked || !isDownloadable ? (
                    <div className="space-y-2">
                      <Button
                        type="button"
                        disabled
                        aria-describedby={`lock-msg-${att.id}`}
                        className="w-full min-h-11 rounded-xl bg-brand text-white disabled:opacity-70"
                      >
                        Ouvrir l'attestation
                      </Button>
                      <p id={`lock-msg-${att.id}`} className="text-sm font-medium leading-relaxed text-app-muted">
                        {documentLockMessage((att.lockReason ?? null) as DocumentLockReason) ||
                          "Cette attestation sera disponible après la délibération finale."}
                      </p>
                      {att.lockReason === "IDENTITY_NOT_VERIFIED" && (
                        <Button asChild variant="outline" className="min-h-11 w-full rounded-xl">
                          <Link href="/profile">Vérifier mon identité</Link>
                        </Button>
                      )}
                    </div>
                  ) : att.status === "CLAIMED" ? (
                    <Button
                      type="button"
                      onClick={() => handleDownloadClick(att)}
                      aria-busy={downloading === att.code}
                      className="w-full min-h-11 gap-2 rounded-xl bg-brand text-white hover:bg-brand-dark"
                    >
                      {downloading === att.code ? (
                        <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
                      ) : (
                        <Download className="h-4 w-4" aria-hidden="true" />
                      )}
                      Télécharger le PDF
                    </Button>
                  ) : (
                    <Button
                      asChild
                      className="w-full min-h-11 gap-2 rounded-xl bg-brand text-white hover:bg-brand-dark"
                      onMouseEnter={() => {
                        queryClient.prefetchQuery({
                          queryKey: ["user-attestation", att.id],
                          queryFn: async () => {
                            const res = await fetch(`/api/attestations/${att.id}`);
                            return res.json();
                          },
                          staleTime: 5 * 60 * 1000,
                        });
                      }}
                    >
                      <Link href={`/attestations/${att.id}`}>
                        <Eye className="h-4 w-4" aria-hidden="true" />
                        Aperçu de l'attestation
                      </Link>
                    </Button>
                  )}

                  <div className="flex items-center gap-2">
                    <Button
                      variant="outline"
                      size="icon"
                      className="h-11 w-11 rounded-xl border-app-line text-brand"
                      onClick={() => {
                        setSelectedAttestation(att);
                        setQrDialogOpen(true);
                      }}
                      // `title` seul ne donne pas de nom accessible fiable
                      // (ni au clavier, ni pour beaucoup de lecteurs d'écran) :
                      // ce bouton ne contient qu'une icône.
                      aria-label={
                        att.isLocked
                          ? `QR code indisponible tant que ${att.code} est verrouillé`
                          : `Afficher le QR code de vérification de l'attestation ${att.code}`
                      }
                      disabled={att.isLocked || !isDownloadable}
                    >
                      <QrCode className="h-4 w-4" aria-hidden="true" />
                    </Button>

                    <Button
                      variant="outline"
                      size="icon"
                      className="h-11 w-11 rounded-xl border-app-line text-brand"
                      onClick={() => {
                        if (!att.isLocked && isDownloadable) void handleDownloadClick(att);
                      }}
                      disabled={!isDownloadable || downloading === att.code || att.isLocked}
                      // Idem bouton QR : nom accessible explicite, et
                      // `aria-busy` pendant la génération du PDF pour
                      // qu'un lecteur d'écran annonce l'attente.
                      aria-label={
                        att.isLocked
                          ? `Téléchargement indisponible tant que ${att.code} est verrouillé`
                          : `Télécharger l'attestation ${att.code} au format PDF`
                      }
                      aria-busy={downloading === att.code}
                    >
                      {downloading === att.code ? (
                        <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
                      ) : (
                        <Download className="h-4 w-4" aria-hidden="true" />
                      )}
                    </Button>
                  </div>

                  {(att.status === "CLAIMED" || (att.status === "VALIDATED" && !att.isLocked)) && (
                    <Button
                      type="button"
                      variant="ghost"
                      onClick={() => {
                        setReportingAtt(att);
                        setReportLostOpen(true);
                      }}
                      className="min-h-11 gap-2 whitespace-normal rounded-xl px-2 text-left text-sm font-semibold text-brand-dark"
                    >
                      <AlertCircle className="h-4 w-4 shrink-0" aria-hidden="true" />
                      J'ai perdu mon attestation ou besoin d'un duplicata
                    </Button>
                  )}
                </div>
              </article>
            );
          })}
        </div>
      )}

      {/* QR Code Dialog */}
      <Dialog open={qrDialogOpen} onOpenChange={setQrDialogOpen}>
        <DialogContent className="max-w-sm rounded-2xl border-app-line">
          <DialogHeader>
            <DialogTitle className="text-lg font-semibold text-app-ink">
              Code de vérification
            </DialogTitle>
          </DialogHeader>
          {selectedAttestation && (
            <div className="space-y-4">
              <div className="flex justify-center rounded-2xl border border-app-line bg-app-surface p-4">
                <QRCodeSVG
                  value={`${typeof window !== 'undefined' ? window.location.origin : ''}${attestationVerificationPath(selectedAttestation.code)}`}
                  size={200}
                  level="H"
                  className="rounded-xl"
                />
              </div>
              <div>
                <p className="text-sm text-app-muted">Code de l'attestation</p>
                <div className="mt-1 flex items-center gap-2">
                  <p className="min-w-0 flex-1 break-all font-mono text-base text-app-ink sm:text-xl">
                    {selectedAttestation.code}
                  </p>
                  <button
                    type="button"
                    onClick={() => void copyCode(selectedAttestation.code)}
                    aria-label="Copier le code"
                    className="inline-flex h-11 w-11 shrink-0 items-center justify-center rounded-xl border border-app-line text-brand focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2"
                  >
                    <Copy className="h-4 w-4" aria-hidden="true" />
                  </button>
                </div>
              </div>
              <p className="text-sm text-app-muted">
                Vérifiez cette attestation avec son code FSA.
              </p>
            </div>
          )}
        </DialogContent>
      </Dialog>

      {/* Demande de duplicata */}
      <Dialog open={reportLostOpen} onOpenChange={setReportLostOpen}>
        <DialogContent className="rounded-2xl border-app-line">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-3 text-lg font-semibold text-app-ink">
              <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-brand/10 text-brand">
                <AlertCircle className="h-5 w-5" aria-hidden="true" />
              </span>
              Demander un duplicata
            </DialogTitle>
          </DialogHeader>
          <div className="space-y-4">
            <p className="text-sm text-app-muted">
              Vous avez besoin d'un duplicata ou vous rencontrez un problème avec l'attestation
              <span className="font-semibold text-app-ink"> {reportingAtt?.fullName}</span> ?
            </p>
            <div className="space-y-2">
              <label htmlFor="motif-duplicata" className="block text-sm font-semibold text-app-ink">
                Expliquez votre situation
              </label>
              <textarea
                id="motif-duplicata"
                className="min-h-[120px] w-full rounded-xl border border-app-line bg-app-surface p-4 text-base text-app-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2"
                placeholder="Précisez ce dont vous avez besoin."
                value={reportReason}
                onChange={(e) => setReportReason(e.target.value)}
              />
            </div>
            <p className="rounded-xl border border-app-line bg-brand/5 p-4 text-sm text-app-ink">
              L'administration recevra votre demande.
            </p>
          </div>
          <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
            <Button
              type="button"
              variant="outline"
              onClick={() => setReportLostOpen(false)}
              className="min-h-11 rounded-xl border-app-line font-semibold text-brand-dark"
            >
              Annuler
            </Button>
            <Button
              type="button"
              onClick={async () => {
                if (!reportReason.trim()) {
                  toast.error("Veuillez expliquer votre problème.");
                  return;
                }
                setSubmittingReport(true);
                try {
                  const res = await fetch("/api/signalement", {
                    method: "POST",
                    body: JSON.stringify({
                      code: reportingAtt?.code,
                      motif: "PERTE_OU_DUPLICATA",
                      message: reportReason
                    })
                  });
                  if (!res.ok) throw new Error();
                  toast.success("Demande envoyée avec succès !");
                  setReportLostOpen(false);
                  setReportReason("");
                } catch (e) {
                  toast.error("Erreur lors de l'envoi du signalement.");
                } finally {
                  setSubmittingReport(false);
                }
              }}
              disabled={submittingReport}
              className="min-h-11 gap-2 rounded-xl bg-brand px-6 text-white hover:bg-brand-dark"
            >
              {submittingReport ? (
                <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
              ) : (
                <Send className="h-4 w-4" aria-hidden="true" />
              )}
              Envoyer
            </Button>
          </div>
        </DialogContent>
      </Dialog>
      </div>
    </div>
  );
}
