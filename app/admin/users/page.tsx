"use client";

import { useEffect, useState, useCallback, useRef } from "react";
import { useQuery } from "@tanstack/react-query";
import { useRouter, useSearchParams, usePathname } from "next/navigation";
import Link from "next/link";
import { toast } from "sonner";
import { Users, UserPlus, CheckCircle2, AlertTriangle, ShieldCheck, ChevronDown } from "lucide-react";
import { useDebounce } from "@/hooks/use-debounce";
import { Card } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { StatCard, PageHeader } from "@/components/admin/";
import { apiFetch } from "@/lib/api-client";
import type { User } from "@/types";
import { UserDetailDialog } from "@/components/admin/users/UserDetailDialog";
import { UserAssignDialog } from "@/components/admin/users/UserAssignDialog";
import { UserCreateDialog, type UserForm } from "@/components/admin/users/UserCreateDialog";
import { UserDeleteDialog } from "@/components/admin/users/UserDeleteDialog";
import { UsersFilterBar, hasActiveUsersFilters } from "@/components/admin/users/UsersFilterBar";
import { UsersBulkBar, type BulkKind } from "@/components/admin/users/UsersBulkBar";
import { UsersTable } from "@/components/admin/users/UsersTable";
import { VirtualUserTable } from "@/components/admin/users/VirtualUserTable";
import { UsersCardList } from "@/components/admin/users/UsersCardList";
import { UsersPagination } from "@/components/admin/users/UsersPagination";
import { useUsersList } from "@/components/admin/users/useUsersList";
import { useUserMutations } from "@/components/admin/users/useUserMutations";
import {
  exportUsersCSV,
  exportUsersExcel,
  exportUsersPDF,
} from "@/components/admin/users/users-export";
import {
  DEFAULT_FILTERS,
  buildUrlQuery,
  parseFilters,
  type FiltersState,
} from "@/components/admin/users/users-filters";
import type { SortField } from "@/components/admin/users/users-table-parts";

type AdminExamOption = {
  id: string;
  title: string;
  name: string;
  status: string;
  scheduledAt?: string | null;
};

