"use client";

import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { useParams, useRouter } from "next/navigation";
import { Button } from "@/components/ui/button";
import { ArrowLeft, Download, QrCode, Share2, ShieldCheck, RefreshCw } from "lucide-react";
import Link from "next/link";
import OfficialDocument from "@/components/OfficialDocument";
import { toast } from "sonner";
import {
  attestationVerificationPath,
  isOfficialPdfDownloadable,
  startOfficialPdfDownload,
} from "@/lib/attestations/client-download";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Textarea } from "@/components/ui/textarea";
import { AlertTriangle, FileQuestion } from "lucide-react";
import {
  CandidateEmptyState,
  CandidateErrorState,
  CandidateLoading,
} from "@/components/CandidateStates";

/**
 * Données transmises à l'aperçu. `score` est le score de l'examen (libellé
 * « Évaluation Théorique (Examen) » par `OfficialDocument`) ; `stageScore`
 * reste le score pratique, affiché séparément par le composant. Aucune valeur
 * n'est fabriquée : un champ absent reste `null` et le composant gère lui-même
 * son affichage.
 */
type PreviewDocumentData = React.ComponentProps<typeof OfficialDocument>["data"] & {
  stageScore?: number | null;
};

/** 404 : le document n'existe pas — état vide, aucun retry inutile. */
class AttestationNotFoundError extends Error {
  constructor() {
    super("Attestation introuvable");
    this.name = "AttestationNotFoundError";
  }
}

/** Retour vers la liste des attestations, réutilisé par tous les états. */
function BackLink() {
  return (
    <Link href="/attestations" className="inline-flex">
      <Button
        variant="outline"
        className="min-h-11 gap-2 rounded-xl"
        // `aria-label` explicite : le libellé visible ne doit pas être la seule
        // source du nom accessible (traductions, modes réduits, lecteurs).
        aria-label="Retour à mes attestations"
      >
        <ArrowLeft aria-hidden="true" />
        Retour à mes attestations
      </Button>
    </Link>
  );
}

/**
 * Page d'aperçu d'attestation pour le candidat
 */

