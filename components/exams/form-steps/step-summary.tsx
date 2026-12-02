"use client";

import React from "react";
import { Card } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import {
  Layout,
  ClipboardCheck,
  Save,
  Loader2,
  Laptop2,
  HandMetal
} from "lucide-react";
import { ExamFormData } from "../types";
import {
  APP_TIMEZONE_SHORT,
  formatAppDateTime,
  formatAppLongDate,
  fromAppWallClock,
} from "@/lib/exams/schedule-ui";

type Props = {
  formData: ExamFormData;
  saving: boolean;
  onSave: () => void;
};

export function StepSummary({ formData, saving, onSave }: Props) {
  const formatSeconds = (totalSeconds: number) => {
    const h = Math.floor(totalSeconds / 3600);
    const m = Math.floor((totalSeconds % 3600) / 60);
    const s = totalSeconds % 60;
    return `${h.toString().padStart(2, '0')}:${m.toString().padStart(2, '0')}:${s.toString().padStart(2, '0')}`;
  };

  return (
    <div className="space-y-6">
      <div className="border-l-4 border-brand pl-4 mb-4">
        <h2 className="text-xl font-bold text-slate-800 dark:text-slate-100">Prêt à enregistrer ?</h2>
        <p className="text-slate-500 dark:text-slate-400 text-sm">Vérifiez les informations avant de finaliser.</p>
      </div>
      <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
        <Card className="p-4 bg-slate-50 dark:bg-slate-800 border-slate-100 dark:border-slate-800 space-y-4">
          <h3 className="font-bold text-slate-700 dark:text-slate-200 flex items-center gap-2">
            <Layout className="w-4 h-4" /> Détails
          </h3>
          <div className="space-y-2">
            <div className="text-sm flex items-center gap-2"><span className="text-slate-400">Titre:</span> <span className="font-semibold">{formData.title || "Sans titre"}</span></div>
            <div className="text-sm flex items-center gap-2"><span className="text-slate-400">Statut:</span> <Badge variant="outline" className="text-xs">{formData.status === 'SCHEDULED' ? 'Programmé' : formData.status === 'PUBLISHED' ? 'Publié' : formData.status === 'DRAFT' ? 'Brouillon' : 'Archivé'}</Badge></div>
            {formData.session && <div className="text-sm flex items-center gap-2"><span className="text-slate-400">Session:</span> <span className="font-bold text-slate-800 dark:text-slate-100 italic">{formData.session}</span></div>}
            <div className="text-sm flex items-center gap-2"><span className="text-slate-400">Durée Totale:</span> <Badge variant="secondary" className="bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-200 border-none font-bold">{formatSeconds(formData.duration || 0)}</Badge></div>
            <div className="text-sm flex items-center gap-2">
              <span className="text-slate-400">Seuil de Réussite:</span>
              <span className="font-bold text-brand-dark">{formData.passingScore || 65}%</span>
              <span className="text-xs bg-brand/10 text-brand px-1.5 py-0.5 rounded-lg font-bold border border-brand/20">
                ({((formData.passingScore || 65) * 20) / 100}/20)
              </span>
            </div>
            <div className="flex gap-2 pt-1">
              {formData.randomizeQuestions && <Badge className="bg-amber-100 text-amber-700 hover:bg-amber-100 border-none text-xs font-bold tracking-tight">Aléatoire</Badge>}
              {formData.showResults && <Badge className="bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 hover:bg-slate-100 border-none text-xs font-bold tracking-tight">Résultats</Badge>}
              {formData.internshipEnabled && <Badge className="bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 hover:bg-slate-100 border-none text-xs font-bold tracking-tight">Note de stage /20</Badge>}
              {formData.part1AutoGrade === false && <Badge className="bg-amber-100 text-amber-700 hover:bg-amber-100 border-none text-xs font-bold tracking-tight">Partie 1 manuelle</Badge>}
            </div>
            {/* Rappel en heure Africa/Porto-Novo : la récapitulation est la
                dernière occasion de repérer une heure saisie dans le mauvais
                fuseau, avant l'enregistrement. */}
            {formData.status === "SCHEDULED" && formData.scheduledAt && (
              <dl className="space-y-1.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 p-3 text-sm">
                <div className="flex flex-wrap items-center gap-2">
                  <dt className="text-slate-500 dark:text-slate-400">Ouverture au public</dt>
                  <dd className="font-semibold text-slate-800 dark:text-slate-100">
                    {formData.opensOn
                      ? `${formatAppLongDate(
                          fromAppWallClock(`${formData.opensOn}T00:00`),
                        )} à minuit`
                      : "Non renseignée"}
                  </dd>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <dt className="text-slate-500 dark:text-slate-400">Début de l&apos;épreuve</dt>
                  <dd className="font-semibold text-slate-800 dark:text-slate-100">
                    {formatAppDateTime(fromAppWallClock(formData.scheduledAt))}
                  </dd>
                </div>
                <p className="text-xs font-bold text-slate-400">
                  Heure de {APP_TIMEZONE_SHORT} — les candidats voient la même
                </p>
              </dl>
            )}
          </div>
        </Card>
        <Card className="p-4 bg-slate-50 dark:bg-slate-800 border-slate-200 dark:border-slate-700 space-y-4">
          <h3 className="font-bold text-slate-800 dark:text-slate-100 flex items-center gap-2">
            <ClipboardCheck className="w-4 h-4" /> Structure
          </h3>
          <div className="space-y-3">
            {formData.parts.map((p, i) => (
              <div key={i} className="flex items-center justify-between text-xs">
                <span className="font-medium text-slate-600 dark:text-slate-300">{p.title}</span>
                <div className="flex gap-2">
                  {p.type === 'CASE_STUDY' && (
                    <Badge variant="outline" className={`px-1 h-5 text-xs ${p.mode === 'physical' ? 'bg-amber-50 dark:bg-amber-950 text-amber-700' : 'bg-blue-50 text-blue-700'}`}>
                      {p.mode === 'physical' ? <HandMetal className="w-2.5 h-2.5 mr-1" /> : <Laptop2 className="w-2.5 h-2.5 mr-1" />}
                      {p.mode === 'physical' ? 'Papier' : 'Digital'}
                    </Badge>
                  )}
                  <Badge variant="outline" className="bg-white dark:bg-slate-900 px-1 h-5 text-xs">{p.questions.length} Qs</Badge>
                  <Badge variant="outline" className="bg-white dark:bg-slate-900 px-1 h-5 text-xs">{p.duration} Min</Badge>
                  <Badge variant="secondary" className="bg-brand/10 text-brand-dark border-none font-bold px-1 h-5 text-xs">{p.points} Pts</Badge>
                </div>
              </div>
            ))}
          </div>
        </Card>
      </div>
      <div className="pt-4 flex justify-center">
        <Button onClick={onSave} disabled={saving} size="lg" className="h-14 px-12 gap-3 text-lg font-bold shadow-xl hover:shadow-primary/20 transition-all">
          {saving ? <Loader2 className="animate-spin w-5 h-5" /> : <Save className="w-5 h-5" />}
          Enregistrer l&apos;examen
        </Button>
      </div>
    </div>
  );
}
