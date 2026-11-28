"use client";

import { useMutation, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { apiFetch } from "@/lib/api-client";
import type { User, UserStatus } from "@/types";
import type { UserForm } from "./UserCreateDialog";
import type { BulkKind } from "./UsersBulkBar";
import { USERS_QUERY_KEY } from "./useUsersList";

interface UserApiPayload {
  name: string;
  email: string;
  role: string;
  password?: string;
  birthDate?: Date;
  birthPlace?: string;
  phone?: string;
  address?: string;
}

type PatchVars = { id: string; body: Record<string, unknown> };

const patchUser = ({ id, body }: PatchVars) =>
  apiFetch(`/api/users/${id}`, { method: "PATCH", body: JSON.stringify(body) }, false);

const deleteUser = (id: string) =>
  apiFetch(`/api/users/${id}`, { method: "DELETE" }, false);

/**
 * Mutations de la page Apprenants (React Query). Chaque action affiche son
 * toast et renvoie `true` en cas de succès ; la liste est rechargée ensuite.
 */
export function useUserMutations() {
  const queryClient = useQueryClient();
  const refreshUsers = () =>
    queryClient.invalidateQueries({ queryKey: [USERS_QUERY_KEY] });

  const saveMutation = useMutation({
    mutationFn: ({ editingUser, form }: { editingUser: User | null; form: UserForm }) => {
      const body: UserApiPayload = {
        name: form.name,
        email: form.email,
        role: form.role,
      };
      // Mot de passe : nouvel utilisateur, ou nouveau mot de passe saisi
      if (!editingUser || form.password) body.password = form.password;
      if (form.birthDate) body.birthDate = new Date(form.birthDate);
      if (form.birthPlace) body.birthPlace = form.birthPlace;
      if (form.phone) body.phone = form.phone;
      if (form.address) body.address = form.address;
      return apiFetch(
        editingUser ? `/api/users/${editingUser.id}` : "/api/users",
        { method: editingUser ? "PATCH" : "POST", body: JSON.stringify(body) },
        false,
      );
    },
  });
  const deleteMutation = useMutation({ mutationFn: deleteUser });
  const statusMutation = useMutation({ mutationFn: patchUser });
  const resetMutation = useMutation({ mutationFn: patchUser });
  const assignSaveMutation = useMutation({ mutationFn: patchUser });
  const assignRemoveMutation = useMutation({ mutationFn: patchUser });
  const bulkStatusMutation = useMutation({
    mutationFn: (vars: { ids: string[]; status: "ACTIVE" | "BLOCKED" }) =>
      Promise.allSettled(
        vars.ids.map((id) => patchUser({ id, body: { status: vars.status } })),
      ),
  });
  const bulkDeleteMutation = useMutation({
    mutationFn: (ids: string[]) => Promise.allSettled(ids.map(deleteUser)),
  });

  const saveUser = async (editingUser: User | null, form: UserForm): Promise<boolean> => {
    try {
      await saveMutation.mutateAsync({ editingUser, form });
      toast.success(editingUser ? "Utilisateur modifié" : "Utilisateur créé");
      refreshUsers();
      return true;
    } catch (err) {
      console.error("[admin/users] enregistrement impossible:", err);
      toast.error("Impossible d'enregistrer cet utilisateur.");
      return false;
    }
  };

  const removeUser = async (id: string): Promise<void> => {
    try {
      await deleteMutation.mutateAsync(id);
      refreshUsers();
      toast.success("Utilisateur supprimé");
    } catch (err) {
      console.error("[admin/users] suppression impossible:", err);
      toast.error("Impossible de supprimer cet utilisateur.");
    }
  };

  const updateStatus = async (userId: string, status: UserStatus): Promise<boolean> => {
    try {
      await statusMutation.mutateAsync({ id: userId, body: { status } });
      toast.success(status === "ACTIVE" ? "Utilisateur réactivé" : "Utilisateur suspendu");
      refreshUsers();
      return true;
    } catch (err) {
      console.error("[admin/users] changement de statut impossible:", err);
      toast.error("Impossible de modifier le statut.");
      return false;
    }
  };

  const resetAccess = async (userId: string): Promise<void> => {
    try {
      await resetMutation.mutateAsync({ id: userId, body: { resetPasswordRequired: true } });
      toast.success("Accès réinitialisé");
    } catch (err) {
      console.error("[admin/users] réinitialisation impossible:", err);
      toast.error("Impossible de réinitialiser l'accès.");
    }
  };

  const saveAssignment = async (
    userId: string,
    examId: string,
    examScheduledAt: string,
  ): Promise<boolean> => {
    try {
      await assignSaveMutation.mutateAsync({
        id: userId,
        body: {
          examId,
          examScheduledAt: examScheduledAt ? new Date(examScheduledAt).toISOString() : null,
        },
      });
      toast.success("Affectation enregistrée");
      refreshUsers();
      return true;
    } catch (err) {
      console.error("[admin/users] affectation impossible:", err);
      toast.error("Impossible d'enregistrer l'affectation.");
      return false;
    }
  };

  const removeAssignment = async (userId: string): Promise<boolean> => {
    try {
      await assignRemoveMutation.mutateAsync({
        id: userId,
        body: { examId: null, examScheduledAt: null },
      });
      toast.success("Affectation retirée");
      refreshUsers();
      return true;
    } catch (err) {
      console.error("[admin/users] retrait d'affectation impossible:", err);
      toast.error("Impossible de retirer l'affectation.");
      return false;
    }
  };

  const bulkSetStatus = async (ids: string[], status: "ACTIVE" | "BLOCKED"): Promise<void> => {
    const verb = status === "ACTIVE" ? "réactivé" : "suspendu";
    const results = await bulkStatusMutation.mutateAsync({ ids, status });
    const ok = results.filter((r) => r.status === "fulfilled").length;
    const fail = ids.length - ok;
    if (fail === 0) {
      toast.success(`${ok} utilisateur${ok > 1 ? "s" : ""} ${verb}`);
    } else {
      console.error("[admin/users] bulk statut partiel:", results);
      toast.error(`${ok} traité(s), ${fail} échec(s).`);
    }
    refreshUsers();
  };

  const bulkRemove = async (ids: string[]): Promise<void> => {
    const results = await bulkDeleteMutation.mutateAsync(ids);
    const ok = results.filter((r) => r.status === "fulfilled").length;
    const fail = ids.length - ok;
    if (fail === 0) {
      toast.success(`${ok} utilisateur${ok > 1 ? "s" : ""} supprimé${ok > 1 ? "s" : ""}`);
    } else {
      console.error("[admin/users] bulk suppression partielle:", results);
      toast.error(`${ok} supprimé(s), ${fail} échec(s).`);
    }
    refreshUsers();
  };

  const bulkBusy: BulkKind | null = bulkStatusMutation.isPending
    ? bulkStatusMutation.variables?.status === "ACTIVE"
      ? "reactivate"
      : "suspend"
    : bulkDeleteMutation.isPending
      ? "delete"
      : null;

  return {
    saveUser,
    saving: saveMutation.isPending,
    removeUser,
    isDeleting: deleteMutation.isPending,
    updateStatus,
    resetAccess,
    saveAssignment,
    assignSaving: assignSaveMutation.isPending,
    removeAssignment,
    assignRemoving: assignRemoveMutation.isPending,
    bulkSetStatus,
    bulkRemove,
    bulkBusy,
  };
}
