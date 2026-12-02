"use client";

import { useRouter } from "next/navigation";
import { Eye } from "lucide-react";
import { Card } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { formatDate } from "@/lib/admin/format";
import type { User } from "@/types";
import { RoleBadge, StatusBadge, VerifiedBadge } from "./UserBadges";
import { UserActionsMenu } from "./UserActionsMenu";
import { UsersTableSkeleton } from "./UsersTableSkeleton";
import { UsersEmpty, UsersLoadError } from "./UsersListStates";
import { RowCheckbox, initialsOf } from "./users-table-parts";
import type { UserRowHandlers } from "./UsersTable";

interface UsersCardListProps extends UserRowHandlers {
  users: User[];
  loading: boolean;
  loadError: boolean;
  hasActiveFilters: boolean;
  selectedIds: string[];
  onToggleOne: (id: string, checked: boolean) => void;
  onRetry: () => void;
  onResetFilters: () => void;
  onAdd: () => void;
  /** Pagination mobile, rendue sous les cartes. */
  footer?: React.ReactNode;
}

function isActiveRecently(updatedAt: User["updatedAt"]): boolean {
  if (!updatedAt) return false;
  const d = new Date(updatedAt);
  if (Number.isNaN(d.getTime())) return false;
  return Date.now() - d.getTime() < 7 * 24 * 60 * 60 * 1000;
}

/** Vue mobile / tablette (cartes). */
export function UsersCardList({
  users,
  loading,
  loadError,
  hasActiveFilters,
  selectedIds,
  onToggleOne,
  onRetry,
  onResetFilters,
  onAdd,
  onEdit,
  onAssign,
  onResetAccess,
  onToggleStatus,
  onDelete,
  footer,
}: UsersCardListProps) {
  const router = useRouter();

  return (
    <div className="space-y-4 lg:hidden">
      {loading && users.length === 0 ? (
        <UsersTableSkeleton rows={3} />
      ) : loadError && users.length === 0 ? (
        <Card className="bg-white dark:bg-slate-900">
          <UsersLoadError onRetry={onRetry} />
        </Card>
      ) : users.length === 0 ? (
        <Card className="bg-white dark:bg-slate-900">
          <UsersEmpty hasActiveFilters={hasActiveFilters} onReset={onResetFilters} onAdd={onAdd} />
        </Card>
      ) : (
        <>
          {users.map((u) => {
            const activeRecently = isActiveRecently(u.updatedAt);
            return (
              <Card
                key={u.id}
                className="p-4 bg-white dark:bg-slate-900 shadow-sm border-slate-100 dark:border-slate-800 space-y-4"
              >
                <div className="flex justify-between items-start gap-2">
                  <div className="flex items-center gap-3 min-w-0">
                    <RowCheckbox
                      checked={selectedIds.includes(u.id)}
                      onChange={(checked) => onToggleOne(u.id, checked)}
                      label={`Sélectionner ${u.name || u.email || "cet utilisateur"}`}
                    />
                    <div className="relative shrink-0">
                      <span
                        aria-hidden="true"
                        className="flex h-11 w-11 items-center justify-center rounded-full bg-brand/10 text-sm font-bold text-brand-dark dark:text-brand"
                      >
                        {initialsOf(u)}
                      </span>
                      <span
                        aria-hidden="true"
                        className={`absolute bottom-0 right-0 h-3 w-3 rounded-full ring-2 ring-white dark:ring-slate-900 ${activeRecently ? "bg-emerald-500" : "bg-slate-300"}`}
                      />
                      <span className="sr-only">{activeRecently ? "Actif" : "Inactif"}</span>
                    </div>
                    <div className="min-w-0">
                      <h3 className="font-bold text-slate-800 dark:text-slate-100 truncate">{u.name || "-"}</h3>
                    </div>
                  </div>
                  <UserActionsMenu
                    user={u}
                    onView={(user) => router.push(`/admin/users/${user.id}`)}
                    onEdit={onEdit}
                    onAssign={onAssign}
                    onResetAccess={onResetAccess}
                    onToggleStatus={onToggleStatus}
                    onDelete={onDelete}
                  />
                </div>

                <div className="grid grid-cols-2 gap-2 pt-2 border-t border-slate-50 dark:border-slate-800">
                  <div className="space-y-1.5">
                    <p className="text-xs font-bold text-slate-500 dark:text-slate-400">Rôle</p>
                    <RoleBadge role={u.role} />
                  </div>
                  <div className="space-y-1.5 text-right">
                    <p className="text-xs font-bold text-slate-500 dark:text-slate-400">Statut</p>
                    <div className="flex justify-end">
                      <StatusBadge status={u.status} />
                    </div>
                  </div>
                </div>

                <div className="rounded-xl bg-slate-50/80 dark:bg-slate-800/60 px-3 py-2.5 space-y-1.5 text-xs text-slate-600 dark:text-slate-300">
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-medium text-slate-500 dark:text-slate-400">Email</span>
                    <span className="truncate font-semibold text-slate-700 dark:text-slate-200">{u.email || "-"}</span>
                  </div>
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-medium text-slate-500 dark:text-slate-400">Inscrit le</span>
                    <span className="font-semibold text-slate-700 dark:text-slate-200">{formatDate(u.createdAt, "-")}</span>
                  </div>
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-medium text-slate-500 dark:text-slate-400">Dernière activité</span>
                    <span className="font-semibold text-slate-700 dark:text-slate-200 flex items-center gap-1.5">
                      <span aria-hidden="true" className={`h-2 w-2 rounded-full ${activeRecently ? "bg-emerald-500" : "bg-slate-300"}`} />
                      <span className="sr-only">{activeRecently ? "Actif, " : "Inactif, "}</span>
                      {formatDate(u.updatedAt, "-")}
                    </span>
                  </div>
                </div>

                <div className="flex items-center justify-between gap-2 pt-2 border-t border-slate-50 dark:border-slate-800">
                  <VerifiedBadge verified={Boolean(u.emailVerified)} />
                </div>

                <Button
                  onClick={() => router.push(`/admin/users/${u.id}`)}
                  aria-label={`Voir ${u.name || u.email || "cet utilisateur"}`}
                  className="w-full min-h-11 gap-2 font-bold shadow-md"
                >
                  <Eye className="h-4 w-4" aria-hidden="true" />
                  Voir détails
                </Button>
              </Card>
            );
          })}
          {footer}
        </>
      )}
    </div>
  );
}
