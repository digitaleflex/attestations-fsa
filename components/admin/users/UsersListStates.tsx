import { EmptyState } from "@/components/EmptyState";
import { ErrorState } from "@/components/ErrorState";

export function UsersLoadError({ onRetry }: { onRetry: () => void }) {
  return (
    <ErrorState
      title="Impossible de charger les apprenants"
      description="Une erreur est survenue lors du chargement des données."
      onRetry={onRetry}
    />
  );
}

export function UsersEmpty({
  hasActiveFilters,
  onReset,
  onAdd,
}: {
  hasActiveFilters: boolean;
  onReset: () => void;
  onAdd: () => void;
}) {
  return (
    <EmptyState
      title={hasActiveFilters ? "Aucun apprenant trouvé" : "Aucun apprenant"}
      description={
        hasActiveFilters
          ? "Nous n'avons trouvé aucun utilisateur correspondant à vos critères."
          : "Aucun compte apprenant pour le moment."
      }
      primaryAction={
        hasActiveFilters
          ? { label: "Réinitialiser les filtres", onClick: onReset }
          : { label: "Ajouter un apprenant", onClick: onAdd }
      }
      secondaryAction={
        hasActiveFilters ? { label: "Ajouter un apprenant", onClick: onAdd } : undefined
      }
    />
  );
}
