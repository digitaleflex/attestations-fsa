"use client";

import { useEffect, useRef, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  CheckCircle2,
  Clock,
  ExternalLink,
  FileCheck2,
  Loader2,
  ShieldAlert,
  ShieldCheck,
  Upload,
  XCircle,
} from "lucide-react";
import { toast } from "sonner";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Skeleton } from "@/components/ui/skeleton";
import { apiFetch } from "@/lib/api-client";
import { identitySubmitErrorMessage } from "@/lib/submit-feedback";
import { identityStatusLabel, type StatusTone } from "@/lib/candidate/status-labels";
import {
  IDENTITY_DOC_LABELS,
  IDENTITY_DOC_TYPES,
  type IdentityDocType,
  type IdentityStatus,
} from "@/lib/identity";
import { cn } from "@/lib/utils";

type IdentityResponse = {
  addressStreet: string | null;
  addressCity: string | null;
  addressCountry: string | null;
  identityDocType: IdentityDocType | null;
  identityStatus: IdentityStatus;
  identitySubmittedAt: string | null;
  identityVerifiedAt: string | null;
  identityRejectReason: string | null;
  canPassOfficial: boolean;
  previewUrl: string | null;
};

type UploadResponse = {
  key: string;
  error?: string;
};

const MAX_FILE_BYTES = 5 * 1024 * 1024;
const ALLOWED_FILE_TYPES = [
  "application/pdf",
  "image/jpeg",
  "image/png",
  "image/webp",
];

// Le libellé et le ton viennent de la table unique : aucun statut ne doit
// porter un libellé différent d'une surface à l'autre. Tons mappés sur les
// jetons Minimal Academic (même motif que le dashboard candidat).
const TONE_STYLES: Record<StatusTone, string> = {
  positive: "border-app-line bg-app-success/10 text-app-success",
  neutral: "border-app-line bg-app-bg text-app-muted",
  info: "border-brand/20 bg-brand/5 text-brand-dark",
  warning: "border-app-line bg-app-warning/10 text-app-warning",
  negative: "border-app-line bg-app-error/10 text-app-error",
};

function formatDate(value: string | null | undefined): string {
  if (!value) return "—";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "—";
  return new Intl.DateTimeFormat("fr-FR", {
    day: "2-digit",
    month: "2-digit",
    year: "numeric",
  }).format(date);
}

function readErrorMessage(payload: unknown, fallback: string): string {
  if (payload && typeof payload === "object") {
    const data = payload as { message?: unknown; error?: unknown };
    if (typeof data.message === "string" && data.message.trim()) return data.message;
    if (typeof data.error === "string" && data.error.trim()) return data.error;
  }
  return fallback;
}