const toDatetimeLocal = (value: Date | string | null | undefined): string => {
  if (!value) return "";
  const d = new Date(value);
  if (Number.isNaN(d.getTime())) return "";
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(
    d.getHours(),
  )}:${pad(d.getMinutes())}`;
};

export default function AdminUsersPage() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const pathname = usePathname();

  // Filtres lus depuis l'URL (source de vérité partageable)
  const filters = parseFilters(searchParams);
  const filtersKey = JSON.stringify(filters);

  const { users, meta, stats, loading, loadError, refetch } = useUsersList(filters);
  const fetchUsers = useCallback(() => {
    refetch();
  }, [refetch]);

  const mutations = useUserMutations();

  // --- Sélection + actions groupées ---
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [bulkDeleteIds, setBulkDeleteIds] = useState<string[] | null>(null);
  const [bulkConfirm, setBulkConfirm] = useState("");
  const [deleteConfirm, setDeleteConfirm] = useState("");
  const [deleteId, setDeleteId] = useState<string | null>(null);

  // Réinitialiser la sélection à chaque changement de jeu de résultats
  useEffect(() => {
    setSelectedIds([]);
  }, [filtersKey]);

  const [search, setSearch] = useState(filters.q);
  const [filtersOpen, setFiltersOpen] = useState(false);
  const debouncedSearch = useDebounce(search, 500);

  // L'input suit l'URL (Back/Forward, reset) sans écraser la frappe en cours
  useEffect(() => {
    if (filters.q !== search && document.activeElement?.id !== "users-search") {
      setSearch(filters.q);
    }
  }, [filters.q, search]);

  // Miroir synchrone des filtres pour updateFilters (évite les closures périmées)
  const filtersRef = useRef(filters);
  filtersRef.current = filters;

  // Écrit les filtres dans l'URL (page réinitialisée sauf mention contraire)
  const updateFilters = useCallback(
    (next: Partial<FiltersState>) => {
      const merged: FiltersState = {
        ...filtersRef.current,
        ...next,
        page: next.page ?? 1,
      };
      const query = buildUrlQuery(merged);
      router.push(query ? `${pathname}?${query}` : pathname);
    },
    [pathname, router],
  );

  // La recherche debouncée met à jour l'URL (qui déclenche le rechargement)
  useEffect(() => {
    if (debouncedSearch !== filtersRef.current.q) {
      updateFilters({ q: debouncedSearch });
    }
  }, [debouncedSearch, updateFilters]);

  const handleToggleSort = (field: SortField) => {
    const f = filtersRef.current;
    if (f.sort !== field) {
      updateFilters({ sort: field, direction: "asc" });
    } else if (f.direction === "asc") {
      updateFilters({ direction: "desc" });
    } else {
      updateFilters({ sort: "createdAt", direction: "desc" });
    }
  };

  const handleResetFilters = () => {
    setSearch("");
    updateFilters(DEFAULT_FILTERS);
  };

  // --- Création / édition ---
  const [dialogOpen, setDialogOpen] = useState(false);
  const [editingUser, setEditingUser] = useState<User | null>(null);

  const handleOpenDialog = (user?: User) => {
    setEditingUser(user ?? null);
    setDialogOpen(true);
  };

  const handleSubmitUser = async (form: UserForm) => {
    if (await mutations.saveUser(editingUser, form)) setDialogOpen(false);
  };

  // --- Détails ---
  const [viewDialogOpen, setViewDialogOpen] = useState(false);
  const [viewingUser, setViewingUser] = useState<User | null>(null);

  const handleUpdateStatus = async (userId: string, status: User["status"]) => {
    const ok = await mutations.updateStatus(userId, status);
    if (ok && viewingUser) setViewingUser((prev) => (prev ? { ...prev, status } : null));
  };

  // --- Suppression ---
  const deletingUser = users.find((u) => u.id === deleteId) ?? null;

  const handleDeleteRequest = (userId: string) => {
    setDeleteConfirm("");
    setDeleteId(userId);
  };

  const closeDeleteDialog = () => {
    setDeleteId(null);
    setBulkDeleteIds(null);
    setDeleteConfirm("");
    setBulkConfirm("");
  };

  const handleDelete = async () => {
    if (!deleteId) return;
    await mutations.removeUser(deleteId);
    setDeleteId(null);
    setDeleteConfirm("");
  };

  // --- Affectation à un examen ---
  const [assignDialogOpen, setAssignDialogOpen] = useState(false);
  const [assigningUser, setAssigningUser] = useState<User | null>(null);
  const [assignForm, setAssignForm] = useState({ examId: "", examScheduledAt: "" });

  const examsQuery = useQuery({
    queryKey: ["admin-exams"],
    enabled: assignDialogOpen,
    retry: false,
    queryFn: async () => {
      try {
        const data = await apiFetch<AdminExamOption[]>("/api/admin/exams", {}, false);
        return Array.isArray(data) ? data : [];
      } catch (err) {
        console.error("[admin/users] chargement des examens impossible:", err);
        toast.error("Impossible de charger les examens.");
        throw err;
      }
    },
  });
  const exams = examsQuery.data ?? [];
  const examsLoading = examsQuery.isFetching;

  const handleOpenAssignDialog = (user: User) => {
    setAssigningUser(user);
    setAssignForm({
      examId: user.examId || "",
      examScheduledAt: toDatetimeLocal(user.examScheduledAt),
    });
    setAssignDialogOpen(true);
  };

  const handleExamSelect = (value: string) => {
    setAssignForm((prev) => {
      if (!value) return { examId: "", examScheduledAt: "" };
      const selected = exams.find((e) => e.id === value);
      return {
        examId: value,
        examScheduledAt: prev.examScheduledAt || toDatetimeLocal(selected?.scheduledAt ?? null),
      };
    });
  };

  const handleSaveAssignment = async () => {
    if (!assigningUser) return;
    if (!assignForm.examId) {
      toast.error("Sélectionnez un examen à affecter");
      return;
    }
    const ok = await mutations.saveAssignment(
      assigningUser.id,
      assignForm.examId,
      assignForm.examScheduledAt,
    );
    if (ok) setAssignDialogOpen(false);
  };

  const handleRemoveAssignment = async () => {
    if (!assigningUser) return;
    if (await mutations.removeAssignment(assigningUser.id)) setAssignDialogOpen(false);
  };

  const assignedExam = exams.find((e) => e.id === assigningUser?.examId);
  const currentExamLabel =
    assigningUser?.exam?.title ||
    assignedExam?.title ||
    assignedExam?.name ||
    assigningUser?.examId ||
    null;

  // --- Sélection (suite) ---
  const toggleOne = (id: string, checked: boolean) => {
    setSelectedIds((prev) =>
      checked ? [...prev.filter((x) => x !== id), id] : prev.filter((x) => x !== id),
    );
  };

  const toggleAllVisible = (checked: boolean) => {
    setSelectedIds(checked ? users.map((u) => u.id) : []);
  };

  const visibleIds = users.map((u) => u.id);
  const selectedVisible = visibleIds.filter((id) => selectedIds.includes(id));
  const allVisibleSelected = visibleIds.length > 0 && selectedVisible.length === visibleIds.length;
  const someVisibleSelected = selectedVisible.length > 0 && !allVisibleSelected;

  const bulkUsers = users.filter((u) => (bulkDeleteIds ?? []).includes(u.id));
  const bulkHasAdmin = bulkUsers.some((u) => u.role === "admin");

  const handleBulkAction = async (kind: BulkKind) => {
    const ids = [...selectedIds];
    if (ids.length === 0) return;
    if (kind === "delete") {
      setBulkConfirm("");
      setBulkDeleteIds(ids);
      return;
    }
    await mutations.bulkSetStatus(ids, kind === "reactivate" ? "ACTIVE" : "BLOCKED");
    setSelectedIds([]);
  };

  const handleBulkDelete = async () => {
    const ids = bulkDeleteIds ?? [];
    if (ids.length === 0) return;
    await mutations.bulkRemove(ids);
    setSelectedIds([]);
    setBulkDeleteIds(null);
    setBulkConfirm("");
  };

  const hasActiveFilters = hasActiveUsersFilters({
    q: filters.q,
    status: filters.status,
    role: filters.role,
    verified: filters.verified,
    period: filters.period,
  });

  // Sur mobile, les filtres sont repliés pour laisser la liste visible.
  // S'ils sont actifs (URL partagée, retour arrière), on les ouvre d'office
  // pour que l'utilisateur voie pourquoi la liste est filtrée.
  useEffect(() => {
    if (hasActiveFilters) setFiltersOpen(true);
  }, [hasActiveFilters]);

  const handlePageChange = (page: number) => updateFilters({ page });
  const rowHandlers = {
    onEdit: handleOpenDialog,
    onAssign: handleOpenAssignDialog,
    onResetAccess: mutations.resetAccess,
    onToggleStatus: handleUpdateStatus,
    onDelete: handleDeleteRequest,
  };
  const desktopPagination = (
    <UsersPagination meta={meta} count={users.length} loading={loading} onPageChange={handlePageChange} />
  );

  return (
    <div className="min-w-0 space-y-6 p-4 sm:p-6">
      {/* Navigation Apprenants / CRM */}
      <nav aria-label="Sections apprenants" className="flex gap-6 border-b border-slate-100 dark:border-slate-800">
        <Link
          href="/admin/users"
          aria-current="page"
          className="flex min-h-11 items-center gap-2 border-b-2 border-brand pb-3 text-sm font-bold text-brand"
        >
          <Users className="w-4 h-4" aria-hidden="true" /> Tous les utilisateurs
        </Link>
        <Link
          href="/admin/internships"
          className="flex min-h-11 items-center gap-2 pb-3 text-sm font-medium text-slate-500 hover:text-slate-800 dark:text-slate-400 dark:hover:text-slate-100"
        >
          Demandes de stage
        </Link>
      </nav>

      <PageHeader
        breadcrumb={[{ label: "Admin", href: "/admin" }, { label: "Apprenants" }]}
        title="Apprenants"
        description="Gérez les comptes, les inscriptions et le suivi des apprenants."
        action={
          <Button onClick={() => handleOpenDialog()} className="gap-2 w-full sm:w-auto min-h-11">
            <UserPlus className="w-4 h-4" aria-hidden="true" />
            Ajouter un apprenant
          </Button>
        }
      />

      <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
        <StatCard title="Total apprenants" value={stats.total} icon={Users} color="brand" />
        <StatCard title="Comptes actifs" value={stats.active} icon={CheckCircle2} color="success" />
        <StatCard
          title="Comptes vérifiés"
          value={stats.verified}
          icon={ShieldCheck}
          color="success"
          onSelect={() => updateFilters({ verified: "true" })}
          selected={filters.verified === "true"}
        />
        <StatCard
          title="Non vérifiés"
          value={stats.unverified}
          icon={AlertTriangle}
          color="warning"
          onSelect={() => updateFilters({ verified: "false" })}
          selected={filters.verified === "false"}
        />
      </div>

      <UserCreateDialog
        open={dialogOpen}
        onOpenChange={setDialogOpen}
        editingUser={editingUser}
        saving={mutations.saving}
        onSubmit={handleSubmitUser}
      />

      <Card className="p-4 sm:p-6 bg-white dark:bg-slate-900">
        <button
          type="button"
          onClick={() => setFiltersOpen((open) => !open)}
          aria-expanded={filtersOpen}
          aria-controls="users-filters-panel"
          className="flex min-h-11 w-full items-center justify-between gap-3 text-left lg:hidden"
        >
          <span className="flex items-center gap-2 text-sm font-bold text-slate-800 dark:text-slate-100">
            Filtres et exports
            {hasActiveFilters && (
              <span className="rounded-full bg-brand/10 px-2 py-0.5 text-xs font-semibold text-brand-dark dark:text-brand">
                actifs
              </span>
            )}
          </span>
          <ChevronDown
            className={`h-5 w-5 shrink-0 text-slate-500 transition-transform ${filtersOpen ? "rotate-180" : ""}`}
            aria-hidden="true"
          />
        </button>

        <div
          id="users-filters-panel"
          className={`mt-4 lg:mt-0 ${filtersOpen ? "block" : "hidden lg:block"}`}
        >
          <UsersFilterBar
            filters={{
              q: search,
              status: filters.status,
              role: filters.role,
              verified: filters.verified,
              period: filters.period,
            }}
            loading={loading}
            onSearchChange={setSearch}
            onStatusChange={(status) => updateFilters({ status })}
            onRoleChange={(role) => updateFilters({ role })}
            onVerifiedChange={(verified) => updateFilters({ verified })}
            onPeriodChange={(period) => updateFilters({ period })}
            onReset={handleResetFilters}
          />
          <div className="mt-4 flex flex-wrap gap-2">
            <Button variant="outline" onClick={() => exportUsersCSV(users)} className="min-h-11 flex-1 gap-2 sm:flex-none">
              Exporter CSV
            </Button>
            <Button variant="outline" onClick={() => exportUsersExcel(users, stats)} className="min-h-11 flex-1 gap-2 sm:flex-none">
              Exporter Excel
            </Button>
            <Button variant="outline" onClick={() => exportUsersPDF(users)} className="min-h-11 flex-1 gap-2 sm:flex-none">
              Exporter PDF
            </Button>
          </div>
        </div>
      </Card>

      {/* Vue Bureau (Tableau) — à partir de lg : en md les 9 colonnes
          écrasent Rôle/Statut et donnent l'impression d'un contenu masqué. */}
      {users.length > 50 ? (
        <>
          <VirtualUserTable
            users={users}
            selectedIds={selectedIds}
            onToggleOne={toggleOne}
            onToggleAll={toggleAllVisible}
            allVisibleSelected={allVisibleSelected}
            someVisibleSelected={someVisibleSelected}
            sort={filters.sort}
            direction={filters.direction}
            onToggleSort={handleToggleSort}
            onView={(u) => router.push(`/admin/users/${u.id}`)}
            {...rowHandlers}
          />
          {desktopPagination}
        </>
      ) : (
        <UsersTable
          users={users}
          loading={loading}
          loadError={loadError}
          hasActiveFilters={hasActiveFilters}
          selectedIds={selectedIds}
          onToggleOne={toggleOne}
          onToggleAll={toggleAllVisible}
          allVisibleSelected={allVisibleSelected}
          someVisibleSelected={someVisibleSelected}
          sort={filters.sort}
          direction={filters.direction}
          onToggleSort={handleToggleSort}
          onRetry={fetchUsers}
          onResetFilters={handleResetFilters}
          onAdd={() => handleOpenDialog()}
          footer={desktopPagination}
          {...rowHandlers}
        />
      )}

      {/* Vue Mobile / Tablette (Cartes) */}
      <UsersCardList
        users={users}
        loading={loading}
        loadError={loadError}
        hasActiveFilters={hasActiveFilters}
        selectedIds={selectedIds}
        onToggleOne={toggleOne}
        onRetry={fetchUsers}
        onResetFilters={handleResetFilters}
        onAdd={() => handleOpenDialog()}
        footer={
          <UsersPagination
            variant="compact"
            meta={meta}
            count={users.length}
            loading={loading}
            onPageChange={handlePageChange}
          />
        }
        {...rowHandlers}
      />

      {/* Détails : un Dialog (fermeture au clic extérieur / Échap / croix),
          pas un AlertDialog réservé aux confirmations destructives. */}
      <UserDetailDialog
        open={viewDialogOpen}
        onOpenChange={setViewDialogOpen}
        user={viewingUser}
        onToggleStatus={handleUpdateStatus}
        onResetPassword={mutations.resetAccess}
      />

      <UserAssignDialog
        open={assignDialogOpen}
        onOpenChange={setAssignDialogOpen}
        assigningUser={assigningUser}
        exams={exams}
        examsLoading={examsLoading}
        currentExamLabel={currentExamLabel}
        assignForm={assignForm}
        onExamSelect={handleExamSelect}
        onScheduledChange={(v) => setAssignForm((prev) => ({ ...prev, examScheduledAt: v }))}
        onSave={handleSaveAssignment}
        onRemove={handleRemoveAssignment}
        saving={mutations.assignSaving}
        removing={mutations.assignRemoving}
      />

      <UserDeleteDialog
        open={!!deleteId || !!bulkDeleteIds}
        deletingUser={deletingUser}
        bulkDeleteIds={bulkDeleteIds}
        bulkHasAdmin={bulkHasAdmin}
        deleteConfirm={deleteConfirm}
        onDeleteConfirmChange={setDeleteConfirm}
        bulkConfirm={bulkConfirm}
        onBulkConfirmChange={setBulkConfirm}
        busy={mutations.isDeleting || mutations.bulkBusy === "delete"}
        onClose={closeDeleteDialog}
        onConfirmSingle={handleDelete}
        onConfirmBulk={handleBulkDelete}
      />

      <UsersBulkBar
        count={selectedIds.length}
        busy={mutations.bulkBusy}
        onAction={handleBulkAction}
        onClear={() => setSelectedIds([])}
      />
    </div>
  );
}
