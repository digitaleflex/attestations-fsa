"use client";

import { useState, useEffect } from "react";
import { Card } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
import { Label } from "@/components/ui/label";
import { PageHeader } from "@/components/admin/PageHeader";
import {
  Loader2,
  Save,
  Building2,
  UserCircle,
  Target,
  Mail,
  PenLine,
  Image as ImageIcon,
  Eye,
  AlertCircle,
  HelpCircle,
  Bell
} from "lucide-react";
import Image from "next/image";
import { toast } from "sonner";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import OfficialDocument from "@/components/OfficialDocument";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { cn } from "@/lib/utils";
import { usePushNotifications } from "@/hooks/use-push-notifications";

type Settings = {
  id: string;
  institutionName: string;
  institutionLogo: string | null;
  instructorName: string;
  instructorTitle: string;
  location: string;
  signatureUrl: string | null;
  supportEmail: string;
  replyTo: string | null;
  targetInscriptions: number;
  targetAttestations: number;
  targetValidations: number;
};

const DIRTY_FIELDS: (keyof Omit<Settings, "id">)[] = [
  "institutionName",
  "institutionLogo",
  "instructorName",
  "instructorTitle",
  "location",
  "signatureUrl",
  "supportEmail",
  "replyTo",
  "targetInscriptions",
  "targetAttestations",
  "targetValidations",
];

function normalizeSettingValue(value: unknown): string | number {
  if (value === null || value === undefined) return "";
  if (typeof value === "number") return Number.isFinite(value) ? value : 0;
  return String(value);
}

