"use client";

import { useRouter } from "next/navigation";
import { Eye } from "lucide-react";
import { Card } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import {
  Table,
  TableBody,
  TableCaption,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { formatDate, formatDateTime } from "@/lib/admin/format";
import type { User, UserStatus } from "@/types";
import { StatusBadge, RoleBadge, VerifiedBadge } from "./UserBadges";
import { UserActionsMenu } from "./UserActionsMenu";
import { UsersTableSkeleton } from "./UsersTableSkeleton";
import { UsersEmpty, UsersLoadError } from "./UsersListStates";
import {
  RowCheckbox,
  SortButton,
  ariaSortOf,
  initialsOf,
  type SortDirection,
  type SortField,
} from "./users-table-parts";

export interface UserRowHandlers {
  onEdit: (user: User) => void;
  onAssign: (user: User) => void;
  onResetAccess: (userId: string) => void;
  onToggleStatus: (userId: string, status: UserStatus) => void;
  onDelete: (userId: string) => void;
}

export interface UsersSelectionProps {
  selectedIds: string[];
  onToggleOne: (id: string, checked: boolean) => void;
  onToggleAll: (checked: boolean) => void;
  allVisibleSelected: boolean;
  someVisibleSelected: boolean;
}

interface UsersTableProps extends UserRowHandlers, UsersSelectionProps {
  users: User[];
  loading: boolean;
  loadError: boolean;
  hasActiveFilters: boolean;
  sort: SortField;
  direction: SortDirection;
  onToggleSort: (field: SortField) => void;
  onRetry: () => void;
  onResetFilters: () => void;
  onAdd: () => void;
  /** Pied de tableau (pagination). */
  footer?: React.ReactNode;
}

/** Vue bureau (tableau), à partir de lg. */
export function UsersTable({
  users,
  loading,
  loadError,
  hasActiveFilters,
  selectedIds,
  onToggleOne,
  onToggleAll,
  allVisibleSelected,
  someVisibleSelected,
  sort,
  direction,
  onToggleSort,
  onRetry,
  onResetFilters,
  onAdd,
  onEdit,
  onAssign,
  onResetAccess,
  onToggleStatus,
  onDelete,
  footer,
}: UsersTableProps) {
  const router = useRouter();
  const sortProps = { sort, direction, onToggle: onToggleSort };

  return (
    <Card className="bg-white dark:bg-slate-900 hidden lg:block overflow-hidden">
      <div className="overflow-x-auto">
        <Table className="min-w-[1080px]">
          <TableCaption className="sr-only">
            Liste des apprenants — triable par nom, email et dates, actions par utilisateur
          </TableCaption>
          <TableHeader>
            <TableRow>
              <TableHead scope="col" className="w-14">
                <RowCheckbox
                  checked={allVisibleSelected}
                  indeterminate={someVisibleSelected}
                  onChange={onToggleAll}
                  label="Tout sélectionner"
                />
              </TableHead>
              <TableHead scope="col" aria-sort={ariaSortOf("name", sort, direction)}>
                <SortButton field="name" label="Nom" {...sortProps} />
              </TableHead>
              <TableHead
                scope="col"
                className="hidden 2xl:table-cell"
                aria-sort={ariaSortOf("email", sort, direction)}
              >
                <SortButton field="email" label="Email" {...sortProps} />
              </TableHead>
              <TableHead scope="col">Statut</TableHead>
              <TableHead scope="col">Rôle</TableHead>
              <TableHead scope="col">Vérifié</TableHead>
              <TableHead scope="col" aria-sort={ariaSortOf("createdAt", sort, direction)}>
                <SortButton field="createdAt" label="Inscrit le" {...sortProps} />
              </TableHead>
              <TableHead
                scope="col"
                className="hidden xl:table-cell"
                aria-sort={ariaSortOf("updatedAt", sort, direction)}
              >
                <SortButton field="updatedAt" label="Activité" {...sortProps} />
              </TableHead>
              <TableHead scope="col" className="text-right">Actions</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {loading && users.length === 0 ? (
              <TableRow>
                <TableCell colSpan={9} className="p-0">
                  <UsersTableSkeleton />
                </TableCell>
              </TableRow>
            ) : loadError && users.length === 0 ? (
              <TableRow>
                <TableCell colSpan={9} className="p-0">
                  <UsersLoadError onRetry={onRetry} />
                </TableCell>
              </TableRow>
            ) : users.length === 0 ? (
              <TableRow>
                <TableCell colSpan={9} className="p-0">
                  <UsersEmpty
                    hasActiveFilters={hasActiveFilters}
                    onReset={onResetFilters}
                    onAdd={onAdd}
                  />
                </TableCell>
              </TableRow>
            ) : (
              users.map((u) => (
                <TableRow
                  key={u.id}
                  className="hover:bg-slate-50/60 dark:hover:bg-slate-800/60"
                  data-selected={selectedIds.includes(u.id) || undefined}
                >
                  <TableCell>
                    <RowCheckbox
                      checked={selectedIds.includes(u.id)}
                      onChange={(checked) => onToggleOne(u.id, checked)}
                      label={`Sélectionner ${u.name || u.email || "cet utilisateur"}`}
                    />
                  </TableCell>
                  <TableCell className="font-medium">
                    <span className="flex items-center gap-2.5" title={u.email || undefined}>
                      <span
                        aria-hidden="true"
                        className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-brand/10 text-xs font-black text-brand-dark dark:text-brand"
                      >
                        {initialsOf(u)}
                      </span>
                      {u.name || "-"}
                    </span>
                  </TableCell>
                  <TableCell
                    className="max-w-56 truncate hidden 2xl:table-cell"
                    title={u.email || undefined}
                  >
                    {u.email || "-"}
                  </TableCell>
                  <TableCell className="whitespace-nowrap">
                    <StatusBadge status={u.status} />
                  </TableCell>
                  <TableCell className="whitespace-nowrap">
                    <RoleBadge role={u.role} />
                  </TableCell>
                  <TableCell className="whitespace-nowrap">
                    <VerifiedBadge verified={Boolean(u.emailVerified)} />
                  </TableCell>
                  <TableCell className="text-sm text-slate-500 dark:text-slate-400">
                    {formatDate(u.createdAt, "-")}
                  </TableCell>
                  <TableCell
                    className="text-sm text-slate-500 dark:text-slate-400 hidden xl:table-cell"
                    title={formatDateTime(u.updatedAt, "-")}
                  >
                    {formatDate(u.updatedAt, "-")}
                  </TableCell>
                  <TableCell className="text-right">
                    <div className="flex items-center justify-end gap-1">
                      <Button
                        variant="ghost"
                        onClick={() => router.push(`/admin/users/${u.id}`)}
                        aria-label={`Voir ${u.name || u.email || "cet utilisateur"}`}
                        className="h-11 gap-2 px-3 text-sm font-bold"
                      >
                        <Eye className="h-4 w-4" aria-hidden="true" />
                        Voir
                      </Button>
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
                  </TableCell>
                </TableRow>
              ))
            )}
          </TableBody>
        </Table>
      </div>
      {footer}
    </Card>
  );
}
