"use client";

import { useEffect, useState } from "react";

// Helper pour formater la date en français (jj/mm/aaaa) en heure de référence.
// Les dates seules `yyyy-mm-dd` sont découpées sans passer par `Date` (minuit
// UTC décalerait le jour selon le fuseau du navigateur).
function formatDateFr(dateStr: string | null | undefined): string {
  if (!dateStr) return "-";
  try {
    const iso = dateStr.slice(0, 10);
    const m = iso.match(/^(\d{4})-(\d{2})-(\d{2})$/);
    if (m) return `${m[3]}/${m[2]}/${m[1]}`;
    const date = new Date(dateStr);
    if (Number.isNaN(date.getTime())) return "-";
    return date.toLocaleDateString("fr-FR", {
      timeZone: "Africa/Porto-Novo",
      day: "2-digit",
      month: "2-digit",
      year: "numeric",
    });
  } catch {
    return "-";
  }
}

// Helper pour convertir dd/mm/yyyy vers yyyy-mm-dd pour l'input
function parseDateForInput(dateStr: string): string {
  if (!dateStr || dateStr === "-") return "";
  // Si déjà en format yyyy-mm-dd (input date)
  if (/^\d{4}-\d{2}-\d{2}$/.test(dateStr)) return dateStr;
  // Si en format dd/mm/yyyy
  const match = dateStr.match(/^(\d{2})\/(\d{2})\/(\d{4})$/);
  if (match) {
    return `${match[3]}-${match[2]}-${match[1]}`;
  }
  return "";
}

import { Card } from "@/components/ui/card";
import { PushOptIn } from "@/components/PushOptIn";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Badge } from "@/components/ui/badge";
import { Switch } from "@/components/ui/switch";
import Link from "next/link";
import {
  AlertCircle,
  User,
  Mail,
  Phone,
  MapPin,
  Calendar,
  Lock,
  Save,
  Link2,
  Loader2,
  ShieldCheck,
  Download,
  Megaphone,
  Trash2,
  FileText,
  Copy,
  Check,
  Eye,
  EyeOff,
} from "lucide-react";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { CorrectionModal } from "@/components/CorrectionModal";
import {
  CandidateErrorState,
  CandidateLoading,
} from "@/components/CandidateStates";
import { IdentityVerificationCard } from "@/components/profile/IdentityVerificationCard";
import { revealFsaCode } from "@/lib/candidate/fsa-code-client";

/**
 * #303 — Contrat de saisie du formulaire de réclamation.
 *
 * `POST /api/user/claim-code` exige désormais le code FSA COMPLET : plancher de
 * 8 caractères (`MIN_CODE_LENGTH` côté route), recherche par égalité stricte,
 * plus aucune recherche par suffixe. La validation locale reproduit ces deux
 * bornes sans être plus stricte que le serveur, et n'invente aucun contrôle de
 * format au-delà de ce que la route accepte.
 */
const MIN_CLAIM_CODE_LENGTH = 8;
const MAX_CLAIM_CODE_LENGTH = 50;

