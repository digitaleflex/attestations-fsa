import { ChevronLeft, ChevronRight } from "lucide-react";
import { Button } from "@/components/ui/button";
import type { UsersMeta } from "./useUsersList";

interface UsersPaginationProps {
  meta: UsersMeta;
  count: number;
  loading: boolean;
  onPageChange: (page: number) => void;
  /** `footer` : barre de tableau (desktop) ; `compact` : pagination des cartes (mobile). */
  variant?: "footer" | "compact";
}

export function UsersPagination({
  meta,
  count,
  loading,
  onPageChange,
  variant = "footer",
}: UsersPaginationProps) {
  const prevDisabled = meta.page <= 1 || loading;
  const nextDisabled = meta.page >= meta.totalPages || loading;

  if (variant === "compact") {
    return (
      <nav
        aria-label="Pagination des apprenants"
        className="flex items-center justify-between pt-4 pb-8"
      >
        <Button
          variant="outline"
          disabled={prevDisabled}
          onClick={() => onPageChange(meta.page - 1)}
          aria-label="Page précédente"
          className="bg-white dark:bg-slate-900 min-h-11"
        >
          <ChevronLeft className="w-4 h-4 mr-1" aria-hidden="true" /> Précédent
        </Button>
        <span className="text-xs font-bold text-slate-600 dark:text-slate-300" aria-live="polite">
          Page {meta.page} / {meta.totalPages}
        </span>
        <Button
          variant="outline"
          disabled={nextDisabled}
          onClick={() => onPageChange(meta.page + 1)}
          aria-label="Page suivante"
          className="bg-white dark:bg-slate-900 min-h-11"
        >
          Suivant <ChevronRight className="w-4 h-4 ml-1" aria-hidden="true" />
        </Button>
      </nav>
    );
  }

  return (
    <div className="p-4 border-t flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between bg-slate-50/50 dark:bg-slate-900/50">
      <p className="text-xs text-slate-500 dark:text-slate-400">
        Affichage de <span className="font-bold text-slate-700 dark:text-slate-200">{count}</span> sur{" "}
        <span className="font-bold text-slate-700 dark:text-slate-200">{meta.total}</span> utilisateurs
      </p>
      <nav aria-label="Pagination des apprenants" className="flex items-center gap-2">
        <Button
          variant="outline"
          disabled={prevDisabled}
          onClick={() => onPageChange(meta.page - 1)}
          aria-label="Page précédente"
          className="min-h-11 gap-1"
        >
          <ChevronLeft className="w-4 h-4" aria-hidden="true" /> Précédent
        </Button>
        <div className="flex items-center gap-1 mx-2">
          <span className="text-xs font-medium text-slate-600 dark:text-slate-300" aria-live="polite">
            Page {meta.page} sur {meta.totalPages}
          </span>
        </div>
        <Button
          variant="outline"
          disabled={nextDisabled}
          onClick={() => onPageChange(meta.page + 1)}
          aria-label="Page suivante"
          className="min-h-11 gap-1"
        >
          Suivant <ChevronRight className="w-4 h-4" aria-hidden="true" />
        </Button>
      </nav>
    </div>
  );
}
