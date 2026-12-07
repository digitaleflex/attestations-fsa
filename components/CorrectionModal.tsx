import React from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Card } from "@/components/ui/card";
import { ShieldAlert } from "lucide-react";

interface CorrectionModalProps {
  field: { field: string, label: string } | null;
  value: string;
  reason: string;
  onValueChange: (v: string) => void;
  onReasonChange: (r: string) => void;
  onClose: () => void;
  onSubmit: () => void;
  isPending: boolean;
}

/**
 * Normalise une valeur existante vers le format exigé par `<input
 * type="date">` (AAAA-MM-JJ) : ISO/horodatage tronqué, ou JJ/MM/AAAA converti.
 * Tout autre contenu rend une chaîne vide plutôt qu'une date invalide.
 */
function toDateInputValue(raw: string): string {
  if (!raw) return "";
  const iso = raw.slice(0, 10);
  if (/^\d{4}-\d{2}-\d{2}$/.test(iso) && !Number.isNaN(new Date(iso).getTime())) {
    return iso;
  }
  const french = raw.match(/^(\d{2})\/(\d{2})\/(\d{4})$/);
  if (french) {
    const [, day, month, year] = french;
    const candidate = `${year}-${month}-${day}`;
    if (!Number.isNaN(new Date(candidate).getTime())) return candidate;
  }
  return "";
}

export function CorrectionModal({
  field,
  value,
  reason,
  onValueChange,
  onReasonChange,
  onClose,
  onSubmit,
  isPending
}: CorrectionModalProps) {
  if (!field) return null;

  const isBirthDate = field.field === "birthDate";

  return (
    <div className="fixed inset-0 bg-slate-950/80 backdrop-blur-md z-50 flex items-center justify-center p-4">
      <Card className="w-full max-w-md p-5 sm:p-8 shadow-md border-none animate-in fade-in zoom-in-95 duration-300 bg-white max-h-[90dvh] overflow-y-auto">
        <div className="flex items-center gap-3 mb-4">
            <div className="w-10 h-10 rounded-full bg-blue-50 flex items-center justify-center">
                <ShieldAlert className="w-5 h-5 text-blue-600" />
            </div>
            <h3 className="text-2xl font-bold text-slate-900 tracking-tight">Demander une correction</h3>
        </div>
        
        <p className="text-sm text-slate-600 leading-relaxed mb-6 bg-slate-50 p-4 rounded-xl border border-slate-100">
          Vous demandez une correction officielle pour le champ : <br/>
          <strong className="text-blue-700 text-base font-bold">{field.label}</strong>
          <br />
          <span className="mt-2 block text-xs text-slate-500">
            Reportez la valeur exacte figurant sur votre pièce d&apos;identité.
            Un administrateur examinera la demande avant toute modification.
          </span>
        </p>

        <div className="space-y-6">
          <div className="space-y-2">
            <Label htmlFor="correction-value" className="ml-1 font-bold text-slate-700">Nouvelle valeur correcte</Label>
            <Input
              id="correction-value"
              type={isBirthDate ? "date" : "text"}
              value={isBirthDate ? toDateInputValue(value) : value}
              onChange={(e) => onValueChange(e.target.value)}
              placeholder={isBirthDate ? undefined : "Saisissez la valeur exacte..."}
              max={isBirthDate ? new Date().toISOString().slice(0, 10) : undefined}
              className="h-12 bg-white border-slate-200 rounded-xl focus-visible:ring-blue-600 font-medium"
            />
          </div>
          <div className="space-y-2">
            <Label htmlFor="correction-reason" className="ml-1 text-sm font-bold text-slate-700">Justification (optionnel)</Label>
            <Input
              id="correction-reason"
              value={reason}
              onChange={(e) => onReasonChange(e.target.value)}
              placeholder="Ex: Faute de frappe lors de l'inscription"
              className="h-12 bg-white border-slate-200 rounded-xl focus-visible:ring-blue-600"
            />
          </div>
        </div>

        <div className="flex flex-col-reverse sm:flex-row gap-3 sm:gap-4 mt-8 sm:mt-10">
          <Button variant="ghost" className="flex-1 h-12 rounded-xl font-bold text-slate-500 hover:bg-slate-100" onClick={onClose}>
            Annuler
          </Button>
          <Button
            className="flex-1 h-12 bg-brand hover:bg-brand-dark rounded-xl font-bold text-white shadow-lg"
            onClick={onSubmit}
            disabled={isPending || !value.trim()}
          >
            {isPending ? "Envoi en cours…" : "Valider"}
          </Button>
        </div>
      </Card>
    </div>
  );
}