export default function UserProfilePage() {
  const router = useRouter();
  const queryClient = useQueryClient();
  const [isEditing, setIsEditing] = useState(false);
  const [showPasswordForm, setShowPasswordForm] = useState(false);
  const [isExporting, setIsExporting] = useState(false);
  const [isMarketingSaving, setIsMarketingSaving] = useState(false);
  const [copiedFsaCode, setCopiedFsaCode] = useState(false);
  const [revealedFsaCode, setRevealedFsaCode] = useState<string | null>(null);
  const [revealingFsaCode, setRevealingFsaCode] = useState(false);

  // « Mes données » (RGPD) : l'état des consentements pilote l'interrupteur
  // marketing. Même clé de cache que `ConsentBanner` (tableau de bord).
  const { data: consentData } = useQuery({
    queryKey: ["user-consents"],
    queryFn: async () => {
      const res = await fetch("/api/user/consent");
      if (!res.ok) throw new Error("Consentements indisponibles");
      return res.json() as Promise<{
        consents: Record<string, { granted: boolean }>;
      }>;
    },
    staleTime: 5 * 60 * 1000,
    retry: 1,
  });
  const marketingGranted = consentData?.consents?.MARKETING?.granted ?? false;

  // Export RGPD : le clic sur le bouton EST la demande (clickwrap, aucune
  // case). Le fichier est généré à la volée, jamais stocké.
  const handleExportData = async () => {
    if (isExporting) return;
    setIsExporting(true);
    try {
      const res = await fetch("/api/user/export");
      if (!res.ok) throw new Error("Export impossible");
      const blob = await res.blob();
      const url = URL.createObjectURL(blob);
      const anchor = document.createElement("a");
      anchor.href = url;
      anchor.download = "mes-donnees-fsa.json";
      document.body.appendChild(anchor);
      anchor.click();
      anchor.remove();
      URL.revokeObjectURL(url);
      toast.success("Vos données ont été téléchargées.");
    } catch {
      toast.error("Téléchargement impossible pour le moment. Réessayez plus tard.");
    } finally {
      setIsExporting(false);
    }
  };

  // Marketing : l'interrupteur EST le consentement (opt-in) / la révocation.
  // Basculer suffit, aucune case à cocher.
  const handleMarketingToggle = async (granted: boolean) => {
    setIsMarketingSaving(true);
    try {
      const res = await fetch("/api/user/consent", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ type: "MARKETING", granted }),
      });
      if (!res.ok) throw new Error("Consentement non enregistré");
      queryClient.invalidateQueries({ queryKey: ["user-consents"] });
      toast.success(
        granted
          ? "Vous recevrez nos informations sur les formations et événements."
          : "Désinscription enregistrée. Vous ne recevrez plus nos informations.",
      );
    } catch {
      toast.error("Enregistrement impossible pour le moment. Réessayez plus tard.");
    } finally {
      setIsMarketingSaving(false);
    }
  };

  // États de Correction
  const [correctionField, setCorrectionField] = useState<{
    field: string;
    label: string;
  } | null>(null);
  const [correctionValue, setCorrectionValue] = useState("");
  const [correctionReason, setCorrectionReason] = useState("");

  // États de liaison du dossier FSA
  const [claimCode, setClaimCode] = useState("");
  const [isClaiming, setIsClaiming] = useState(false);

  // Photo de profil : l'image est servie par /api/user/avatar/image, une URL
  // stable dont la signature est générée côté serveur à chaque requête.
  // Le navigateur ne stocke donc aucune URL expirante et n'a aucun polling
  // à faire, même après une longue absence de l'onglet.
  const [hasAvatar, setHasAvatar] = useState(false);
  const [avatarVersion, setAvatarVersion] = useState(0);
  const [previewUrl, setPreviewUrl] = useState<string | null>(null);
  const [isAvatarSaving, setIsAvatarSaving] = useState(false);

  useEffect(() => {
    if (!previewUrl) return;
    return () => URL.revokeObjectURL(previewUrl);
  }, [previewUrl]);

  const {
    data: user,
    isLoading,
    isError,
    isFetching,
    refetch,
  } = useQuery({
    queryKey: ["user-profile"],
    queryFn: async () => {
      const res = await fetch("/api/user/profile");
      if (!res.ok) {
        if (res.status === 401) router.push("/auth");
        throw new Error("Non autorisé");
      }
      return res.json();
    },
    staleTime: 5 * 60 * 1000,
    retry: 1,
  });

  const [form, setForm] = useState({
    name: "",
    email: "",
    phone: "",
    address: "",
    birthDate: "",
    birthPlace: "",
    newPassword: "",
    confirmPassword: "",
    oldPassword: "",
  });

  // Code FSA personnel : masqué par défaut, révélé/copiable à la demande.
  // Le code complet n'arrive dans le navigateur qu'après l'appel audité.
  const loadFsaCode = async (): Promise<string> => {
    if (revealedFsaCode) return revealedFsaCode;
    setRevealingFsaCode(true);
    try {
      const code = await revealFsaCode();
      setRevealedFsaCode(code);
      return code;
    } finally {
      setRevealingFsaCode(false);
    }
  };

  const handleToggleFsaCode = async () => {
    if (revealedFsaCode) {
      setRevealedFsaCode(null);
      return;
    }
    try {
      await loadFsaCode();
    } catch {
      toast.error("Impossible d'afficher le code FSA. Réessayez.");
    }
  };

  const handleCopyFsaCode = async () => {
    if (!user?.hasFsaCode) return;
    try {
      const code = await loadFsaCode();
      await navigator.clipboard.writeText(code);
      setCopiedFsaCode(true);
      toast.success("Code FSA copié");
      window.setTimeout(() => setCopiedFsaCode(false), 2000);
    } catch {
      toast.error("Impossible de copier le code. Réessayez.");
    }
  };

  useEffect(() => {
    setRevealedFsaCode(null);
  }, [user?.fsaCodeMasked]);

  useEffect(() => {
    const a = (user as any)?.avatarUrl as string | undefined;
    setHasAvatar(Boolean(a));
    if (user) {
      setForm({
        name: user.name || "",
        email: user.email || "",
        phone: user.phone || "",
        address: user.address || "",
        birthDate: user.birthDate || "",
        birthPlace: user.birthPlace || "",
        oldPassword: "",
        newPassword: "",
        confirmPassword: "",
      });
    }
  }, [user]);

  const updateMutation = useMutation({
    mutationFn: async (data: any) => {
      const res = await fetch("/api/user/profile", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(data),
      });
      if (!res.ok) {
        const error = await res.json();
        throw new Error(error.message || "Erreur");
      }
      return res.json();
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["user-profile"] });
      setIsEditing(false);
      toast.success("Profil mis à jour avec succès !");
    },
    onError: (error: any) =>
      toast.error(error.message || "Erreur lors de la mise à jour"),
  });

  const correctionMutation = useMutation({
    mutationFn: async (data: any) => {
      const res = await fetch("/api/user/profile/correction", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(data),
      });
      const result = await res.json();
      if (!res.ok) throw new Error(result.error || "Erreur lors de l'envoi");
      return result;
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["user-profile"] });
      setCorrectionField(null);
      setCorrectionReason("");
      toast.success("Demande de correction envoyée !");
    },
    onError: (error: Error) => toast.error(error.message),
  });

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (showPasswordForm) {
      if (form.newPassword !== form.confirmPassword)
        return toast.error("Les mots de passe ne correspondent pas");
      updateMutation.mutate({
        oldPassword: form.oldPassword,
        newPassword: form.newPassword,
      });
    } else {
      updateMutation.mutate({
        name: form.name,
        email: form.email,
        phone: form.phone,
        address: form.address,
        birthDate: form.birthDate,
        birthPlace: form.birthPlace,
      });
    }
  };

  const handleAvatarChange = async (file: File | null) => {
    if (!file) return;
    if (!file.type.startsWith("image/")) { toast.error("Image JPG/PNG/WebP requise."); return; }
    if (file.size > 5 * 1024 * 1024) { toast.error("Photo trop lourde (max 5 Mo)."); return; }
    // Prévisualisation immédiate, avant même la réponse du serveur.
    setPreviewUrl(URL.createObjectURL(file));
    setIsAvatarSaving(true);
    try {
      const fd = new FormData();
      fd.append("file", file);
      fd.append("purpose", "avatar");
      const up = await fetch("/api/upload", { method: "POST", body: fd });
      const uj = await up.json();
      if (!up.ok) throw new Error(uj.error || "Upload impossible");
      const res = await fetch("/api/user/avatar", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ avatarKey: uj.key }),
      });
      const j = await res.json();
      if (!res.ok) throw new Error(j.error || "Mise à jour impossible");
      // Le navigateur ne garde que l'URL stable : on change sa version pour
      // écarter une image mise en cache après un changement de photo.
      setHasAvatar(true);
      setAvatarVersion((v) => v + 1);
      setPreviewUrl(null);
      queryClient.invalidateQueries({ queryKey: ["user-profile"] });
      toast.success("Photo de profil mise à jour !");
    } catch (e) {
      // Envoi refusé : on retire la prévisualisation pour ne pas laisser
      // croire que la photo a été enregistrée.
      setPreviewUrl(null);
      toast.error(e instanceof Error ? e.message : "Envoi impossible");
    }
    finally { setIsAvatarSaving(false); }
  };
  const handleAvatarRemove = async () => {
    setIsAvatarSaving(true);
    try {
      const res = await fetch("/api/user/avatar", { method: "DELETE" });
      if (!res.ok) throw new Error("Suppression impossible");
      setHasAvatar(false);
      setPreviewUrl(null);
      queryClient.invalidateQueries({ queryKey: ["user-profile"] });
      toast.success("Photo supprimée.");
    } catch (e) { toast.error(e instanceof Error ? e.message : "Suppression impossible"); }
    finally { setIsAvatarSaving(false); }
  };
  const handleClaimCode = async () => {
    const code = claimCode.trim();
    if (code.length < MIN_CLAIM_CODE_LENGTH) {
      toast.error("Saisissez le code FSA complet figurant sur votre relevé.");
      return;
    }
    if (code.length > MAX_CLAIM_CODE_LENGTH) {
      toast.error("Le code FSA saisi est trop long.");
      return;
    }
    setIsClaiming(true);
    try {
      const response = await fetch("/api/user/claim-code", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ codePart: code }),
      });
      const data = await response.json();
      if (!response.ok) {
        // Sur une entrée invalide, la route renvoie un 400 porteur d'un motif
        // précis (`details`) : on l'affiche plutôt qu'un libellé générique.
        // Aucun signal d'énumération n'est réintroduit — le corps du 400 est
        // identique que la saisie corresponde ou non à une attestation.
        const detail = data.details?.[0]?.message;
        throw new Error(
          detail ||
            data.error ||
            data.message ||
            "Erreur lors de la liaison du code",
        );
      }
      toast.success("Succès ! Votre dossier a été lié à votre compte.");
      setClaimCode("");
      queryClient.invalidateQueries({ queryKey: ["user-profile"] });
    } catch (error) {
      const message =
        error instanceof Error ? error.message : "Erreur de liaison";
      toast.error(message);
    } finally {
      setIsClaiming(false);
    }
  };

  if (isLoading) {
    return (
      <div className="min-h-dvh bg-app-bg px-4 py-6 text-app-ink sm:px-6 lg:px-8 lg:py-8">
        <div className="mx-auto w-full max-w-5xl">
      <div className="py-16 flex justify-center">
        <CandidateLoading label="Chargement de votre profil…" />
      </div>
        </div>
      </div>
    );
  }

  // Le profil ne s'affiche pas : message explicite + relance, plutôt qu'un
  // formulaire vide qui ferait croire à un compte sans données.
  if (isError || !user) {
    return (
      <div className="min-h-dvh bg-app-bg px-4 py-6 text-app-ink sm:px-6 lg:px-8 lg:py-8">
        <div className="mx-auto w-full max-w-3xl space-y-6 py-10">
        <CandidateErrorState
          onRetry={() => {
            void refetch();
          }}
          isRetrying={isFetching}
          title="Impossible de charger votre profil"
          description="Vos informations n'ont pas pu être récupérées. Vérifiez votre connexion internet puis relancez le chargement."
        />
        </div>
      </div>
    );
  }

  // La prévisualisation locale prend le pas sur l'URL serveur le temps de
  // l'envoi ; ensuite c'est la photo enregistrée qui s'affiche.
  // URL stable : le serveur signe à chaque requête, aucune expiration côté
  // navigateur. La version change après chaque upload pour éviter un cache.
  const shownAvatar =
    previewUrl ??
    (hasAvatar ? `/api/user/avatar/image?v=${avatarVersion}` : null);
  // Une fois un examen passé ou une attestation délivrée, l'identité est
  // verrouillée côté serveur : on guide le candidat vers la correction.
  const identityLocked = Boolean((user as any)?.identityLocked);

  return (
    <div className="min-h-dvh bg-app-bg px-4 py-6 text-app-ink sm:px-6 lg:px-8 lg:py-8">
      <div className="mx-auto w-full max-w-5xl space-y-8">
      {/* En-tête */}
      <Card className="overflow-hidden border border-app-line bg-app-surface shadow-none">
        {/* Filet de marque discret : fond clair, plus lisible et plus administratif. */}
        <div className="h-1 w-full bg-brand" aria-hidden="true" />
        <div className="flex flex-col items-start gap-4 p-5 sm:flex-row sm:items-center sm:gap-6 sm:p-6">
          <div className="flex flex-col items-center gap-2">
            <div className="relative flex h-16 w-16 shrink-0 items-center justify-center overflow-hidden rounded-full bg-app-bg ring-1 ring-app-line sm:h-20 sm:w-20">
              {shownAvatar ? (
                <img
                  src={shownAvatar}
                  alt="Photo de profil"
                  width={80}
                  height={80}
                  // Pas de lazy loading : l'avatar est au-dessus de la ligne
                  // de flottaison et doit apparaître immédiatement.
                  decoding="async"
                  className="h-full w-full object-cover"
                  onError={() => {
                    // Aperçu local invalide ou photo supprimée entre-temps :
                    // on revient à l'icône par défaut, sans boucle de relance.
                    if (previewUrl) setPreviewUrl(null);
                    else setHasAvatar(false);
                  }}
                />
              ) : (
                <User className="h-8 w-8 text-brand sm:h-10 sm:w-10" aria-hidden="true" />
              )}
              {isAvatarSaving && (
                <span className="absolute inset-0 grid place-items-center bg-slate-900/40" aria-hidden="true">
                  <Loader2 className="h-5 w-5 animate-spin text-white" />
                </span>
              )}
            </div>
            <label className="cursor-pointer text-xs font-bold text-brand-dark underline underline-offset-2 hover:text-brand">
              {isAvatarSaving ? "Envoi..." : hasAvatar ? "Changer la photo" : "Ajouter une photo"}
              <input
                type="file"
                accept="image/jpeg,image/png,image/webp"
                className="sr-only"
                disabled={isAvatarSaving}
                onChange={(e) => { const f = e.target.files?.[0] ?? null; e.target.value = ""; void handleAvatarChange(f); }}
              />
            </label>
            {hasAvatar && (
              <button type="button" onClick={() => { void handleAvatarRemove(); }} disabled={isAvatarSaving} className="text-xs font-semibold text-app-muted underline underline-offset-2 hover:text-app-error">
                Supprimer
              </button>
            )}
          </div>
          <div className="min-w-0 flex-1">
            <h1 className="break-words text-2xl font-bold text-app-ink sm:text-3xl">{user?.name}</h1>
            <p className="break-all text-sm text-app-muted sm:text-base">{user?.email}</p>
            <Badge className="mt-3 border-none bg-brand/10 px-3 py-1 font-bold text-brand-dark hover:bg-brand/15">
              Candidat FSA
            </Badge>

            {/* Code FSA personnel : masqué par défaut, révélé à la demande. */}
            {user?.hasFsaCode && (
              <div className="mt-4 rounded-xl border border-app-line bg-app-bg p-3">
                <p className="text-sm font-semibold text-app-ink">
                  Votre code FSA personnel
                </p>
                <div className="mt-2 flex flex-wrap items-center gap-2">
                  <code className="select-all rounded-lg border border-app-line bg-app-surface px-3 py-1.5 font-mono text-sm font-semibold text-app-ink">
                    {revealedFsaCode ?? user?.fsaCodeMasked ?? "•••••"}
                  </code>
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    onClick={() => void handleToggleFsaCode()}
                    disabled={revealingFsaCode}
                    aria-label={revealedFsaCode ? "Masquer mon code FSA personnel" : "Révéler mon code FSA personnel"}
                    className="h-11 gap-1.5 px-3 text-xs"
                  >
                    {revealedFsaCode ? (
                      <EyeOff className="h-3.5 w-3.5" aria-hidden="true" />
                    ) : (
                      <Eye className="h-3.5 w-3.5" aria-hidden="true" />
                    )}
                    {revealedFsaCode ? "Masquer" : "Révéler"}
                  </Button>
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    onClick={() => void handleCopyFsaCode()}
                    disabled={revealingFsaCode}
                    aria-label={copiedFsaCode ? "Code FSA copié" : "Copier mon code FSA personnel"}
                    className="h-11 gap-1.5 px-3 text-xs"
                  >
                    {copiedFsaCode ? (
                      <Check className="h-3.5 w-3.5 text-emerald-600" aria-hidden="true" />
                    ) : (
                      <Copy className="h-3.5 w-3.5" aria-hidden="true" />
                    )}
                    {copiedFsaCode ? "Copié" : "Copier"}
                  </Button>
                </div>
                <p className="mt-2 text-xs leading-relaxed text-app-muted">
                  À saisir à la place de votre e-mail sur la page de connexion. Ne le communiquez à personne.
                </p>
              </div>
            )}
          </div>
        </div>
      </Card>

      {/* Formulaire Informations Personnelles */}
      <Card className="relative overflow-hidden border border-app-line bg-app-surface p-5 shadow-none sm:p-8">
        <div className="mb-8 flex flex-col gap-3 border-b pb-4 sm:flex-row sm:items-center sm:justify-between">
          <h3 className="text-xl font-bold text-app-ink flex items-center gap-2">
            <User className="w-6 h-6 text-brand" />
            Détails du Profil
          </h3>
          <div className="flex gap-2">
            {!isEditing ? (
              <Button onClick={() => setIsEditing(true)}>Modifier</Button>
            ) : (
              <>
                <Button variant="ghost" onClick={() => setIsEditing(false)}>
                  Annuler
                </Button>
                <Button
                  onClick={handleSubmit}
                  disabled={updateMutation.isPending}
                  className="bg-brand"
                >
                  <Save className="w-4 h-4 mr-2" /> Enregistrer
                </Button>
              </>
            )}
          </div>
        </div>

        {/* Consigne administrative : les données d'identité doivent être
            reportées telles quelles, car elles servent à éditer les attestations. */}
        <div className="mb-6 flex gap-3 rounded-xl border border-app-line bg-app-bg p-4">
          <FileText className="mt-0.5 h-5 w-5 shrink-0 text-brand" aria-hidden="true" />
          <p className="text-sm leading-relaxed text-app-muted">
            <span className="font-semibold text-app-ink">Identité administrative.</span>{" "}
            Reportez votre nom, votre date et votre lieu de naissance exactement comme ils figurent sur votre pièce d&apos;identité (accents, noms composés et orthographe inclus). Ces informations servent à l&apos;édition de vos attestations : une différence peut empêcher leur délivrance.
          </p>
        </div>

        {identityLocked && (
          <div className="mb-6 flex gap-3 rounded-xl border border-amber-200 bg-amber-50 p-4" role="status">
            <Lock className="mt-0.5 h-5 w-5 shrink-0 text-amber-700" aria-hidden="true" />
            <p className="text-sm leading-relaxed text-app-ink">
              <span className="font-semibold text-app-ink">Identité verrouillée.</span>{" "}
              Vous avez déjà un historique officiel (examen ou attestation) : votre nom, votre date et votre lieu de naissance ne peuvent plus être modifiés directement. Utilisez le bouton « Corriger » placé devant chaque champ : un administrateur examinera votre demande. Vos autres coordonnées restent modifiables.
            </p>
          </div>
        )}

        <div className="grid grid-cols-1 md:grid-cols-2 gap-x-8 gap-y-6">
          <ProfileField
            label="Nom complet"
            value={form.name}
            id="name"
            icon={User}
            isEditing={isEditing}
            hint="Nom et prénoms tels qu'indiqués sur votre pièce d'identité."
            locked={identityLocked}
            onChange={(v: string) => setForm({ ...form, name: v })}
            onCorrection={() => {
              setCorrectionField({ field: "fullName", label: "Nom complet" });
              setCorrectionValue(form.name);
              setCorrectionReason("");
            }}
          />
          <ProfileField
            label="Email"
            value={form.email}
            id="email"
            icon={Mail}
            isEditing={isEditing}
            onChange={(v: string) => setForm({ ...form, email: v })}
          />
          <ProfileField
            label="Téléphone"
            value={form.phone}
            id="phone"
            icon={Phone}
            isEditing={isEditing}
            onChange={(v: string) => setForm({ ...form, phone: v })}
          />
          <ProfileField
            label="Adresse"
            value={form.address}
            id="address"
            icon={MapPin}
            isEditing={isEditing}
            onChange={(v: string) => setForm({ ...form, address: v })}
          />
          <ProfileField
            label="Date de naissance"
            value={form.birthDate}
            id="birthDate"
            icon={Calendar}
            isEditing={isEditing}
            type="date"
            hint="Date de naissance figurant sur votre pièce d'identité."
            locked={identityLocked}
            onChange={(v: string) => setForm({ ...form, birthDate: v })}
            onCorrection={() => {
              setCorrectionField({
                field: "birthDate",
                label: "Date de naissance",
              });
              setCorrectionValue(form.birthDate);
              setCorrectionReason("");
            }}
          />
          <ProfileField
            label="Lieu de naissance"
            value={form.birthPlace}
            id="birthPlace"
            icon={MapPin}
            isEditing={isEditing}
            hint="Lieu de naissance tel qu'indiqué sur votre pièce d'identité."
            locked={identityLocked}
            onChange={(v: string) => setForm({ ...form, birthPlace: v })}
            onCorrection={() => {
              setCorrectionField({
                field: "birthPlace",
                label: "Lieu de naissance",
              });
              setCorrectionValue(form.birthPlace);
              setCorrectionReason("");
            }}
          />
        </div>
      </Card>

      <IdentityVerificationCard />

      {/* Dossier FSA */}
      {!user?.attestations?.length && (
        <Card className="border border-app-line bg-app-surface p-5 shadow-none sm:p-8">
          <div className="flex items-center gap-3 mb-6 border-b pb-4">
            <Link2 className="w-6 h-6 text-brand" />
            <h3 className="text-xl font-bold text-app-ink">
              Récupérer mon dossier FSA
            </h3>
          </div>
          <p className="text-sm text-app-muted mb-4">
            Saisissez le code FSA complet figurant sur votre relevé ou
            attestation pour rattacher votre dossier à votre compte.
          </p>
          <div className="flex flex-col sm:flex-row gap-3 max-w-md">
            {/*
              Saisie brute, telle que l'utilisateur la tape. Ni classe
              `lowercase` ni `.toLowerCase()` : le code affiché est alors
              exactement celui du relevé, dans la casse imprimée (FSA-2026-M01-…),
              et le placeholder — déjà écrit en majuscules — est enfin montré tel
              qu'il est écrit. Le serveur compare sans tenir compte de la casse :
              la saisie en minuscules est acceptée comme avant, et ce qui part
              en soumission n'a pas changé.
            */}
            <Input
              placeholder="Ex: FSA-2026-M01-00042-a3f9c"
              className="h-11 rounded-xl font-mono"
              value={claimCode}
              onChange={(e) => setClaimCode(e.target.value)}
              autoComplete="off"
              autoCapitalize="characters"
              autoCorrect="off"
              spellCheck={false}
              maxLength={MAX_CLAIM_CODE_LENGTH}
            />
            <Button
              onClick={handleClaimCode}
              disabled={isClaiming}
              className="h-11 px-6 rounded-xl bg-brand hover:bg-brand-dark font-bold shrink-0"
            >
              {isClaiming ? (
                <Loader2 className="w-4 h-4 animate-spin" />
              ) : (
                "Lier mon dossier"
              )}
            </Button>
          </div>
        </Card>
      )}

      {/* Section Sécurité */}
      <Card className="border border-app-line bg-app-surface p-5 shadow-none sm:p-8">
        <div className="mb-8 flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <h3 className="flex items-center gap-2 text-xl font-bold text-app-ink">
            <Lock className="h-6 w-6 text-brand" aria-hidden="true" /> Sécurité & Mot de passe
          </h3>
          <Button
            variant="outline"
            onClick={() => setShowPasswordForm(!showPasswordForm)}
            className="w-full sm:w-auto"
          >
            {showPasswordForm ? "Masquer" : "Changer mon mot de passe"}
          </Button>
        </div>

        {showPasswordForm ? (
          <form className="space-y-6 max-w-2xl animate-in fade-in slide-in-from-top-2 duration-300">
            <div className="space-y-4">
              <div className="space-y-2">
                <Label htmlFor="current-password">Ancien mot de passe</Label>
                <Input id="current-password" type="password" autoComplete="current-password" value={form.oldPassword} onChange={(e) => setForm({ ...form, oldPassword: e.target.value })} className="h-11" />
              </div>
              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                <div className="space-y-2">
                  <Label htmlFor="new-password">Nouveau mot de passe</Label>
                  <Input id="new-password" type="password" autoComplete="new-password" value={form.newPassword} onChange={(e) => setForm({ ...form, newPassword: e.target.value })} className="h-11" />
                </div>
                <div className="space-y-2">
                  <Label htmlFor="confirm-password">Confirmer</Label>
                  <Input id="confirm-password" type="password" autoComplete="new-password" value={form.confirmPassword} onChange={(e) => setForm({ ...form, confirmPassword: e.target.value })} className="h-11" />
                </div>
              </div>
            </div>
            <Button
              onClick={handleSubmit}
              disabled={updateMutation.isPending}
              className="w-full h-11 bg-brand hover:bg-brand-dark"
            >
              {updateMutation.isPending
                ? "Modification..."
                : "Mettre à jour le mot de passe"}
            </Button>
          </form>
        ) : (
          <div className="p-4 bg-app-bg rounded-xl flex items-center gap-4 text-app-muted border border-app-line italic">
            <Lock className="w-5 h-5 text-app-muted" aria-hidden="true" /> Vos accès sont protégés
            de bout en bout.
          </div>
        )}
      </Card>

      {/* Section Mes données (RGPD) : aucun formulaire, aucune case à cocher.
          Chaque contrôle EST l'action : le bouton d'export vaut demande
          d'accès, l'interrupteur vaut consentement ou révocation marketing,
          le lien de suppression pré-remplit la demande (le clic sur
          « Envoyer » dans le formulaire de contact vaut demande). */}
      <Card className="border border-app-line bg-app-surface p-5 shadow-none sm:p-8">
        <h3 className="text-xl font-bold text-app-ink flex items-center gap-2">
          <ShieldCheck className="w-6 h-6 text-brand" aria-hidden="true" /> Mes données
        </h3>
        <p className="text-sm text-app-muted mt-1 mb-6">
          Exportez vos données, réglez vos communications ou demandez la suppression de votre compte — en un clic, sans formulaire.
        </p>
        <div className="space-y-6 max-w-2xl">
          <div className="flex flex-col sm:flex-row sm:items-center gap-3 justify-between rounded-xl border border-app-line bg-app-bg p-4">
            <div>
              <p className="text-sm font-semibold text-app-ink flex items-center gap-2">
                <Download className="w-4 h-4 text-brand" aria-hidden="true" /> Recevoir une copie de mes données
              </p>
              <p className="text-xs text-app-muted mt-1">
                En cliquant, vous recevez toutes vos données (profil, attestations, examens, demandes) en format JSON.
              </p>
            </div>
            <Button
              variant="outline"
              onClick={handleExportData}
              disabled={isExporting}
              className="h-11 shrink-0 gap-2"
            >
              {isExporting ? <Loader2 className="w-4 h-4 animate-spin" aria-hidden="true" /> : <Download className="w-4 h-4" aria-hidden="true" />}
              {isExporting ? "Préparation..." : "Télécharger"}
            </Button>
          </div>

          <div className="flex items-center gap-4 justify-between rounded-xl border border-app-line bg-app-bg p-4">
            <div>
              <Label htmlFor="marketing-switch" className="text-sm font-semibold text-app-ink flex items-center gap-2 cursor-pointer">
                <Megaphone className="w-4 h-4 text-brand" aria-hidden="true" /> Recevoir nos informations
              </Label>
              <p className="text-xs text-app-muted mt-1">
                Formations et événements. Facultatif, modifiable ici à tout moment.
              </p>
            </div>
            <Switch
              id="marketing-switch"
              checked={marketingGranted}
              disabled={isMarketingSaving}
              onCheckedChange={handleMarketingToggle}
              aria-label="Recevoir les informations sur les formations et les événements"
            />
          </div>

          <PushOptIn />

          <div className="flex flex-col sm:flex-row sm:items-center gap-3 justify-between rounded-xl border border-app-line bg-app-bg p-4">
            <div>
              <p className="text-sm font-semibold text-app-ink flex items-center gap-2">
                <Trash2 className="w-4 h-4 text-rose-600" aria-hidden="true" /> Supprimer mon compte
              </p>
              <p className="text-xs text-app-muted mt-1">
                Votre compte est anonymisé sur demande. Les attestations déjà délivrées sont conservées par obligation légale.
              </p>
            </div>
            <Button asChild variant="outline" className="h-11 w-full shrink-0 gap-2 text-rose-800 hover:bg-rose-50 hover:text-rose-900 sm:w-auto">
              <Link href="/contact?subject=suppression">Demander la suppression</Link>
            </Button>
          </div>
        </div>
      </Card>

      <CorrectionModal
        field={correctionField}
        value={correctionValue}
        reason={correctionReason}
        onValueChange={setCorrectionValue}
        onReasonChange={setCorrectionReason}
        onClose={() => setCorrectionField(null)}
        onSubmit={() =>
          correctionMutation.mutate({
            field: correctionField?.field,
            newValue: correctionValue,
            reason: correctionReason,
            attestationId: user?.attestations?.[0]?.id,
          })
        }
        isPending={correctionMutation.isPending}
      />
      </div>
    </div>
  );
}

