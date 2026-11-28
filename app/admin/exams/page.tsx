"use client";

import React, { useEffect, useState } from "react";
import { Card } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
import { Skeleton } from "@/components/ui/skeleton";
import { ExamsGridSkeleton } from "@/components/admin/exams/ExamsGridSkeleton";
import {
  Loader2,
  Plus,
  Edit,
  Trash2,
  ClipboardCheck,
  Calendar,
  Clock,
  MoreVertical,
  CheckCircle2,
  Users,
  Search,
  LayoutGrid,
  List,
  History as HistoryIcon,
  TrendingUp,
  FileText,
  ChevronRight,
  LucideIcon
} from "lucide-react";
import Link from "next/link";
import { toast } from "sonner";
import { PageHeader } from "@/components/admin/PageHeader";
import { getStatusMeta, STATUS_TONE_CLASSES, type StatusTone } from "@/lib/admin/status";
import { apiFetch } from "@/lib/api-client";
import { formatAppDate } from "@/lib/exams/schedule-ui";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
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

type Exam = {
  id: string;
  title: string;
  status: 'DRAFT' | 'PUBLISHED' | 'SCHEDULED' | 'ARCHIVED';
  scheduledAt: string | null;
  totalPoints: number;
  createdAt: string;
  session: string | null;
  _count: {
    sessions: number;
  };
  type: 'OFFICIAL' | 'MOCK';
};

const STATUS_ICONS: Record<Exam["status"], LucideIcon> = {
  DRAFT: Edit,
  PUBLISHED: CheckCircle2,
  SCHEDULED: Calendar,
  ARCHIVED: HistoryIcon,
};

const STATUS_DOTS: Record<StatusTone, string> = {
  success: "bg-emerald-500",
  warning: "bg-amber-500",
  danger: "bg-rose-500",
  info: "bg-blue-500",
  neutral: "bg-slate-300 dark:bg-slate-600",
};