export function IdentityVerificationCard() {
  const queryClient = useQueryClient();
  const fileInputRef = useRef<HTMLInputElement>(null);
  const [showForm, setShowForm] = useState(false);
  const [file, setFile] = useState<File | null>(null);
  const [fileInputKey, setFileInputKey] = useState(0);

  const [street, setStreet] = useState("");
  const [city, setCity] = useState("");
  const [country, setCountry] = useState("Bénin");
  const [docType, setDocType] = useState<IdentityDocType>("CNI");
  // Compteur de tentatives + message persistant : chaque essai reçoit un
  // retour explicite (cause + marche à suivre), pas un code brut.
  const [attempt, setAttempt] = useState(0);
  const [formError, setFormError] = useState<string | null>(null);
  const attemptRef = useRef(0);

  const query = useQuery<IdentityResponse>({
    queryKey: ["user-identity"],
    queryFn: () => apiFetch<IdentityResponse>("/api/user/identity", {}, false),
    staleTime: 30_000,
    retry: 1,
  });

  const identityStreet = query.data?.addressStreet;
  const identityCity = query.data?.addressCity;
  const identityCountry = query.data?.addressCountry;
  const identityDocType = query.data?.identityDocType;
  const identityStatus = query.data?.identityStatus;

  useEffect(() => {
    if (!identityStatus) return;
    setStreet(identityStreet ?? "");
    setCity(identityCity ?? "");
    setCountry(identityCountry ?? "Bénin");
    setDocType(identityDocType ?? "CNI");
    if (identityStatus === "REJECTED") setShowForm(true);
  }, [identityStreet, identityCity, identityCountry, identityDocType, identityStatus]);

  const submit = useMutation({
    mutationFn: async () => {
      if (!file) throw new Error("Choisissez une photo ou un PDF de votre pièce.");
      if (file.size > MAX_FILE_BYTES) {
        throw new Error("Fichier trop volumineux : 5 Mo maximum.");
      }
      if (file.type && !ALLOWED_FILE_TYPES.includes(file.type)) {
        throw new Error("Format accepté : PDF, JPG, PNG ou WebP.");
      }

      const formData = new FormData();
      formData.append("file", file);
      formData.append("purpose", "identity");
      const uploadResponse = await fetch("/api/upload", {
        method: "POST",
        body: formData,
      });
      const uploadPayload = (await uploadResponse.json().catch(() => ({}))) as UploadResponse;
      if (!uploadResponse.ok || !uploadPayload.key) {
        throw new Error(
          readErrorMessage(uploadPayload, "Envoi de la pièce impossible. Réessayez."),
        );
      }

      return apiFetch("/api/user/identity", {
        method: "PATCH",
        body: JSON.stringify({
          addressStreet: street.trim(),
          addressCity: city.trim(),
          addressCountry: country.trim(),
          identityDocType: docType,
          identityDocKey: uploadPayload.key,
        }),
      }, false);
    },
    onSuccess: () => {
      toast.success("Pièce transmise. Vérification en cours sous 48 h.");
      setAttempt(0);
      attemptRef.current = 0;
      setFormError(null);
      setShowForm(false);
      setFile(null);
      setFileInputKey((key) => key + 1);
      if (fileInputRef.current) fileInputRef.current.value = "";
      void queryClient.invalidateQueries({ queryKey: ["user-identity"] });
      void queryClient.invalidateQueries({ queryKey: ["user-profile"] });
    },
    onError: (error: Error) => {
      const message = identitySubmitErrorMessage(error, attemptRef.current);
      setFormError(message);
      toast.error(message);
    },
  });

  if (query.isLoading) {
    return (
      <Card className="border border-app-line bg-app-surface p-5 shadow-none sm:p-8" aria-busy="true">
        <span className="sr-only">Chargement de la vérification d’identité…</span>
        <Skeleton className="h-6 w-56" />
        <Skeleton className="mt-4 h-20 w-full rounded-xl" />
      </Card>
    );
  }

  if (query.isError || !query.data) {
    return (
      <Card className="border border-app-line bg-app-surface p-5 shadow-none sm:p-8" role="alert">
        <h3 className="flex items-center gap-2 text-xl font-bold text-app-ink">
          <ShieldAlert className="h-6 w-6 text-app-error" aria-hidden="true" />
          Vérification d’identité
        </h3>
        <p className="mt-2 text-sm text-app-muted">
          Impossible de charger l’état de votre identité.
        </p>
        <Button variant="outline" onClick={() => query.refetch()} className="mt-4 min-h-11">
          Réessayer
        </Button>
      </Card>
    );
  }

  const identity = query.data;
  const verified = identity.identityStatus === "VERIFIED";
  const submitted = Boolean(identity.identitySubmittedAt);
  const rejected = identity.identityStatus === "REJECTED";
  const canEdit = !verified;
  const status = identityStatusLabel(identity.identityStatus);

  return (
    <Card className="border border-app-line bg-app-surface p-5 shadow-none sm:p-8">
      <div className="flex flex-col gap-3 border-b border-app-line pb-4 sm:flex-row sm:items-start sm:justify-between">
        <div>
          <h3 className="flex items-center gap-2 text-xl font-bold text-app-ink">
            <ShieldCheck className="h-6 w-6 text-brand" aria-hidden="true" />
            Vérification d’identité
          </h3>
          <p className="mt-1 text-sm text-app-muted">
            La vérification d'identité est requise pour recevoir vos attestations. Vous pouvez passer vos épreuves sans attendre.
          </p>
        </div>
        <Badge className={cn("w-fit border font-semibold", TONE_STYLES[status.tone])}>
          {status.label}
        </Badge>
      </div>

      <div className="mt-5 space-y-4">
        {verified ? (
          <div className="flex items-start gap-3 rounded-xl border border-app-line bg-app-success/10 p-4">
            <CheckCircle2 className="mt-0.5 h-5 w-5 shrink-0 text-app-success" aria-hidden="true" />
            <p className="text-sm font-medium text-app-ink">
              Votre identité est vérifiée
              {identity.identityVerifiedAt ? ` depuis le ${formatDate(identity.identityVerifiedAt)}` : ""}.
            </p>
          </div>
        ) : rejected ? (
          <div className="flex items-start gap-3 rounded-xl border border-app-line bg-app-error/10 p-4">
            <XCircle className="mt-0.5 h-5 w-5 shrink-0 text-app-error" aria-hidden="true" />
            <div className="text-sm text-app-ink">
              <p className="font-bold">Votre pièce a été refusée.</p>
              {identity.identityRejectReason && (
                <p className="mt-1">Motif : {identity.identityRejectReason}</p>
              )}
              <p className="mt-1">Déposez une nouvelle pièce lisible pour continuer.</p>
            </div>
          </div>
        ) : submitted ? (
          <div className="flex items-start gap-3 rounded-xl border border-app-line bg-app-warning/10 p-4">
            <Clock className="mt-0.5 h-5 w-5 shrink-0 text-app-warning" aria-hidden="true" />
            <div className="text-sm text-app-ink">
              <p className="font-bold">Pièce reçue le {formatDate(identity.identitySubmittedAt)}.</p>
              <p className="mt-1">L’équipe FSA la vérifie sous 48 h. Vous serez notifié dès la décision.</p>
              {identity.identityRejectReason && (
                <p className="mt-1">Information : {identity.identityRejectReason}</p>
              )}
            </div>
          </div>
        ) : (
          <div className="flex items-start gap-3 rounded-xl border border-app-line bg-app-bg p-4">
            <FileCheck2 className="mt-0.5 h-5 w-5 shrink-0 text-app-muted" aria-hidden="true" />
            <p className="text-sm text-app-ink">
              Déposez votre adresse et une pièce d’identité (CNI, CIP, acte de naissance ou
              passeport).
            </p>
          </div>
        )}

        {identity.previewUrl && (
          <a
            href={identity.previewUrl}
            target="_blank"
            rel="noreferrer"
            className="inline-flex min-h-11 items-center gap-2 text-sm font-bold text-brand-dark underline-offset-4 hover:underline"
          >
            <ExternalLink className="h-4 w-4" aria-hidden="true" />
            Voir la pièce déposée (lien temporaire)
          </a>
        )}

        {canEdit && (
          <Button
            type="button"
            variant={showForm ? "outline" : "default"}
            onClick={() => setShowForm((value) => !value)}
            className="min-h-11 gap-2 font-bold"
          >
            {showForm ? "Fermer le formulaire" : submitted ? "Remplacer ma pièce" : "Déposer ma pièce"}
          </Button>
        )}
      </div>

      {showForm && canEdit && (
        <form
          className="mt-6 space-y-5 border-t pt-6"
          onSubmit={(event) => {
            event.preventDefault();
            if (street.trim().length < 2 || city.trim().length < 2 || country.trim().length < 2) {
              const message =
                "Adresse incomplète : renseignez la rue, la ville ET le pays (2 caractères minimum chacun).";
              setFormError(message);
              toast.error(message);
              return;
            }
            attemptRef.current += 1;
            setAttempt(attemptRef.current);
            setFormError(null);
            submit.mutate();
          }}
        >
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <div className="space-y-2 sm:col-span-2">
              <Label htmlFor="identity-street">Adresse (rue, quartier)</Label>
              <Input
                id="identity-street"
                value={street}
                onChange={(event) => setStreet(event.target.value)}
                required
                minLength={2}
                maxLength={120}
                autoComplete="street-address"
                className="min-h-11 rounded-xl"
                placeholder="Ex. Rue 12, Godomey"
              />
            </div>
            <div className="space-y-2">
              <Label htmlFor="identity-city">Ville / commune</Label>
              <Input
                id="identity-city"
                value={city}
                onChange={(event) => setCity(event.target.value)}
                required
                minLength={2}
                maxLength={80}
                autoComplete="address-level2"
                className="min-h-11 rounded-xl"
                placeholder="Ex. Abomey-Calavi"
              />
            </div>
            <div className="space-y-2">
              <Label htmlFor="identity-country">Pays</Label>
              <Input
                id="identity-country"
                value={country}
                onChange={(event) => setCountry(event.target.value)}
                required
                minLength={2}
                maxLength={80}
                autoComplete="country-name"
                className="min-h-11 rounded-xl"
              />
            </div>
            <div className="space-y-2">
              <Label htmlFor="identity-doc-type">Type de pièce</Label>
              <select
                id="identity-doc-type"
                value={docType}
                onChange={(event) => setDocType(event.target.value as IdentityDocType)}
                className="min-h-11 w-full rounded-xl border border-app-line bg-app-surface px-3 text-base font-medium text-app-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand focus-visible:ring-offset-2 md:text-sm"
              >
                {IDENTITY_DOC_TYPES.map((type) => (
                  <option key={type} value={type}>
                    {IDENTITY_DOC_LABELS[type]}
                  </option>
                ))}
              </select>
            </div>
            <div className="space-y-2 sm:col-span-2">
              <Label htmlFor="identity-file">Pièce d’identité</Label>
              <Input
                key={fileInputKey}
                ref={fileInputRef}
                id="identity-file"
                type="file"
                accept=".pdf,.jpg,.jpeg,.png,.webp,application/pdf,image/jpeg,image/png,image/webp"
                onChange={(event) => setFile(event.target.files?.[0] ?? null)}
                required
                className="min-h-11 rounded-xl file:mr-3 file:rounded-lg file:border-0 file:bg-app-bg file:px-3 file:py-2 file:text-sm file:font-bold file:text-app-ink"
                aria-describedby="identity-file-help"
              />
              <p id="identity-file-help" className="text-xs text-app-muted">
                PDF, JPG, PNG ou WebP — 5 Mo maximum. La pièce doit être lisible et non expirée.
              </p>
              {file && (
                <p className="text-xs font-medium text-app-muted">
                  Fichier sélectionné : {file.name} (
                  {(file.size / 1024 / 1024).toFixed(2)} Mo)
                </p>
              )}
            </div>
          </div>

          {formError && (
            <div
              role="alert"
              className="rounded-xl border border-rose-200 bg-rose-50 p-3 text-sm font-medium text-rose-800 sm:col-span-2 dark:border-rose-900 dark:bg-rose-950/60 dark:text-rose-200"
            >
              {formError}
            </div>
          )}

          <Button
            type="submit"
            disabled={submit.isPending || !file}
            className="min-h-11 w-full gap-2 font-bold sm:w-auto"
          >
            {submit.isPending ? (
              <>
                <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
                Envoi en cours… (tentative {attempt > 0 ? attempt : 1})
              </>
            ) : (
              <>
                <Upload className="h-4 w-4" aria-hidden="true" />
                Envoyer pour vérification
              </>
            )}
          </Button>
        </form>
      )}
    </Card>
  );
}
