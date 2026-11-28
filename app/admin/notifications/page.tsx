"use client";

import React, { useState } from "react";
import { Card } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { 
  Send, 
  Loader2,
  Target,
  Info
} from "lucide-react";
import { useQuery } from "@tanstack/react-query";
import { apiFetch } from "@/lib/api-client";
import { toast } from "sonner";
import { PageHeader } from "@/components/admin/PageHeader";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";

interface FormationOption {
  id: string;
  name: string;
}

export default function AdminNotificationsPage() {
  const [title, setTitle] = useState("");
  const [message, setMessage] = useState("");
  const [formationId, setFormationId] = useState("all");
  const [sendEmail, setSendEmail] = useState(false);
  const [isSending, setIsSending] = useState(false);

  const { data: formations } = useQuery({
    queryKey: ["formations"],
    queryFn: () => apiFetch<FormationOption[]>("/api/formations"),
  });

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!title || !message) {
      toast.error("Veuillez remplir tous les champs");
      return;
    }

    setIsSending(true);
    try {
      const res = await apiFetch<{ message?: string }>("/api/admin/notifications/bulk", {
        method: "POST",
        body: JSON.stringify({
          title,
          message,
          formationId,
          sendEmail
        })
      });

      toast.success(res.message || "Notification envoyée !");
      setTitle("");
      setMessage("");
    } catch (error: unknown) {
      toast.error(error instanceof Error ? error.message : "Erreur lors de l'envoi");
    } finally {
      setIsSending(false);
    }
  };

  return (
    <div className="p-4 md:p-8 max-w-7xl mx-auto space-y-6">
        <PageHeader
          title="Communication groupée"
          description="Envoyez des annonces massives à vos candidats"
        />

        <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
          {/* Main Form */}
          <Card className="lg:col-span-2 p-4 sm:p-8 bg-white dark:bg-slate-900 shadow-xl border-none ring-1 ring-slate-200 dark:ring-slate-800 overflow-hidden relative">
            <div className="absolute top-0 right-0 p-4 opacity-5">
              <Send className="w-32 h-32 text-slate-900 dark:text-slate-100" />
            </div>

            <form onSubmit={handleSubmit} className="space-y-6 relative z-10">
              <div className="space-y-2">
                <Label htmlFor="title" className="text-sm font-bold text-slate-700 dark:text-slate-200">Titre de l'annonce</Label>
                <Input
                  id="title"
                  placeholder="Ex: Ouverture des inscriptions pour la session de Mai"
                  value={title}
                  onChange={(e) => setTitle(e.target.value)}
                  className="h-12 border-slate-200 dark:border-slate-700 focus:ring-red-500"
                />
              </div>

              <div className="space-y-2">
                <Label htmlFor="message" className="text-sm font-bold text-slate-700 dark:text-slate-200">Message</Label>
                <Textarea
                  id="message"
                  placeholder="Rédigez votre message ici..."
                  className="min-h-[200px] border-slate-200 dark:border-slate-700 focus:ring-red-500 resize-none"
                  value={message}
                  onChange={(e) => setMessage(e.target.value)}
                />
                <p className="text-xs text-slate-500 dark:text-slate-400 italic">Ce message apparaîtra sur le tableau de bord de chaque candidat sélectionné.</p>
              </div>

              <div className="pt-4 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 border-t border-slate-100 dark:border-slate-800">
                <div className="flex items-center gap-2">
                   <input 
                    type="checkbox" 
                    id="sendEmail" 
                    checked={sendEmail}
                    onChange={(e) => setSendEmail(e.target.checked)}
                    className="w-4 h-4 text-red-600 rounded border-slate-300 focus:ring-red-500" 
                  />
                  <Label htmlFor="sendEmail" className="text-sm font-medium text-slate-600 dark:text-slate-300 cursor-pointer">
                    Doubler par Email (Confirmation d'inscription)
                  </Label>
                </div>

                <Button 
                  disabled={isSending}
                  className="bg-gradient-to-r from-red-600 to-rose-600 hover:from-red-700 hover:to-rose-700 text-white px-8 h-12 rounded-xl shadow-lg shadow-red-200 transition-all active:scale-95 gap-2"
                >
                  {isSending ? (
                    <Loader2 className="w-5 h-5 animate-spin" />
                  ) : (
                    <Send className="w-5 h-5" />
                  )}
                  Diffuser l'annonce
                </Button>
              </div>
            </form>
          </Card>

          {/* Sidebar / Settings */}
          <div className="space-y-6">
            <Card className="p-6 bg-white dark:bg-slate-900 shadow-lg border-none ring-1 ring-slate-200 dark:ring-slate-800">
              <div className="flex items-center gap-2 mb-4 text-slate-800 dark:text-slate-100 font-bold">
                <Target className="w-5 h-5 text-red-500" />
                Ciblage
              </div>
              
              <div className="space-y-2">
                <Label htmlFor="formation-target" className="text-sm font-bold text-slate-700 dark:text-slate-200">
                  Destinataires
                </Label>
                <Select value={formationId} onValueChange={setFormationId}>
                  <SelectTrigger id="formation-target">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="all">Tous les candidats</SelectItem>
                    {formations?.map((f) => (
                      <SelectItem key={f.id} value={f.id}>
                        {f.name}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
            </Card>

            <Card className="p-6 bg-slate-900 dark:bg-slate-800 border-none shadow-lg text-white">
              <div className="flex items-center gap-2 mb-3 text-amber-400 font-bold">
                <Info className="w-5 h-5" />
                Conseil Admin
              </div>
              <p className="text-xs text-slate-300 leading-relaxed">
                Les notifications groupées sont un outil puissant. Pour un impact maximum :
              </p>
              <ul className="mt-3 space-y-2 text-xs text-slate-400">
                <li className="flex gap-2">
                  <div className="w-1 h-1 rounded-full bg-amber-400 mt-1.5 shrink-0" />
                  Soyez concis et clair dans vos titres.
                </li>
                <li className="flex gap-2">
                  <div className="w-1 h-1 rounded-full bg-amber-400 mt-1.5 shrink-0" />
                  Utilisez l'option email uniquement pour les annonces CRITIQUES.
                </li>
              </ul>
            </Card>
          </div>
        </div>
    </div>
  );
}