export default function SettingsPage() {
  const queryClient = useQueryClient();
  const push = usePushNotifications();
  const [formData, setFormData] = useState<Partial<Settings>>({});
  const [isSaving, setIsSaving] = useState(false);
  const [showConfirm, setShowConfirm] = useState(false);
  const [showPreview, setShowPreview] = useState(false);

  // 1. Fetch current settings
  const { data: settings, isLoading } = useQuery<Settings>({
    queryKey: ["admin-settings"],
    queryFn: async () => {
      const res = await fetch("/api/admin/settings");
      if (!res.ok) throw new Error("Erreur de récupération");
      return res.json();
    }
  });

  // 2. Map data to form state when loaded
  useEffect(() => {
    if (settings) {
      setFormData(settings);
    }
  }, [settings]);

  // Badge "Synchronisé" branché sur l'état réel : tant qu'un champ diffère
  // de la valeur serveur, on affiche "non enregistré".
  const isDirty =
    settings != null &&
    DIRTY_FIELDS.some(
      (field) =>
        normalizeSettingValue(formData[field]) !==
        normalizeSettingValue(settings[field]),
    );

  // 3. Update mutations
  const updateMutation = useMutation({
    mutationFn: async (updatedData: Partial<Settings>) => {
      const res = await fetch("/api/admin/settings", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ id: settings?.id, ...updatedData })
      });
      if (!res.ok) throw new Error("Erreur");
      return res.json();
    },
    onSuccess: () => {
      toast.success("Paramètres institutionnels enregistrés");
      queryClient.invalidateQueries({ queryKey: ["admin-settings"] });
    },
    onError: () => {
      toast.error("Échec de la mise à jour");
    }
  });

  const handleSave = async (e: React.SyntheticEvent) => {
    e.preventDefault();
    setIsSaving(true);
    try {
        await updateMutation.mutateAsync(formData);
    } finally {
        setIsSaving(false);
    }
  };

  const handleChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const { name, value, type } = e.target;
    setFormData(prev => ({
      ...prev,
      // Nombres : clamp à 0 minimum (pas de cible négative), jamais NaN.
      [name]: type === 'number' ? Math.max(0, parseInt(value) || 0) : value
    }));
  };

  if (isLoading) return (
    <div role="status" className="py-24 flex flex-col items-center justify-center gap-4 text-primary">
        <Loader2 className="animate-spin w-12 h-12" />
        <p className="font-bold animate-pulse">Chargement des paramètres...</p>
    </div>
  );

  return (
    <div className="p-4 md:p-6 max-w-6xl mx-auto space-y-8 pb-24">

      <PageHeader
        title="Configuration générale"
        description="Gérez l'identité visuelle et les objectifs de performance."
        action={
          <div className="flex flex-wrap gap-3">
            <Button
              type="button"
              onClick={() => setShowPreview(!showPreview)}
              variant="outline"
              aria-pressed={showPreview}
              className={cn("gap-2", showPreview && "bg-brand/10 text-brand-dark border-brand/20")}
            >
              <Eye className="w-4 h-4" />
              Aperçu du certificat
            </Button>
            <Button type="button" onClick={() => setShowConfirm(true)} disabled={isSaving} className="gap-2">
              {isSaving ? <Loader2 className="animate-spin w-4 h-4" /> : <Save className="w-4 h-4" />}
              Enregistrer
            </Button>
          </div>
        }
      />

      {/* Notifications push (Web Push) */}
      <Card className="p-6 border border-slate-200 dark:border-slate-700 shadow-none rounded-xl flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h2 className="text-lg font-bold text-slate-900 dark:text-slate-100">Notifications push</h2>
          <p className="text-sm text-slate-500 dark:text-slate-400">
            Activez les notifications push dans ce navigateur (admins).
          </p>
        </div>
        <Button
          type="button"
          onClick={() => push.subscribe()}
          disabled={push.loading || !push.isSupported}
         
        >
          <Bell className="w-4 h-4" />
          {push.loading ? "Activation..." : push.isSubscribed ? "Activées" : "Activer les notifications push"}
        </Button>
      </Card>

      {/* Aperçu du certificat — mêmes champs que le document réel */}
      {showPreview && (
        <Card className="p-6 sm:p-10 border border-slate-200 dark:border-slate-700 shadow-none rounded-xl bg-white dark:bg-slate-900 overflow-hidden">
                <div className="flex flex-col items-center">
                    <div className="w-full flex items-center justify-between mb-8 px-4">
                        <span className="text-xs font-bold text-slate-500 dark:text-slate-400">Aperçu du certificat — exemple sans valeur probante</span>
                        <span className="text-xs font-bold text-slate-500 dark:text-slate-400">Temps réel</span>
                    </div>

                    <div className="w-full max-w-3xl rounded-xl overflow-hidden border border-slate-200 dark:border-slate-700">
                        <OfficialDocument
                            data={{
                                code: "FSA-2026-M01-00000-XXXXX",
                                fullName: "Aïcha Diallo (EXEMPLE)",
                                formationName: "Pisciculture intensive (exemple)",
                                type: "CERTIFICATION",
                                startDate: new Date().toISOString(),
                                endDate: new Date().toISOString(),
                                score: 82,
                                status: "VALIDATED",
                                issuedAt: new Date().toISOString(),
                            }}
                            hideStepper={true}
                        />
                    </div>
                    <p className="mt-4 max-w-2xl text-center text-xs font-medium leading-relaxed text-slate-500 dark:text-slate-400">
                        Aperçu fidèle : même modèle que les documents délivrés (exemple sans valeur probante).
                        Écart connu : la dénomination, le logo, le signataire et le lieu paramétrés ci-dessus ne sont pas
                        encore repris par ce modèle (logo figé) — ni par le PDF probant, qui reprend code, titulaire,
                        formation, mention, score, dates et sceau (+ QR). Branchement prévu à l'étape suivante.
                    </p>
                </div>
            </Card>
      )}

      <form className="grid gap-10 lg:grid-cols-2" onSubmit={handleSave}>

        {/* Section 1 : Identité & Contact */}
        <Card className="p-6 sm:p-10 border border-slate-200 dark:border-slate-700 shadow-none bg-white dark:bg-slate-900 rounded-xl space-y-8">

            <div className="flex items-center gap-4 pb-6 border-b border-slate-200 dark:border-slate-700">
               <div className="p-3 bg-brand rounded-xl">
                  <Building2 className="w-6 h-6 text-white" />
               </div>
               <div>
                  <h3 className="font-bold text-slate-900 dark:text-slate-100 text-lg">Identité Institutionnelle</h3>
                  <p className="text-slate-500 dark:text-slate-400 text-xs font-medium">Logos et dénominations légales.</p>
               </div>
            </div>

            <div className="space-y-6">
                <div className="space-y-3">
                    <Label htmlFor="institutionName" className="flex items-center gap-2 text-xs font-semibold text-slate-600 dark:text-slate-300">
                        Dénomination de l'établissement
                        <HelpCircle className="h-3 w-3 text-slate-400" aria-hidden="true" />
                    </Label>
                    <Input
                      id="institutionName"
                      name="institutionName"
                      value={formData.institutionName || ""}
                      onChange={handleChange}
                      className="bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 focus:ring-2 focus:ring-brand/20 h-14 rounded-xl text-slate-800 dark:text-slate-100 font-bold px-6 transition-all shadow-none"
                    />
                </div>

                <div className="grid md:grid-cols-2 gap-4">
                    <div className="space-y-3">
                        <Label htmlFor="supportEmail" className="flex items-center gap-2 text-xs font-semibold text-slate-600 dark:text-slate-300">Email Support</Label>
                        <div className="relative">
                            <Mail className="absolute left-4 top-4.5 w-5 h-5 text-slate-300" />
                            <Input
                              id="supportEmail"
                              name="supportEmail"
                              type="email"
                              value={formData.supportEmail || ""}
                              onChange={handleChange}
                              className="pl-12 bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 h-14 rounded-xl font-medium"
                            />
                        </div>
                    </div>
                    <div className="space-y-3">
                        <Label htmlFor="institutionLogo" className="flex items-center gap-2 text-xs font-semibold text-slate-600 dark:text-slate-300">Logo (Ratio 1:1 suggéré)</Label>
                        <div className="flex gap-4">
                            <Input
                            id="institutionLogo"
                            name="institutionLogo"
                            value={formData.institutionLogo || ""}
                            onChange={handleChange}
                            placeholder="URL..."
                            className="bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 h-14 rounded-xl font-medium px-5 flex-1"
                            />
                            {formData.institutionLogo && (
                                <div className="w-14 h-14 rounded-xl bg-white dark:bg-slate-800 flex items-center justify-center p-1 border border-slate-200 dark:border-slate-700 flex-shrink-0 relative">
                                    <Image 
                                      src={formData.institutionLogo} 
                                      alt="Logo" 
                                      fill
                                      className="object-contain p-1" 
                                    />
                                </div>
                            )}
                        </div>
                    </div>
                </div>
                <div className="grid md:grid-cols-2 gap-4">
                    <div className="space-y-3">
                        <Label htmlFor="replyTo" className="flex items-center gap-2 text-xs font-semibold text-slate-600 dark:text-slate-300">Email de réponse (Reply-To)</Label>
                        <div className="relative">
                            <Mail className="absolute left-4 top-4.5 w-5 h-5 text-slate-300" />
                            <Input
                              id="replyTo"
                              name="replyTo"
                              type="email"
                              value={formData.replyTo || ""}
                              onChange={handleChange}
                              placeholder="reponse@fermestandre.com"
                              className="pl-12 bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 h-14 rounded-xl font-medium"
                            />
                        </div>
                    </div>
                    <div className="space-y-3">
                        <Label htmlFor="location" className="flex items-center gap-2 text-xs font-semibold text-slate-600 dark:text-slate-300">Lieu (certificats)</Label>
                        <Input
                          id="location"
                          name="location"
                          value={formData.location || ""}
                          onChange={handleChange}
                          placeholder="Abomey-Calavi"
                          className="bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 h-14 rounded-xl font-medium px-5"
                        />
                    </div>
                </div>
            </div>
        </Card>

        {/* Section 2 : Autorité de Signature */}
        <Card className="p-6 sm:p-10 border border-slate-200 dark:border-slate-700 shadow-none bg-white dark:bg-slate-900 rounded-xl space-y-8">

            <div className="flex items-center gap-4 pb-6 border-b border-slate-200 dark:border-slate-700">
               <div className="p-3 bg-brand rounded-xl">
                  <UserCircle className="w-6 h-6 text-white" />
               </div>
               <div>
                  <h3 className="font-bold text-slate-900 dark:text-slate-100 text-lg">Direction Technique</h3>
                  <p className="text-slate-500 dark:text-slate-400 text-xs font-medium">Validations du signataire officiel.</p>
               </div>
            </div>

            <div className="space-y-6">
                <div className="space-y-3">
                    <Label htmlFor="instructorName" className="flex items-center gap-2 text-xs font-semibold text-slate-600 dark:text-slate-300">Nom du Responsable</Label>
                    <Input
                      id="instructorName"
                      name="instructorName"
                      value={formData.instructorName || ""}
                      onChange={handleChange}
                      className="bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 h-14 rounded-xl text-slate-800 dark:text-slate-100 font-bold px-6"
                    />
                </div>

                <div className="space-y-3">
                    <Label htmlFor="instructorTitle" className="flex items-center gap-2 text-xs font-semibold text-slate-600 dark:text-slate-300">Titre Officiel</Label>
                    <Input
                      id="instructorTitle"
                      name="instructorTitle"
                      value={formData.instructorTitle || ""}
                      onChange={handleChange}
                      className="bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 h-14 rounded-xl font-medium px-6"
                    />
                </div>

                <div className="space-y-4 pt-2">
                    <Label htmlFor="signatureUrl" className="flex items-center gap-2 text-xs font-semibold text-slate-600 dark:text-slate-300">
                        Signature (PNG Transparent)
                        <PenLine className="h-3.5 w-3.5 text-brand" aria-hidden="true" />
                    </Label>
                    <Input
                        id="signatureUrl"
                        name="signatureUrl"
                        value={formData.signatureUrl || ""}
                        onChange={handleChange}
                        placeholder="Lien vers la signature..."
                        className="bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 h-14 rounded-xl px-6"
                    />
                    {formData.signatureUrl && (
                        <div className="mt-4 p-6 bg-white dark:bg-slate-800 border border-dashed border-slate-300 dark:border-slate-600 rounded-xl flex items-center justify-center min-h-[120px]">
                             <Image 
                               src={formData.signatureUrl} 
                               alt="Signature Preview" 
                               width={300}
                               height={100}
                               className="max-h-24 object-contain filter contrast-125" 
                             />
                        </div>
                    )}
                </div>
            </div>
        </Card>

        {/* Section 3 : Objectifs de pilotage (KPI) */}
        <Card className="p-6 sm:p-10 border border-slate-700 shadow-none bg-slate-900 rounded-xl lg:col-span-2 space-y-10">

            <div className="flex flex-col md:flex-row md:items-center justify-between gap-6">
                <div className="flex items-center gap-4">
                    <div className="w-12 h-12 rounded-xl bg-amber-500/10 border border-amber-500/20 flex items-center justify-center">
                        <Target className="w-6 h-6 text-amber-500" />
                    </div>
                    <div>
                        <h3 className="font-bold text-white text-xl tracking-tight">Objectifs de pilotage</h3>
                        <p className="mt-1 text-xs font-bold text-slate-400">Indicateurs clés (KPI)</p>
                    </div>
                </div>
                <Badge className={cn("font-mono px-6 h-10 rounded-full", isDirty ? "bg-amber-500/10 hover:bg-amber-500/20 text-amber-400 border-amber-500/20" : "bg-emerald-500/10 hover:bg-emerald-500/20 text-emerald-400 border-emerald-500/20")}>{isDirty ? "Non enregistré" : "Synchronisé"}</Badge>
            </div>

            <div className="grid md:grid-cols-3 gap-6">
                <div className="space-y-4">
                    <Label htmlFor="targetInscriptions" className="block text-xs font-semibold text-slate-200">Inscriptions</Label>
                    <Input
                        id="targetInscriptions"
                        name="targetInscriptions"
                        type="number"
                        min={0}
                        value={formData.targetInscriptions || 0}
                        onChange={handleChange}
                        className="bg-white/5 border-white/10 h-20 text-4xl font-bold text-amber-500 rounded-xl text-center focus:ring-2 focus:ring-amber-500/30 focus:border-amber-500/40 transition-all tabular-nums"
                    />
                </div>

                <div className="space-y-4">
                    <Label htmlFor="targetAttestations" className="block text-xs font-semibold text-slate-200">Attestations</Label>
                    <Input
                        id="targetAttestations"
                        name="targetAttestations"
                        type="number"
                        min={0}
                        value={formData.targetAttestations || 0}
                        onChange={handleChange}
                        className="bg-white/5 border-white/10 h-20 text-4xl font-bold text-brand-light rounded-xl text-center focus:ring-2 focus:ring-brand/30 focus:border-brand/40 transition-all tabular-nums"
                    />
                </div>

                <div className="space-y-4">
                    <Label htmlFor="targetValidations" className="block text-xs font-semibold text-slate-200">Validations</Label>
                    <Input
                        id="targetValidations"
                        name="targetValidations"
                        type="number"
                        min={0}
                        value={formData.targetValidations || 0}
                        onChange={handleChange}
                        className="bg-white/5 border-white/10 h-20 text-4xl font-bold text-brand-light rounded-xl text-center focus:ring-2 focus:ring-brand/30 focus:border-brand/40 transition-all tabular-nums"
                    />
                </div>
            </div>

            <div className="pt-6 border-t border-white/10 flex items-center gap-3 px-2">
                <AlertCircle className="w-5 h-5 flex-shrink-0 text-slate-400" />
                <span className="text-xs font-medium leading-relaxed text-slate-400">Ces valeurs servent de référentiel pour calculer les taux de réussite et de conversion affichés sur le tableau de bord administrateur.</span>
            </div>
        </Card>
      </form>

      {/* Confirmation avant enregistrement */}
      <AlertDialog open={showConfirm} onOpenChange={setShowConfirm}>
        <AlertDialogContent className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 shadow-xl rounded-xl max-w-[500px] p-0 overflow-hidden">
          <div className="p-6 sm:p-10 flex flex-col items-center border-b border-slate-200 dark:border-slate-700">
             <div className="w-14 h-14 bg-brand/10 rounded-xl flex items-center justify-center mb-5">
                <Save className="w-7 h-7 text-brand" />
             </div>
             <AlertDialogTitle className="text-2xl font-bold tracking-tight text-center">
                Enregistrer les paramètres
             </AlertDialogTitle>
          </div>

          <div className="p-6 sm:p-10 space-y-8">
            <AlertDialogDescription className="text-slate-500 dark:text-slate-400 font-medium text-sm text-center leading-relaxed">
                Appliquer ces paramètres modifiera l'identité visuelle de <span className="text-slate-900 dark:text-slate-100 font-bold">tous les futurs documents</span>.
            </AlertDialogDescription>

            <div className="flex gap-4">
                <AlertDialogCancel className="flex-1 h-12 rounded-xl border border-slate-200 bg-white hover:bg-slate-50 text-slate-600 dark:bg-slate-800 dark:hover:bg-slate-700 dark:text-slate-300 dark:border-slate-700 font-bold transition-all">Annuler</AlertDialogCancel>
                <AlertDialogAction
                    onClick={(e) => {
                        e.preventDefault();
                        setShowConfirm(false);
                        void handleSave(e);
                    }}
                    className="flex-1 h-12 rounded-xl font-bold gap-2 transition-all"
                    disabled={isSaving}
                >
                    {isSaving ? <Loader2 className="w-5 h-5 animate-spin" /> : "Confirmer"}
                </AlertDialogAction>
            </div>
          </div>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}