// Sous-composant pour les champs du profil (lisibilité)
interface ProfileFieldProps {
  label: string;
  value: string;
  id: string;
  icon: any;
  isEditing: boolean;
  onChange: (value: string) => void;
  type?: string;
  placeholder?: string;
  hint?: string;
  locked?: boolean;
  onCorrection?: () => void;
}

import { DateInput } from "@/components/ui/date-input";

function ProfileField({
  label,
  value,
  id,
  icon: Icon,
  isEditing,
  onChange,
  type = "text",
  placeholder,
  hint,
  locked = false,
  onCorrection,
}: ProfileFieldProps) {
  const readOnly = !isEditing || locked;
  const displayValue =
    type === "date" && !isEditing ? formatDateFr(value) : value;
  const inputValue =
    type === "date" && isEditing ? parseDateForInput(value) : value;

  return (
    <div className="space-y-1.5 transition-all duration-200">
      <Label
        htmlFor={id}
        className="text-sm font-semibold text-app-muted flex items-center gap-1.5 ml-1"
      >
        <Icon className="w-3.5 h-3.5" /> {label}
      </Label>
      <div className="flex gap-2 items-center group">
        {type === "date" && isEditing && !locked ? (
          <DateInput
            id={id}
            value={value}
            onChange={(e) => onChange(e.target.value)}
            aria-describedby={hint ? `${id}-hint` : undefined}
            className="h-11 flex-1 bg-app-surface border-brand/30 ring-brand/10 rounded-xl"
          />
        ) : (
          <Input
            id={id}
            type={isEditing ? type : "text"}
            value={isEditing ? inputValue : displayValue}
            placeholder={placeholder}
            onChange={(e) => onChange(e.target.value)}
            disabled={readOnly}
            title={locked ? "Identité verrouillée : utilisez la demande de correction" : undefined}
            aria-describedby={hint ? `${id}-hint` : undefined}
            className={`h-11 flex-1 transition-colors ${readOnly ? "bg-app-bg border-transparent text-app-ink font-medium" : "bg-app-surface border-brand/30 ring-brand/10"}`}
          />
        )}
        {readOnly && onCorrection && (
          <Button
            variant="ghost"
            size="icon"
            className={`w-11 h-11 shrink-0 rounded-lg text-app-muted hover:text-brand hover:bg-brand/10 transition-all ${
              locked ? "text-brand" : "opacity-0 group-hover:opacity-100 group-focus-within:opacity-100 [@media(hover:none)]:opacity-100"
            }`}
            onClick={onCorrection}
            aria-label={`Demander une correction pour ${label}`}
            title={locked ? "Demander une correction (identité verrouillée)" : "Signaler une erreur sur ce champ"}
          >
            <AlertCircle className="w-5 h-5" />
          </Button>
        )}
      </div>
      {hint && (
        <p id={`${id}-hint`} className="ml-1 text-xs leading-relaxed text-app-muted">
          {hint}
        </p>
      )}
    </div>
  );
}
