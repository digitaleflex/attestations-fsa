"use client";

import { useState, useEffect } from "react";

// Helper pour formater la date en français (jj/mm/aaaa)
function formatDateFr(dateStr: string | null | undefined): string {
  if (!dateStr) return "-";
  try {
    const date = new Date(dateStr);
    const day = String(date.getDate()).padStart(2, "0");
    const month = String(date.getMonth() + 1).padStart(2, "0");
    const year = date.getFullYear();
    return `${day}/${month}/${year}`;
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

  // Photo de profil (GET /api/user/profile expose déjà avatarUrl).
  const [avatarUrl, setAvatarUrl] = useState<string | null>(null);
  const [isAvatarSaving, setIsAvatarSaving] = useState(false);

  // Identité : adresse structurée + pièce CNI/CIP/Acte.
  const [identity, setIdentity] = useState<any>(null);
  const [idStreet, setIdStreet] = useState("");
  const [idCity, setIdCity] = useState("");
  const [idCountry, setIdCountry] = useState("Bénin");
  const [idDocType, setIdDocType] = useState("CNI");
  const [idFile, setIdFile] = useState<File | null>(null);
  const [isIdentitySaving, setIsIdentitySaving] = useState(false);
  useEffect(() => {
    fetch("/api/user/identity").then((r) => r.ok ? r.json() : null).then((d) => {
      if (!d) return;
      setIdentity(d);
      if (d.addressStreet) setIdStreet(d.addressStreet);
      if (d.addressCity) setIdCity(d.addressCity);
      if (d.addressCountry) setIdCountry(d.addressCountry);
      if (d.identityDocType) setIdDocType(d.identityDocType);
    }).catch(() => {});
  }, []);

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

  useEffect(() => {
    const a = (user as any)?.avatarUrl as string | undefined;
    if (a) setAvatarUrl(a);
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
      return res.json();
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["user-profile"] });
      setCorrectionField(null);
      toast.success("Demande de correction envoyée !");
    },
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
      setAvatarUrl(j.avatarUrl ?? null);
      queryClient.invalidateQueries({ queryKey: ["user-profile"] });
      toast.success("Photo de profil mise à jour !");
    } catch (e) { toast.error(e instanceof Error ? e.message : "Envoi impossible"); }
    finally { setIsAvatarSaving(false); }
  };
  const handleAvatarRemove = async () => {
    setIsAvatarSaving(true);
    try {
      const res = await fetch("/api/user/avatar", { method: "DELETE" });
      if (!res.ok) throw new Error("Suppression impossible");
      setAvatarUrl(null);
      queryClient.invalidateQueries({ queryKey: ["user-profile"] });
      toast.success("Photo supprimée.");
    } catch (e) { toast.error(e instanceof Error ? e.message : "Suppression impossible"); }
    finally { setIsAvatarSaving(false); }
  };
  const handleIdentitySubmit = async () => {
    if (!idStreet.trim() || !idCity.trim()) { toast.error("Rue et ville requises."); return; }
    if (!idFile && !identity?.identityDocKey) { toast.error("Joignez votre pièce (CNI/CIP/acte de naissance)."); return; }
    setIsIdentitySaving(true);
    try {
      let key = identity?.identityDocKey as string | undefined;
      if (idFile) {
        const fd = new FormData();
        fd.append("file", idFile);
        fd.append("purpose", "identity");
        const up = await fetch("/api/upload", { method: "POST", body: fd });
        const uj = await up.json();
        if (!up.ok) throw new Error(uj.error || "Upload impossible");
        key = uj.key;
      }
      const res = await fetch("/api/user/identity", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ addressStreet: idStreet.trim(), addressCity: idCity.trim(), addressCountry: idCountry.trim() || "Bénin", identityDocType: idDocType, identityDocKey: key }),
      });
      const j = await res.json();
      if (!res.ok) throw new Error(j.error || j.message || "Envoi impossible");
      toast.success("Pièce transmise. Vérification sous 48h.");
      const ref = await fetch("/api/user/identity").then((r) => r.json()).catch(() => null);
      if (ref) setIdentity(ref);
    } catch (e) { toast.error(e instanceof Error ? e.message : "Envoi impossible"); }
    finally { setIsIdentitySaving(false); }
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
      <div className="py-16 flex justify-center">
        <CandidateLoading label="Chargement de votre profil…" />
      </div>
    );
  }

  // Le profil ne s'affiche pas : message explicite + relance, plutôt qu'un
  // formulaire vide qui ferait croire à un compte sans données.
  if (isError || !user) {
    return (
      <div className="space-y-6 max-w-3xl mx-auto py-10">
        <CandidateErrorState
          onRetry={() => {
            void refetch();
          }}
          isRetrying={isFetching}
          title="Impossible de charger votre profil"
          description="Vos informations n'ont pas pu être récupérées. Vérifiez votre connexion internet puis relancez le chargement."
        />
      </div>
    );
  }

  return (
    <div className="space-y-8 max-w-5xl mx-auto">
      {/* En-tête */}
      <Card className="border border-brand-dark/30 bg-brand p-5 text-white shadow-none sm:p-6">
        <div className="flex flex-col items-start gap-4 sm:flex-row sm:items-center sm:gap-6">
          <div className="flex flex-col items-center gap-2">
            <div className="flex h-16 w-16 shrink-0 items-center justify-center overflow-hidden rounded-full bg-white/20 sm:h-20 sm:w-20">
              {avatarUrl ? (
                <img src={avatarUrl} alt="Photo de profil" width={80} height={80} loading="lazy" decoding="async" className="h-full w-full object-cover" />
              ) : (
                <User className="h-8 w-8 sm:h-10 sm:w-10" aria-hidden="true" />
              )}
            </div>
            <label className="cursor-pointer text-xs font-bold text-white/90 underline underline-offset-2 hover:text-white">
              {isAvatarSaving ? "Envoi..." : avatarUrl ? "Changer la photo" : "Ajouter une photo"}
              <input
                type="file"
                accept="image/jpeg,image/png,image/webp"
                className="sr-only"
                disabled={isAvatarSaving}
                onChange={(e) => { const f = e.target.files?.[0] ?? null; e.target.value = ""; void handleAvatarChange(f); }}
              />
            </label>
            {avatarUrl && (
              <button type="button" onClick={() => { void handleAvatarRemove(); }} disabled={isAvatarSaving} className="text-xs font-semibold text-white/70 underline underline-offset-2 hover:text-white">
                Supprimer
              </button>
            )}
          </div>
          <div className="min-w-0">
            <h1 className="break-words text-2xl font-bold sm:text-3xl">{user?.name}</h1>
            <p className="break-all text-sm text-white/90 sm:text-base">{user?.email}</p>
            <Badge className="mt-3 bg-white text-brand-dark hover:bg-white/90 border-none px-3 py-1 font-bold">
              Candidat FSA
            </Badge>
          </div>
        </div>
      </Card>

      {/* Formulaire Informations Personnelles */}
      <Card className="relative overflow-hidden border border-slate-200 bg-white p-5 shadow-none sm:p-8">
        <div className="mb-8 flex flex-col gap-3 border-b pb-4 sm:flex-row sm:items-center sm:justify-between">
          <h3 className="text-xl font-bold text-slate-800 flex items-center gap-2">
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
                  className="bg-brand shadow-lg"
                >
                  <Save className="w-4 h-4 mr-2" /> Enregistrer
                </Button>
              </>
            )}
          </div>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-x-8 gap-y-6">
          <ProfileField
            label="Nom complet"
            value={form.name}
            id="name"
            icon={User}
            isEditing={isEditing}
            onChange={(v: string) => setForm({ ...form, name: v })}
            onCorrection={() => {
              setCorrectionField({ field: "fullName", label: "Nom complet" });
              setCorrectionValue(form.name);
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
            onChange={(v: string) => setForm({ ...form, birthDate: v })}
            onCorrection={() => {
              setCorrectionField({
                field: "birthDate",
                label: "Date de naissance",
              });
              setCorrectionValue(form.birthDate);
            }}
          />
          <ProfileField
            label="Lieu de naissance"
            value={form.birthPlace}
            id="birthPlace"
            icon={MapPin}
            isEditing={isEditing}
            onChange={(v: string) => setForm({ ...form, birthPlace: v })}
            onCorrection={() => {
              setCorrectionField({
                field: "birthPlace",
                label: "Lieu de naissance",
              });
              setCorrectionValue(form.birthPlace);
            }}
          />
        </div>
      </Card>

      <IdentityVerificationCard />

      {/* Code FSA personnel : retrouvable ici si le courriel est perdu */}
      {user?.fsaCode && (
        <Card className="p-6 bg-white shadow-none border border-slate-200">
          <h3 className="text-lg font-bold text-slate-800 mb-1">
            Mon code FSA personnel
          </h3>
          <p className="text-sm text-slate-500 mb-3">
            À saisir à la place de votre e-mail sur la page de connexion. Il est
            personnel : ne le communiquez à personne.
          </p>
          <p
            className="inline-block rounded-xl bg-slate-100 px-4 py-2 font-mono text-base font-semibold text-slate-800 select-all"
            aria-label="Votre code FSA personnel"
          >
            {user.fsaCode}
          </p>
        </Card>
      )}

      {/* Dossier FSA */}
      {!user?.attestations?.length && (
        <Card className="border border-slate-200 bg-white p-5 shadow-none sm:p-8">
          <div className="flex items-center gap-3 mb-6 border-b pb-4">
            <Link2 className="w-6 h-6 text-brand" />
            <h3 className="text-xl font-bold text-slate-800">
              Récupérer mon dossier FSA
            </h3>
          </div>
          <p className="text-sm text-slate-500 mb-4">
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

      {/* Identite : adresse + piece CNI/CIP/Acte */}
      <Card className="border border-slate-200 bg-white p-5 shadow-none sm:p-8">
        <h3 className="text-xl font-bold text-slate-800 flex items-center gap-2">
          <ShieldCheck className="w-6 h-6 text-brand" aria-hidden="true" /> Identite verifiee
        </h3>
        <p className="text-sm text-slate-500 mt-1 mb-4">
          Adresse complete + piece (CNI, CIP ou acte de naissance). Obligatoire pour les epreuves officielles et les attestations. Verification sous 48h.
        </p>
        {identity?.identityStatus === "VERIFIED" ? (
          <p className="rounded-xl bg-emerald-50 border border-emerald-200 p-3 text-sm font-semibold text-emerald-800">
            Identite verifiee. Adresse : {[identity?.addressStreet, identity?.addressCity, identity?.addressCountry].filter(Boolean).join(", ")}.
          </p>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4 max-w-2xl">
            <div className="space-y-2 md:col-span-2">
              <Label htmlFor="id-street">Rue / quartier</Label>
              <Input id="id-street" value={idStreet} onChange={(e) => setIdStreet(e.target.value)} placeholder="Ex : Rue 12, Godomey" className="h-11" />
            </div>
            <div className="space-y-2">
              <Label htmlFor="id-city">Ville / commune</Label>
              <Input id="id-city" value={idCity} onChange={(e) => setIdCity(e.target.value)} placeholder="Ex : Abomey-Calavi" className="h-11" />
            </div>
            <div className="space-y-2">
              <Label htmlFor="id-country">Pays</Label>
              <Input id="id-country" value={idCountry} onChange={(e) => setIdCountry(e.target.value)} className="h-11" />
            </div>
            <div className="space-y-2">
              <Label htmlFor="id-doctype">Type de piece</Label>
              <select id="id-doctype" value={idDocType} onChange={(e) => setIdDocType(e.target.value)} className="h-11 w-full rounded-xl border border-slate-200 bg-white px-3 text-sm font-medium">
                <option value="CNI">CNI - Carte identite nationale</option>
                <option value="CIP">CIP - Certificat Identification Personnelle</option>
                <option value="ACTE_NAISSANCE">Acte de naissance</option>
                <option value="PASSEPORT">Passeport</option>
              </select>
            </div>
            <div className="space-y-2">
              <Label htmlFor="id-file">Piece (PDF/JPG/PNG, max 5 Mo)</Label>
              <Input id="id-file" type="file" accept=".pdf,.jpg,.jpeg,.png,.webp" onChange={(e) => setIdFile(e.target.files?.[0] ?? null)} className="h-11" />
            </div>
            {identity?.identityStatus === "REJECTED" && identity?.identityRejectReason && (
              <p className="md:col-span-2 rounded-xl bg-rose-50 border border-rose-200 p-3 text-sm font-medium text-rose-800">
                Piece refusee : {identity.identityRejectReason}. Deposez une piece lisible.
              </p>
            )}
            <div className="md:col-span-2">
              <Button onClick={handleIdentitySubmit} disabled={isIdentitySaving} className="h-11 bg-brand hover:bg-brand-dark font-bold">
                {isIdentitySaving ? "Envoi..." : "Envoyer pour verification"}
              </Button>
            </div>
          </div>
        )}
      </Card>

      {/* Section Sécurité */}
      <Card className="border border-slate-200 bg-white p-5 shadow-none sm:p-8">
        <div className="mb-8 flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <h3 className="flex items-center gap-2 text-xl font-bold text-slate-800">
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
          <div className="p-4 bg-slate-50 rounded-xl flex items-center gap-4 text-slate-600 border border-slate-100 italic">
            <Lock className="w-5 h-5 text-slate-600" aria-hidden="true" /> Vos accès sont protégés
            de bout en bout.
          </div>
        )}
      </Card>

      {/* Section Mes données (RGPD) : aucun formulaire, aucune case à cocher.
          Chaque contrôle EST l'action : le bouton d'export vaut demande
          d'accès, l'interrupteur vaut consentement ou révocation marketing,
          le lien de suppression pré-remplit la demande (le clic sur
          « Envoyer » dans le formulaire de contact vaut demande). */}
      <Card className="border border-slate-200 bg-white p-5 shadow-none sm:p-8">
        <h3 className="text-xl font-bold text-slate-800 flex items-center gap-2">
          <ShieldCheck className="w-6 h-6 text-brand" aria-hidden="true" /> Mes données
        </h3>
        <p className="text-sm text-slate-500 mt-1 mb-6">
          Exportez vos données, réglez vos communications ou demandez la suppression de votre compte — en un clic, sans formulaire.
        </p>
        <div className="space-y-6 max-w-2xl">
          <div className="flex flex-col sm:flex-row sm:items-center gap-3 justify-between rounded-xl border border-slate-200 bg-slate-50/60 p-4">
            <div>
              <p className="text-sm font-semibold text-slate-800 flex items-center gap-2">
                <Download className="w-4 h-4 text-brand" aria-hidden="true" /> Recevoir une copie de mes données
              </p>
              <p className="text-xs text-slate-500 mt-1">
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

          <div className="flex items-center gap-4 justify-between rounded-xl border border-slate-200 bg-slate-50/60 p-4">
            <div>
              <Label htmlFor="marketing-switch" className="text-sm font-semibold text-slate-800 flex items-center gap-2 cursor-pointer">
                <Megaphone className="w-4 h-4 text-brand" aria-hidden="true" /> Recevoir nos informations
              </Label>
              <p className="text-xs text-slate-500 mt-1">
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

          <div className="flex flex-col sm:flex-row sm:items-center gap-3 justify-between rounded-xl border border-slate-200 bg-slate-50/60 p-4">
            <div>
              <p className="text-sm font-semibold text-slate-800 flex items-center gap-2">
                <Trash2 className="w-4 h-4 text-rose-600" aria-hidden="true" /> Supprimer mon compte
              </p>
              <p className="text-xs text-slate-500 mt-1">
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
  onCorrection,
}: ProfileFieldProps) {
  const displayValue =
    type === "date" && !isEditing ? formatDateFr(value) : value;
  const inputValue =
    type === "date" && isEditing ? parseDateForInput(value) : value;

  return (
    <div className="space-y-1.5 transition-all duration-200">
      <Label
        htmlFor={id}
        className="text-sm font-semibold text-slate-600 flex items-center gap-1.5 ml-1"
      >
        <Icon className="w-3.5 h-3.5" /> {label}
      </Label>
      <div className="flex gap-2 items-center group">
        {type === "date" && isEditing ? (
          <DateInput
            id={id}
            value={value}
            onChange={(e) => onChange(e.target.value)}
            className="h-11 flex-1 bg-white border-brand/30 ring-brand/10 rounded-xl"
          />
        ) : (
          <Input
            id={id}
            type={isEditing ? type : "text"}
            value={isEditing ? inputValue : displayValue}
            placeholder={placeholder}
            onChange={(e) => onChange(e.target.value)}
            disabled={!isEditing}
            className={`h-11 flex-1 transition-colors ${!isEditing ? "bg-slate-50/50 border-transparent text-slate-800 font-medium" : "bg-white border-brand/30 ring-brand/10"}`}
          />
        )}
        {!isEditing && onCorrection && (
          <Button
            variant="ghost"
            size="icon"
            className="w-11 h-11 rounded-lg text-slate-600 hover:text-brand hover:bg-brand/10 opacity-0 group-hover:opacity-100 transition-all"
            onClick={onCorrection}
            title="Signaler une erreur sur ce champ"
          >
            <AlertCircle className="w-5 h-5" />
          </Button>
        )}
      </div>
    </div>
  );
}