export default function AttestationPreviewPage() {
  const params = useParams();
  const id = params?.id as string;
  const router = useRouter();
  const [isDownloading, setIsDownloading] = useState(false);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [open, setOpen] = useState(false);

  // Correction Form State
  const [field, setField] = useState("fullName");
  const [newValue, setNewValue] = useState("");
  const [reason, setReason] = useState("");

  const { data: att, isLoading, isError, error: attError, isFetching, refetch } = useQuery({
    queryKey: ["user-attestation", id],
    queryFn: async () => {
      const res = await fetch(`/api/attestations/${id}`);
      if (res.status === 404) {
        throw new AttestationNotFoundError();
      }
      // 403 (délibération en cours) et 401 restent des erreurs de chargement :
      // elles ne doivent jamais être présentées comme un document introuvable.
      if (!res.ok) throw new Error("Attestation non trouvée");
      return res.json();
    },
    retry: 1,
  });

  // #258 : aucun PDF n'est fabriqué ici. Le document affiché est un simple
  // aperçu ; le fichier téléchargé est la version serveur, scellée et stockée.
  const handleDownload = () => {
    if (!att || !isOfficialPdfDownloadable(att.status)) {
      toast.error("Ce document n'est pas encore disponible au téléchargement.");
      return;
    }
    setIsDownloading(true);
    try {
      if (!startOfficialPdfDownload(att.code)) {
        toast.error("Téléchargement impossible : le code de cette attestation est invalide.");
        return;
      }
      toast.success("Téléchargement du document officiel lancé.");
    } finally {
      setIsDownloading(false);
    }
  };

  const handleCorrectionSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newValue) {
      toast.error("Veuillez saisir la nouvelle valeur");
      return;
    }

    setIsSubmitting(true);
    try {
      const res = await fetch(`/api/user/attestations/${id}/correction`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ field, newValue, reason }),
      });

      if (!res.ok) throw new Error("Erreur");

      toast.success("Demande envoyée ! Un administrateur va l'étudier.");
      setOpen(false);
      setNewValue("");
      setReason("");
    } catch (error) {
      toast.error("Erreur lors de l'envoi de la demande");
    } finally {
      setIsSubmitting(false);
    }
  };

  if (isLoading) {
    return (
      // Zone de chargement annoncée : `role="status"` + `aria-live="polite"`
      // (lu sans interrompre la navigation) et `aria-busy="true"` tant que le
      // document n'est pas là. `CandidateLoading` porte le rendu visuel et son
      // propre libellé ; ce wrapper est la région annoncée au niveau de la page.
      <div
        role="status"
        aria-live="polite"
        aria-busy="true"
        className="mx-auto max-w-3xl px-4"
      >
        <CandidateLoading
          label="Chargement du document officiel…"
          className="py-24 justify-center"
        />
      </div>
    );
  }

  // Erreur de chargement : l'utilisateur doit pouvoir relancer, et savoir
  // qu'il ne s'agit pas d'un document « vide ».
  if (isError || !att) {
    // 404 : ce n'est pas une panne, proposer un retry serait trompeur.
    if (attError instanceof AttestationNotFoundError) {
      return (
        <div className="mx-auto max-w-3xl space-y-6 px-4">
          <BackLink />
          <CandidateEmptyState
            icon={
              <FileQuestion
                className="h-8 w-8 text-brand-muted"
                aria-hidden="true"
              />
            }
            title="Document introuvable"
            description="Cette attestation n'existe pas ou n'est plus accessible."
            primaryAction={{
              label: "Voir mes attestations",
              onClick: () => router.push("/attestations"),
            }}
          />
        </div>
      );
    }

    return (
      <div className="mx-auto max-w-3xl space-y-6 px-4">
        <BackLink />
        <CandidateErrorState
          title="Impossible d'ouvrir ce document"
          description="Le document n'a pas pu être récupéré : connexion instable, session expirée ou délibération en cours. Réessayez, ou revenez à la liste de vos attestations."
        />
        {/* Relance portée par la page : le libellé d'attente dépend de
            `isFetching` et le bouton reste atteignable au clavier sous le
            message d'erreur. */}
        <div className="flex justify-center">
          <Button
            type="button"
            variant="outline"
            onClick={() => refetch()}
            disabled={isFetching}
            aria-busy={isFetching}
            className="min-h-11 gap-2 rounded-xl"
          >
            <RefreshCw
              className={`h-4 w-4 ${isFetching ? "animate-spin" : ""}`}
              aria-hidden="true"
            />
            {isFetching ? "Nouvelle tentative…" : "Réessayer"}
          </Button>
        </div>
      </div>
    );
  }

  // `score` porte la note de l'examen, `stageScore` la note pratique : on ne
  // substitue pas l'une à l'autre selon le type, et on n'invente aucune valeur.
  const documentData: PreviewDocumentData = {
    code: att.code,
    fullName: att.fullName,
    formationName: att.formation?.name || "Formation Saint André",
    type: att.type,
    startDate: att.startDate,
    endDate: att.endDate,
    score: att.certificationScore ?? null,
    stageScore: att.stageScore ?? null,
    status: att.status,
    issuedAt: att.issuedAt,
  };

  return (
    <div className="mx-auto max-w-6xl space-y-6 px-4 pb-12">
      {/* En-tête : retour accessible, titre, code et action principale. */}
      <header className="flex flex-col gap-4 rounded-2xl border border-brand-line bg-white p-4 sm:flex-row sm:items-center sm:justify-between">
        <div className="flex min-w-0 items-center gap-3">
          <Link href="/attestations" className="inline-flex">
            <Button
              variant="ghost"
              size="icon"
              className="rounded-xl text-brand-muted"
              aria-label="Retour à mes attestations"
            >
              <ArrowLeft aria-hidden="true" />
            </Button>
          </Link>
          <div className="min-w-0">
            <h1 className="text-xl font-bold text-brand-ink">Mon attestation</h1>
            <p className="break-all text-sm font-mono text-brand-muted">{att.code}</p>
          </div>
        </div>

        <Button
          onClick={handleDownload}
          disabled={isDownloading || !isOfficialPdfDownloadable(att.status)}
          aria-busy={isDownloading}
          className="w-full min-h-11 rounded-xl bg-brand text-white shadow-sm sm:w-auto"
        >
          <Download aria-hidden="true" />
          Télécharger (PDF)
        </Button>
      </header>

      {/* Aperçu du document officiel : l'encadrement reste neutre, sans ombre
          portée ni ornement — le contenu du document est inchangé. */}
      <section aria-label="Aperçu du document officiel" className="flex justify-center p-1 sm:p-4">
        <div className="w-full rounded-2xl border border-brand-line bg-white">
          <div className="p-3 sm:p-6">
            <OfficialDocument
              id={`attestation-preview-${att.id}`}
              hideStepper
              data={documentData}
            />
          </div>
        </div>
      </section>

      {/* Informations et vérification : une colonne sur mobile, deux à partir
          de `sm`. */}
      <section aria-label="Informations sur l'attestation" className="grid grid-cols-1 gap-4 sm:grid-cols-2">
        <div className="min-w-0 rounded-2xl border border-brand-line bg-white p-4">
          <div className="flex items-start gap-3">
            <div
              aria-hidden="true"
              className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-brand/10 text-brand"
            >
              <ShieldCheck className="h-5 w-5" />
            </div>
            <div className="min-w-0 space-y-1">
              <h2 className="text-base font-semibold text-brand-ink">Document officiel</h2>
              <p className="text-sm text-brand-muted">
                Cet exemplaire est émis par la Ferme Saint André. Son code permet de le vérifier.
              </p>
            </div>
          </div>
        </div>

        <div className="min-w-0 rounded-2xl border border-brand-line bg-white p-4">
          <div className="flex items-start gap-3">
            <div
              aria-hidden="true"
              className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-brand/10 text-brand"
            >
              <QrCode className="h-5 w-5" />
            </div>
            <div className="min-w-0 space-y-1">
              <h2 className="text-base font-semibold text-brand-ink">Vérification</h2>
              <p className="text-sm text-brand-muted">
                Un recruteur peut vérifier ce document avec son code, sans compte.
              </p>
            </div>
          </div>

          <div className="mt-4 flex flex-col gap-2 border-t border-brand-line pt-4 sm:flex-row">
            <Dialog open={open} onOpenChange={setOpen}>
              <DialogTrigger asChild>
                <Button
                  variant="outline"
                  className="min-h-11 flex-1 gap-2 rounded-xl"
                  aria-label={`Signaler une erreur sur l'attestation ${att.code}`}
                >
                  <AlertTriangle aria-hidden="true" />
                  <span>Signaler une erreur</span>
                </Button>
              </DialogTrigger>
              <DialogContent className="sm:max-w-md">
                <form onSubmit={handleCorrectionSubmit}>
                  <DialogHeader>
                    <DialogTitle>Signaler une erreur</DialogTitle>
                    <DialogDescription>
                      Votre attestation contient une erreur ? Indiquez-nous les corrections à apporter.
                    </DialogDescription>
                  </DialogHeader>
                  <div className="grid gap-4 py-4">
                    <div className="grid gap-2">
                      <Label htmlFor="field">Champ à corriger</Label>
                      <Select value={field} onValueChange={setField}>
                        <SelectTrigger id="field" className="rounded-xl text-base">
                          <SelectValue />
                        </SelectTrigger>
                        <SelectContent>
                          <SelectItem value="fullName">Nom complet</SelectItem>
                          <SelectItem value="birthDate">Date de naissance</SelectItem>
                          <SelectItem value="birthPlace">Lieu de naissance</SelectItem>
                        </SelectContent>
                      </Select>
                    </div>
                    <div className="grid gap-2">
                      <Label htmlFor="newValue">Valeur correcte</Label>
                      <Input
                        id="newValue"
                        className="rounded-xl text-base"
                        placeholder={field === "fullName" ? "Ex : Jean Dupont" : field === "birthDate" ? "Ex : 1990-01-01" : "Ex : Cotonou"}
                        type={field === "birthDate" ? "date" : "text"}
                        value={newValue}
                        onChange={(e) => setNewValue(e.target.value)}
                        required
                      />
                    </div>
                    <div className="grid gap-2">
                      <Label htmlFor="reason">Motif (facultatif)</Label>
                      <Textarea
                        id="reason"
                        className="min-h-11 rounded-xl text-base"
                        placeholder="Pourquoi souhaitez-vous cette correction ?"
                        value={reason}
                        onChange={(e) => setReason(e.target.value)}
                      />
                    </div>
                  </div>
                  <DialogFooter>
                    <Button
                      type="submit"
                      disabled={isSubmitting}
                      className="min-h-11 rounded-xl bg-brand text-white"
                    >
                      {isSubmitting ? "Envoi..." : "Envoyer la demande"}
                    </Button>
                  </DialogFooter>
                </form>
              </DialogContent>
            </Dialog>

            <Button
              variant="outline"
              className="min-h-11 min-w-0 flex-1 gap-2 whitespace-normal rounded-xl"
              aria-label={`Copier le lien de vérification de l'attestation ${att.code}`}
              onClick={() => {
                navigator.clipboard.writeText(`${window.location.origin}${attestationVerificationPath(att.code)}`);
                toast.success("Lien de vérification copié !");
              }}
            >
              <Share2 className="shrink-0" aria-hidden="true" />
              <span className="break-words">Copier le lien</span>
            </Button>
          </div>
        </div>
      </section>
    </div>
  );
}