export default function AdminExamsPage() {
  const [exams, setExams] = useState<Exam[]>([]);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState("");
  const [deleteId, setDeleteId] = useState<string | null>(null);
  const [isDeleting, setIsDeleting] = useState(false);
  const [view, setView] = useState<'grid' | 'list'>('grid');

  useEffect(() => {
    fetchExams();
  }, []);

  const fetchExams = async () => {
    try {
      const data = await apiFetch<Exam[]>("/api/exams", {}, false);
      setExams(Array.isArray(data) ? data : []);
      setLoading(false);
    } catch {
      setLoading(false);
    }
  };

  const handleDelete = async () => {
    if (!deleteId) return;
    setIsDeleting(true);
    try {
      await apiFetch(`/api/exams/${deleteId}`, { method: "DELETE" }, false);
      setExams((prev) => prev.filter((e) => e.id !== deleteId));
      toast.success("Examen supprimé !");
    } catch (err: unknown) {
      const error = err as Error;
      toast.error(error.message || "Erreur inconnue");
    } finally {
      setIsDeleting(false);
      setDeleteId(null);
    }
  };

  const statusConfig = (status: Exam["status"]) => {
    const meta = getStatusMeta("exam", status);
    return {
      label: meta.label,
      color: STATUS_TONE_CLASSES[meta.tone],
      icon: STATUS_ICONS[status] ?? Edit,
      dot: STATUS_DOTS[meta.tone],
    };
  };

  const filteredExams = exams.filter((e) =>
    e.title.toLowerCase().includes(search.toLowerCase())
  );

  if (loading) {
    return (
      <div className="p-4 md:p-8 max-w-7xl mx-auto space-y-6" role="status" aria-label="Chargement des examens">
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-6">
          <div className="space-y-2">
            <Skeleton className="h-8 w-64" />
            <Skeleton className="h-4 w-80" />
          </div>
          <Skeleton className="h-11 w-40 rounded-2xl" />
        </div>
        <ExamsGridSkeleton />
        <span className="sr-only">Chargement des examens...</span>
      </div>
    );
  }

  return (
    <div className="p-4 md:p-8 max-w-7xl mx-auto space-y-6">
      <PageHeader
        title="Gestion des examens"
        description="Créez, planifiez et suivez les épreuves académiques"
        action={
          <Link href="/admin/exams/new">
            <Button className="gap-2 bg-brand hover:bg-brand-dark text-white font-bold px-6 rounded-xl">
              <Plus className="w-5 h-5" aria-hidden="true" />
              Nouvel examen
            </Button>
          </Link>
        }
      />
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-3 w-full md:w-auto">
          <div className="relative group flex-1 min-w-0 md:flex-none">
            <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-slate-400 group-focus-within:text-brand transition-colors" />
            <Input
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Rechercher une épreuve..."
                className="pl-10 w-full md:w-80 bg-white dark:bg-slate-900 border-slate-200 dark:border-slate-700 focus:ring-brand transition-all rounded-xl"
            />
          </div>
          <div className="flex items-center gap-1 bg-white dark:bg-slate-900 p-1 rounded-xl border border-slate-200 dark:border-slate-700 shadow-sm">
            <Button
                variant={view === 'grid' ? 'default' : 'ghost'}
                size="sm"
                onClick={() => setView('grid')}
                className={`rounded-lg h-9 px-3 ${view === 'grid' ? 'bg-brand shadow-brand/20' : 'text-slate-400'}`}
            >
                <LayoutGrid className="w-4 h-4 mr-2" />
                Grille
            </Button>
            <Button
                variant={view === 'list' ? 'default' : 'ghost'}
                size="sm"
                onClick={() => setView('list')}
                className={`rounded-lg h-9 px-3 ${view === 'list' ? 'bg-brand shadow-brand/20' : 'text-slate-400'}`}
            >
                <List className="w-4 h-4 mr-2" />
                Liste
            </Button>
          </div>

        </div>
      </div>

      {filteredExams.length === 0 ? (
        <div className="flex flex-col items-center justify-center py-20 bg-white dark:bg-slate-900 rounded-2xl border border-slate-100 dark:border-slate-800 shadow-sm">
          <div className="w-16 h-16 bg-slate-50 dark:bg-slate-800 rounded-full flex items-center justify-center mb-4">
              <FileText className="w-8 h-8 text-slate-300" />
          </div>
          <p className="text-slate-800 dark:text-slate-100 font-bold text-lg">{search ? "Aucun résultat trouvé" : "Aucun examen disponible"}</p>
          <p className="text-slate-400 text-sm mt-1">Commencez par créer votre première épreuve d&apos;évaluation.</p>
        </div>
      ) : (
        view === 'grid' ? (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-8">
          {filteredExams.map((exam) => {
            const config = statusConfig(exam.status);
            const StatusIcon = config.icon;

            return (
              <Card key={exam.id} className="group relative bg-white dark:bg-slate-900 border border-slate-100 dark:border-slate-800 hover:border-brand/30 rounded-2xl overflow-hidden transition-all duration-300 hover:shadow-2xl hover:shadow-brand/10 hover:-translate-y-1">
                <div className={`h-1.5 w-full ${config.dot}`} />

                <div className="p-8 flex flex-col h-full">
                    <div className="flex items-start justify-between mb-6">
                        <div className={`p-4 rounded-2xl ${config.color} border shadow-sm`}>
                            <StatusIcon className="w-6 h-6" />
                        </div>
                        <DropdownMenu>
                            <DropdownMenuTrigger asChild>
                            <Button variant="ghost" size="sm" aria-label={`Actions pour ${exam.title}`} className="h-10 w-10 p-0 rounded-full hover:bg-slate-50 dark:hover:bg-slate-800">
                                <MoreVertical className="w-5 h-5 text-slate-400" />
                            </Button>
                            </DropdownMenuTrigger>
                            <DropdownMenuContent align="end" className="w-56 p-2 rounded-2xl bg-white dark:bg-slate-900 border-slate-100 dark:border-slate-800 shadow-2xl">
                                <DropdownMenuItem asChild className="rounded-xl focus:bg-slate-50 transition-colors">
                                    <Link href={`/admin/exams/${exam.id}/edit`} className="flex items-center gap-3 font-bold text-slate-700 dark:text-slate-200 py-2.5">
                                        <Edit className="w-4 h-4 text-slate-400" />
                                        Éditer
                                    </Link>
                                </DropdownMenuItem>
                                <DropdownMenuItem asChild className="rounded-xl focus:bg-slate-50 transition-colors">
                                    <Link href={`/admin/submissions?examId=${exam.id}`} className="flex items-center gap-3 font-bold text-slate-700 dark:text-slate-200 py-2.5">
                                        <TrendingUp className="w-4 h-4 text-brand" />
                                        Résultats
                                    </Link>
                                </DropdownMenuItem>
                                <div className="h-px bg-slate-100 my-2" />
                                <DropdownMenuItem
                                    onClick={() => setDeleteId(exam.id)}
                                    className="rounded-xl focus:bg-rose-50 text-rose-600 focus:text-rose-700 font-bold py-2.5 flex items-center gap-3"
                                >
                                    <Trash2 className="w-4 h-4" />
                                    Supprimer
                                </DropdownMenuItem>
                            </DropdownMenuContent>
                        </DropdownMenu>
                    </div>

                    <div className="space-y-2 mb-6">
                        <div className="flex items-center gap-2">
                            <Badge variant="outline" className={`h-2 w-2 rounded-full p-0 border-none ${config.dot} animate-pulse`} />
                            <span className="text-xs uppercase font-bold tracking-widest text-slate-400">{config.label}</span>
                        </div>
                        <h3 className="text-xl font-bold text-slate-900 dark:text-slate-100 leading-tight group-hover:text-brand transition-colors min-h-[3rem] line-clamp-2">
                            {exam.title}
                        </h3>
                        {exam.session && (
                          <div className="flex items-center gap-1 mt-1">
                             <Badge variant="outline" className="bg-slate-900 text-white border-none rounded-md px-2 py-0 text-xs font-bold">{exam.session}</Badge>
                             <Badge variant="outline" className={`${exam.type === 'MOCK' ? 'bg-blue-100 text-blue-700 border-blue-200' : 'bg-amber-100 text-amber-700 border-amber-200'} rounded-md px-2 py-0 text-xs font-bold uppercase`}>
                               {exam.type === 'MOCK' ? 'Blanc' : 'Officiel'}
                             </Badge>
                          </div>
                        )}
                    </div>

                    <div className="grid grid-cols-2 gap-4 mb-8 pt-4 border-t border-slate-50 dark:border-slate-800">
                        <div className="space-y-1">
                            <p className="text-xs font-bold text-slate-400 uppercase tracking-widest flex items-center gap-1.5">
                                <Users className="w-3 h-3" />
                                Candidats
                            </p>
                            <p className="text-lg font-bold text-slate-800 dark:text-slate-100">{exam._count.sessions}</p>
                        </div>
                        <div className="space-y-1">
                            <p className="text-xs font-bold text-slate-400 uppercase tracking-widest flex items-center gap-1.5">
                                <ClipboardCheck className="w-3 h-3" />
                                Score Max
                            </p>
                            <p className="text-lg font-bold text-slate-800 dark:text-slate-100">{exam.totalPoints} pts</p>
                        </div>
                    </div>

                    <div className="flex items-center justify-between mt-auto">
                        <div className="flex flex-col">
                            <div className="flex items-center gap-1.5 text-xs font-bold text-slate-400">
                                <Clock className="w-3.5 h-3.5" aria-hidden="true" />
                                {/* Heure Africa/Porto-Novo : la machine de l'admin
                                    peut être n'importe où, la date affichée non. */}
                                <time dateTime={new Date(exam.status === 'SCHEDULED' && exam.scheduledAt ? exam.scheduledAt : exam.createdAt).toISOString()}>
                                    {formatAppDate(exam.status === 'SCHEDULED' && exam.scheduledAt ? exam.scheduledAt : exam.createdAt)}
                                </time>
                            </div>
                        </div>
                        <Link href={`/admin/exams/${exam.id}/edit`}>
                            <Button size="sm" variant="outline" className="rounded-xl font-bold bg-slate-50 dark:bg-slate-800 border-slate-100 dark:border-slate-800 hover:bg-brand/10 hover:text-brand-dark hover:border-brand/20 transition-all px-4">
                                Gérer
                            </Button>
                        </Link>
                    </div>
                </div>
              </Card>
            );
          })}
        </div>
        ) : (
          <>
            {/* Table View (Desktop) */}
            <div className="hidden lg:block bg-white dark:bg-slate-900 rounded-2xl border border-slate-100 dark:border-slate-800 shadow-xl overflow-x-auto">
               <table className="w-full text-left border-collapse">
                 <thead>
                   <tr className="bg-slate-50/50 dark:bg-slate-800/50 border-b border-slate-100 dark:border-slate-800">
                     <th className="px-8 py-5 text-xs font-bold uppercase tracking-widest text-slate-400">Épreuve</th>
                     <th className="px-8 py-5 text-xs font-bold uppercase tracking-widest text-slate-400">Statut</th>
                     <th className="px-8 py-5 text-xs font-bold uppercase tracking-widest text-slate-400">Points</th>
                     <th className="px-8 py-5 text-xs font-bold uppercase tracking-widest text-slate-400 text-right">Actions</th>
                   </tr>
                 </thead>
                 <tbody className="divide-y divide-slate-50 dark:divide-slate-800">
                   {filteredExams.map((exam) => {
                     const config = statusConfig(exam.status);
                     return (
                       <tr key={exam.id} className="hover:bg-slate-50/30 transition-colors group">
                         <td className="px-8 py-5">
                            <div className="flex items-center gap-4">
                               <div className={`w-10 h-10 rounded-xl flex items-center justify-center ${config.color} border shadow-sm`}>
                                  <config.icon className="w-5 h-5" />
                               </div>
                               <div>
                                  <p className="font-bold text-slate-900 dark:text-slate-100 leading-tight">{exam.title}</p>
                                  <p className="text-xs font-bold text-slate-400 mt-1 uppercase tracking-wider italic flex items-center gap-2">
                                     <Users className="w-3 h-3" /> {exam._count.sessions} candidats {exam.session && `• SESSION ${exam.session}`}
                                     <Badge variant="outline" className={`${exam.type === 'MOCK' ? 'bg-blue-50 text-blue-600 border-blue-100' : 'bg-amber-50 text-amber-600 border-amber-100'} p-0 px-1.5 text-xs h-4 font-bold`}>
                                       {exam.type === 'MOCK' ? 'BLANC' : 'OFFICIEL'}
                                     </Badge>
                                  </p>
                               </div>
                            </div>
                         </td>
                         <td className="px-8 py-5">
                           <div className="flex items-center gap-2">
                             <div className={`h-2 w-2 rounded-full ${config.dot}`} />
                             <span className="text-xs font-bold text-slate-600 dark:text-slate-300">{config.label}</span>
                           </div>
                         </td>
                         <td className="px-8 py-5">
                           <span className="text-sm font-bold text-slate-800 dark:text-slate-100">{exam.totalPoints} pts</span>
                         </td>
                         <td className="px-8 py-5 text-right">
                            <div className="flex items-center justify-end gap-2">
                               <Link href={`/admin/exams/${exam.id}/edit`}>
                                  <Button size="sm" variant="ghost" aria-label={`Éditer ${exam.title}`} className="rounded-lg h-9 w-9 p-0 hover:bg-white hover:shadow-sm dark:hover:bg-slate-800">
                                     <Edit className="w-4 h-4 text-slate-400" />
                                  </Button>
                               </Link>
                               <Button size="sm" variant="ghost" aria-label={`Supprimer ${exam.title}`} className="rounded-lg h-9 w-9 p-0 hover:bg-white hover:shadow-sm dark:hover:bg-slate-800 text-rose-500" onClick={() => setDeleteId(exam.id)}>
                                  <Trash2 className="w-4 h-4" />
                                </Button>
                               <Link href={`/admin/exams/${exam.id}/edit`}>
                                  <Button size="sm" variant="outline" className="rounded-xl h-9 px-4 font-bold bg-slate-50 dark:bg-slate-800 hover:bg-brand hover:text-white transition-all">
                                     Gérer <ChevronRight className="w-4 h-4 ml-1" />
                                  </Button>
                               </Link>
                            </div>
                         </td>
                       </tr>
                     )
                   })}
                 </tbody>
               </table>
            </div>

            {/* Mobile Card View for List Mode */}
            <div className="space-y-4 lg:hidden">
               {filteredExams.map((exam) => {
                 const config = statusConfig(exam.status);
                 return (
                   <Card key={exam.id} className="p-5 bg-white dark:bg-slate-900 border-slate-100 dark:border-slate-800 rounded-2xl shadow-sm">
                      <div className="flex items-start justify-between mb-4">
                         <div className="flex items-center gap-3">
                            <div className={`w-10 h-10 rounded-xl flex items-center justify-center ${config.color} border shadow-sm`}>
                               <config.icon className="w-5 h-5" />
                            </div>
                            <div className="min-w-0">
                               <h3 className="font-bold text-slate-900 dark:text-slate-100 truncate pr-4">{exam.title}</h3>
                               <p className="text-xs font-bold text-slate-400 uppercase tracking-widest leading-none mt-1">
                                 {exam.session || "Session Libre"} • {exam.type === 'MOCK' ? 'Blanc' : 'Officiel'}
                               </p>
                            </div>
                         </div>
                         <DropdownMenu>
                            <DropdownMenuTrigger asChild>
                               <Button variant="ghost" size="icon" aria-label={`Actions pour ${exam.title}`} className="h-8 w-8 text-slate-400">
                                  <MoreVertical className="w-4 h-4" />
                               </Button>
                            </DropdownMenuTrigger>
                            <DropdownMenuContent align="end" className="w-48 p-2 rounded-xl">
                               <DropdownMenuItem asChild>
                                 <Link href={`/admin/exams/${exam.id}/edit`} className="flex gap-2">
                                  <Edit className="w-4 h-4" /> Éditer
                                 </Link>
                               </DropdownMenuItem>
                               <DropdownMenuItem asChild>
                                 <Link href={`/admin/submissions?examId=${exam.id}`} className="flex gap-2">
                                  <TrendingUp className="w-4 h-4" /> Résultats
                                 </Link>
                               </DropdownMenuItem>
                               <DropdownMenuItem onClick={() => setDeleteId(exam.id)} className="text-rose-600 gap-2">
                                 <Trash2 className="w-4 h-4" /> Supprimer
                               </DropdownMenuItem>
                            </DropdownMenuContent>
                         </DropdownMenu>
                      </div>
                      
                      <div className="flex items-center justify-between pt-4 border-t border-slate-50 dark:border-slate-800">
                         <div className="flex items-center gap-2">
                            <div className={`h-2 w-2 rounded-full ${config.dot}`} />
                            <span className="text-xs font-bold uppercase tracking-widest text-slate-600 dark:text-slate-300">{config.label}</span>
                         </div>
                         <span className="text-xs font-bold uppercase tracking-widest text-slate-400">{exam.totalPoints} Points</span>
                      </div>
                   </Card>
                 )
               })}
            </div>
          </>
        )
      )}

      <AlertDialog open={!!deleteId} onOpenChange={(open) => !open && setDeleteId(null)}>
        <AlertDialogContent className="bg-white dark:bg-slate-900 border-2 border-slate-100 dark:border-slate-800 shadow-2xl rounded-2xl p-8">
          <AlertDialogHeader>
            <AlertDialogTitle className="flex items-center gap-2 text-rose-600 font-bold text-2xl">
              <Trash2 className="w-8 h-8" />
              Confirmation de Suppression
            </AlertDialogTitle>
            <AlertDialogDescription className="text-slate-600 dark:text-slate-300 text-lg leading-relaxed mt-4">
              Voulez-vous vraiment supprimer cet examen ? Cette action entraînera la perte définitive de <span className="font-bold text-slate-900 dark:text-slate-100 underline decoration-rose-200">toutes les questions</span> et données associées.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter className="mt-8 gap-4">
            <AlertDialogCancel
              disabled={isDeleting}
              className="rounded-2xl border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:bg-slate-50 font-bold px-8 h-12"
            >
              Annuler
            </AlertDialogCancel>
            <AlertDialogAction
              onClick={(e) => {
                e.preventDefault();
                handleDelete();
              }}
              className="rounded-2xl bg-rose-600 hover:bg-rose-700 text-white font-bold px-8 h-12 shadow-lg shadow-rose-200 transition-all hover:scale-105"
              disabled={isDeleting}
            >
              {isDeleting ? (
                <>
                  <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                  Traitement...
                </>
              ) : (
                "Confirmer la Suppression"
              )}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}
