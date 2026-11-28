"use client";

import { useEffect, useState } from "react";
import { Card } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
import {
  Loader2, Plus, Edit, Trash2, Search, GraduationCap, Users, Calendar, Star,
} from "lucide-react";
import Link from "next/link";
import { toast } from "sonner";
import { apiFetch } from "@/lib/api-client";
import { PageHeader } from "@/components/admin/PageHeader";
import { formatDate } from "@/lib/admin/format";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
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

type Formation = {
  id: string;
  name: string;
  category: string;
  description: string | null;
  skills: string[];
  createdAt: string;
  attestationsCount?: number;
};

const ALL_CATEGORIES = "__all__";

export default function AdminFormationsPage() {
  const [formations, setFormations] = useState<Formation[]>([]);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState("");
  const [categoryFilter, setCategoryFilter] = useState("");
  const [deleteId, setDeleteId] = useState<string | null>(null);
  const [isDeleting, setIsDeleting] = useState(false);

  useEffect(() => {
    apiFetch("/api/formations")
      .then((data) => {
        setFormations(Array.isArray(data) ? (data as Formation[]) : []);
        setLoading(false);
      })
      .catch(() => {
        setFormations([]);
        setLoading(false);
      });
  }, []);

  const handleDelete = async () => {
    if (!deleteId) return;
    setIsDeleting(true);
    try {
      await apiFetch(`/api/formations/${deleteId}`, { method: "DELETE" });
      setFormations((prev) => prev.filter((f) => f.id !== deleteId));
      toast.success("Formation supprimée !");
    } catch {
      // Erreur déjà notifiée par apiFetch
    } finally {
      setIsDeleting(false);
      setDeleteId(null);
    }
  };

  // Extraire les catégories uniques
  const categories = Array.from(new Set(formations.map(f => f.category).filter(Boolean)));

  const filteredFormations = formations.filter((f) => {
    const matchSearch = f.name.toLowerCase().includes(search.toLowerCase()) ||
      f.category?.toLowerCase().includes(search.toLowerCase()) ||
      f.skills?.some(s => s.toLowerCase().includes(search.toLowerCase()));
    const matchCategory = !categoryFilter || f.category === categoryFilter;
    return matchSearch && matchCategory;
  });

  return (
    <div className="p-4 md:p-8 max-w-7xl mx-auto space-y-6">
      <div className="space-y-6">
        {/* Navigation Pédagogique */}
        <div className="flex gap-6 border-b border-slate-200 dark:border-slate-700">
          <Link href="/admin/formations" className="pb-3 text-sm font-bold text-brand border-b-2 border-brand flex items-center gap-2">
            <GraduationCap className="w-4 h-4" /> Formations
          </Link>
          <Link href="/admin/exams" className="pb-3 text-sm font-medium text-slate-500 dark:text-slate-400 hover:text-slate-800 flex items-center gap-2">
            Examens
          </Link>
        </div>

        <PageHeader
          title="Formations"
          description="Gérez le catalogue des formations"
          action={
            <Link href="/admin/formations/new" className="w-full sm:w-auto">
              <Button className="gap-2 bg-gradient-to-r from-brand to-brand-dark hover:from-brand-dark hover:to-brand-dark w-full sm:w-auto">
                <Plus className="w-4 h-4" aria-hidden="true" />
                Nouvelle formation
              </Button>
            </Link>
          }
        />

        {/* Statistiques */}
        <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
          <Card className="p-4 bg-white dark:bg-slate-900 shadow-sm border-l-4 border-l-brand">
            <div className="flex items-center justify-between">
              <div>
                <p className="text-sm text-slate-500 dark:text-slate-400">Total</p>
                <p className="text-2xl font-bold text-slate-800 dark:text-slate-100">{formations.length}</p>
              </div>
              <GraduationCap className="w-8 h-8 text-brand opacity-50" />
            </div>
          </Card>
          <Card className="p-4 bg-white dark:bg-slate-900 shadow-sm border-l-4 border-l-brand">
            <div className="flex items-center justify-between">
              <div>
                <p className="text-sm text-slate-500 dark:text-slate-400">Catégories</p>
                <p className="text-2xl font-bold text-slate-800 dark:text-slate-100">{categories.length}</p>
              </div>
              <Star className="w-8 h-8 text-brand opacity-50" />
            </div>
          </Card>
          <Card className="p-4 bg-white dark:bg-slate-900 shadow-sm border-l-4 border-l-brand">
            <div className="flex items-center justify-between">
              <div>
                <p className="text-sm text-slate-500 dark:text-slate-400">Avec attestations</p>
                <p className="text-2xl font-bold text-slate-800 dark:text-slate-100">
                  {formations.filter(f => f.attestationsCount && f.attestationsCount > 0).length}
                </p>
              </div>
              <Users className="w-8 h-8 text-brand opacity-50" />
            </div>
          </Card>
          <Card className="p-4 bg-white dark:bg-slate-900 shadow-sm border-l-4 border-l-brand">
            <div className="flex items-center justify-between">
              <div>
                <p className="text-sm text-slate-500 dark:text-slate-400">Nouvelles (30j)</p>
                <p className="text-2xl font-bold text-slate-800 dark:text-slate-100">
                  {formations.filter(f => {
                    const date = new Date(f.createdAt);
                    const now = new Date();
                    const daysDiff = (now.getTime() - date.getTime()) / (1000 * 60 * 60 * 24);
                    return daysDiff <= 30;
                  }).length}
                </p>
              </div>
              <Calendar className="w-8 h-8 text-brand opacity-50" />
            </div>
          </Card>
        </div>

        {/* Filtres */}
        <Card className="p-4 bg-white dark:bg-slate-900 shadow-sm">
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <div className="relative">
              <Search className="absolute left-3 top-2.5 w-4 h-4 text-slate-400" />
              <Input
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Rechercher par nom, catégorie ou compétence..."
                className="pl-10 h-10"
              />
            </div>
            <div>
              <Select
                value={categoryFilter || ALL_CATEGORIES}
                onValueChange={(v) => setCategoryFilter(v === ALL_CATEGORIES ? "" : v)}
              >
                <SelectTrigger aria-label="Filtrer par catégorie">
                  <SelectValue placeholder="Toutes les catégories" />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value={ALL_CATEGORIES}>Toutes les catégories</SelectItem>
                  {categories.map((cat) => (
                    <SelectItem key={cat} value={cat}>{cat}</SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
          </div>
          {(search || categoryFilter) && (
            <div className="mt-3 flex items-center gap-2">
              <Button
                variant="ghost"
                size="sm"
                onClick={() => {
                  setSearch("");
                  setCategoryFilter("");
                }}
                className="gap-2 text-xs"
              >
                Réinitialiser
              </Button>
              <Badge variant="secondary">{filteredFormations.length} résultat(s)</Badge>
            </div>
          )}
        </Card>

        {/* Grille des formations */}
        {loading ? (
          <Card className="p-6 sm:p-12 bg-white dark:bg-slate-900 shadow-sm">
            <div className="flex flex-col items-center justify-center">
              <Loader2 className="animate-spin w-8 h-8 text-slate-400 mb-3" />
              <p className="text-sm text-slate-500 dark:text-slate-400">Chargement des formations...</p>
            </div>
          </Card>
        ) : filteredFormations.length === 0 ? (
          <Card className="p-6 sm:p-12 bg-white dark:bg-slate-900 shadow-sm">
            <div className="flex flex-col items-center justify-center text-center">
              <GraduationCap className="w-12 h-12 text-slate-300 mb-3" />
              <p className="text-lg font-medium text-slate-600 dark:text-slate-300">Aucune formation trouvée</p>
              <p className="text-sm text-slate-500 dark:text-slate-400 mt-1">Essayez de modifier vos filtres</p>
            </div>
          </Card>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
            {filteredFormations.map((f) => (
              <Card key={f.id} className="bg-white dark:bg-slate-900 shadow-sm hover:shadow-lg transition-all duration-200 overflow-hidden">
                {/* En-tête coloré */}
                <div className="h-2 bg-gradient-to-r from-brand to-brand-dark" />

                <div className="p-5">
                  {/* Badge catégorie */}
                  {f.category && (
                    <Badge variant="secondary" className="mb-3 bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-200">
                      {f.category}
                    </Badge>
                  )}

                  {/* Nom de la formation */}
                  <h3 className="text-lg font-bold text-slate-800 dark:text-slate-100 mb-2 line-clamp-2">{f.name}</h3>

                  {/* Description */}
                  {f.description && (
                    <p className="text-sm text-slate-600 dark:text-slate-300 mb-4 line-clamp-2">{f.description}</p>
                  )}

                  {/* Compétences */}
                  {f.skills && f.skills.length > 0 && (
                    <div className="mb-4">
                      <p className="text-xs text-slate-500 dark:text-slate-400 mb-2">Compétences :</p>
                      <div className="flex flex-wrap gap-1">
                        {f.skills.slice(0, 5).map((skill, idx) => (
                          <Badge key={idx} variant="outline" className="text-xs bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 border-slate-200 dark:border-slate-700">
                            {skill}
                          </Badge>
                        ))}
                        {f.skills.length > 5 && (
                          <Badge variant="outline" className="text-xs">
                            +{f.skills.length - 5}
                          </Badge>
                        )}
                      </div>
                    </div>
                  )}

                  {/* Métadonnées */}
                  <div className="flex items-center gap-4 text-xs text-slate-500 dark:text-slate-400 mb-4">
                    <div className="flex items-center gap-1">
                      <Users className="w-3 h-3" />
                      <span>{f.attestationsCount || 0} attestations</span>
                    </div>
                    <div className="flex items-center gap-1">
                      <Calendar className="w-3 h-3" />
                      <span>{formatDate(f.createdAt)}</span>
                    </div>
                  </div>

                  {/* Actions */}
                  <div className="flex gap-2 pt-3 border-t">
                    <Link href={`/admin/formations/${f.id}/edit`} className="flex-1">
                      <Button variant="outline" size="sm" className="w-full gap-2">
                        <Edit className="w-3 h-3" />
                        Modifier
                      </Button>
                    </Link>
                    <Button
                      variant="outline"
                      size="sm"
                      onClick={() => setDeleteId(f.id)}
                      aria-label={`Supprimer la formation ${f.name}`}
                      className="text-rose-600 hover:text-rose-700 hover:bg-rose-50 dark:hover:bg-rose-950"
                    >
                      <Trash2 className="w-3 h-3" />
                    </Button>
                  </div>
                </div>
              </Card>
            ))}
          </div>
        )}
      </div>

      <AlertDialog open={!!deleteId} onOpenChange={(open) => !open && setDeleteId(null)}>
        <AlertDialogContent className="bg-white dark:bg-slate-900 border-2 border-slate-100 dark:border-slate-800 shadow-2xl">
          <AlertDialogHeader>
            <AlertDialogTitle className="flex items-center gap-2 text-rose-600 font-bold text-xl">
              <Trash2 className="w-6 h-6" />
              Supprimer cette formation ?
            </AlertDialogTitle>
            <AlertDialogDescription className="text-slate-600 dark:text-slate-300 text-base leading-relaxed">
              Vous allez supprimer cette formation du catalogue.
              <span className="block mt-2 font-bold text-rose-600 italic">Attention : Cela ne supprimera pas les attestations déjà délivrées liées à cette formation.</span>
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter className="mt-8 gap-3">
            <AlertDialogCancel
              disabled={isDeleting}
              className="border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:bg-slate-50"
            >
              Annuler
            </AlertDialogCancel>
            <AlertDialogAction
              onClick={(e) => {
                e.preventDefault();
                handleDelete();
              }}
              className="bg-rose-600 hover:bg-rose-700 text-white shadow-lg shadow-rose-200"
              disabled={isDeleting}
            >
              {isDeleting ? (
                <>
                  <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                  Suppression en cours...
                </>
              ) : (
                "Confirmer la suppression"
              )}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}
