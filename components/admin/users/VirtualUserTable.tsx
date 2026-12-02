"use client";

import React, { useRef } from "react";
import { useVirtualizer } from "@tanstack/react-virtual";
import { useRouter } from "next/navigation";

import { Card } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { User, UserStatus } from "@/types";
import { StatusBadge, RoleBadge, VerifiedBadge } from "./UserBadges";
import { UserActionsMenu } from "./UserActionsMenu";
import { Eye } from "lucide-react";
import { formatDate, formatDateTime } from "@/lib/admin/format";
import {
  RowCheckbox,
  SortButton,
  initialsOf,
  type SortDirection,
  type SortField,
} from "./users-table-parts";

export interface VirtualUserTableProps {
  users: User[];
  selectedIds?: string[];
  onToggleOne?: (id: string, checked: boolean) => void;
  onToggleAll?: (checked: boolean) => void;
  sort?: SortField | string;
  direction?: SortDirection | string;
  onToggleSort?: (field: SortField) => void;
  onView?: (user: User) => void;
  onEdit?: (user: User) => void;
  onAssign?: (user: User) => void;
  onResetAccess?: (userId: string) => void;
  onToggleStatus?: (userId: string, status: UserStatus) => void;
  onDelete?: (userId: string) => void;
  allVisibleSelected?: boolean;
  someVisibleSelected?: boolean;
}

export function VirtualUserTable({
  users,
  selectedIds = [],
  onToggleOne = () => {},
  onToggleAll = () => {},
  sort = "createdAt",
  direction = "desc",
  onToggleSort = () => {},
  onView,
  onEdit,
  onAssign,
  onResetAccess,
  onToggleStatus,
  onDelete,
  allVisibleSelected = false,
  someVisibleSelected = false,
}: VirtualUserTableProps) {
  const router = useRouter();
  const parentRef = useRef<HTMLDivElement>(null);

  const virtualizer = useVirtualizer({
    count: users.length,
    getScrollElement: () => parentRef.current,
    estimateSize: () => 64,
    overscan: 8,
  });

  const handleView = (u: User) => {
    if (onView) onView(u);
    else router.push(`/admin/users/${u.id}`);
  };

  return (
    <Card className="bg-white dark:bg-slate-900 hidden lg:block overflow-hidden">
      <div className="overflow-x-auto">
        <div className="min-w-[1080px]" role="table" aria-label="Liste des apprenants">
          <div role="row" className="flex items-center border-b bg-slate-50 dark:bg-slate-800 px-2 py-2 text-xs font-bold text-slate-500 dark:text-slate-400">
            <div className="w-14" role="columnheader">
              <RowCheckbox
                checked={allVisibleSelected}
                indeterminate={someVisibleSelected}
                onChange={onToggleAll}
                label="Tout sélectionner"
              />
            </div>
            <div className="flex-1" role="columnheader"><SortButton field="name" label="Nom" sort={sort as SortField} direction={direction as SortDirection} onToggle={onToggleSort as (f: SortField) => void} /></div>
            <div className="hidden 2xl:block flex-1" role="columnheader"><SortButton field="email" label="Email" sort={sort as SortField} direction={direction as SortDirection} onToggle={onToggleSort as (f: SortField) => void} /></div>
            <div className="w-24" role="columnheader">Statut</div>
            <div className="w-24" role="columnheader">Rôle</div>
            <div className="w-24" role="columnheader">Vérifié</div>
            <div className="w-28" role="columnheader"><SortButton field="createdAt" label="Inscrit le" sort={sort as SortField} direction={direction as SortDirection} onToggle={onToggleSort as (f: SortField) => void} /></div>
            <div className="hidden xl:block w-28" role="columnheader"><SortButton field="updatedAt" label="Activité" sort={sort as SortField} direction={direction as SortDirection} onToggle={onToggleSort as (f: SortField) => void} /></div>
            <div className="w-32 text-right" role="columnheader">Actions</div>
          </div>

          <div ref={parentRef} style={{ height: "600px", overflow: "auto" }}>
            <div style={{ height: virtualizer.getTotalSize(), position: "relative", width: "100%" }}>
              {virtualizer.getVirtualItems().map((vi) => {
                const u = users[vi.index];
                return (
                  <div
                    key={vi.key}
                    data-index={vi.index}
                    ref={virtualizer.measureElement}
                    style={{
                      position: "absolute",
                      top: 0,
                      left: 0,
                      width: "100%",
                      transform: `translateY(${vi.start}px)`,
                    }}
                    role="row"
                    aria-rowindex={vi.index + 2}
                    aria-selected={selectedIds.includes(u.id)}
                    className="flex items-center border-b px-2 py-2 hover:bg-slate-50/60 dark:hover:bg-slate-800/60"
                    data-selected={selectedIds.includes(u.id) || undefined}
                  >
                    <div className="w-14" role="gridcell">
                      <RowCheckbox
                        checked={selectedIds.includes(u.id)}
                        onChange={(checked) => onToggleOne(u.id, checked)}
                        label={`Sélectionner ${u.name || u.email || "cet utilisateur"}`}
                      />
                    </div>
                    <div className="flex-1 font-medium" role="gridcell">
                      <span className="flex items-center gap-2.5">
                        <span
                          aria-hidden="true"
                          className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-brand/10 text-xs font-bold text-brand-dark"
                        >
                          {initialsOf(u)}
                        </span>
                        {u.name || "-"}
                        <span className="sr-only">{u.email || ""}</span>
                      </span>
                    </div>
                    <div className="hidden 2xl:block flex-1 max-w-56 truncate" role="gridcell">{u.email || "-"}</div>
                    <div className="w-24 whitespace-nowrap" role="gridcell"><StatusBadge status={u.status} /></div>
                    <div className="w-24 whitespace-nowrap" role="gridcell"><RoleBadge role={u.role} /></div>
                    <div className="w-24 whitespace-nowrap" role="gridcell"><VerifiedBadge verified={Boolean(u.emailVerified)} /></div>
                    <div className="w-28 text-sm text-slate-500" role="gridcell">{formatDate(u.createdAt, "-")}</div>
                    <div className="hidden xl:block w-28 text-sm text-slate-500" role="gridcell">
                      {formatDate(u.updatedAt, "-")}
                      <span className="sr-only">{formatDateTime(u.updatedAt, "-")}</span>
                    </div>
                    <div className="w-32 text-right" role="gridcell">
                      <div className="flex items-center justify-end gap-1">
                        <Button
                          variant="ghost"
                          onClick={() => handleView(u)}
                          aria-label={`Voir ${u.name || u.email || "cet utilisateur"}`}
                          className="h-11 gap-2 px-3 text-sm font-bold focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand"
                        >
                          <Eye className="h-4 w-4" aria-hidden="true" />
                          Voir
                        </Button>
                        <UserActionsMenu
                          user={u}
                          onView={(user) => handleView(user)}
                          onEdit={onEdit || (() => {})}
                          onAssign={onAssign || (() => {})}
                          onResetAccess={onResetAccess || (() => {})}
                          onToggleStatus={onToggleStatus || (() => {})}
                          onDelete={onDelete || (() => {})}
                        />
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        </div>
      </div>
    </Card>
  );
}

export default VirtualUserTable;
