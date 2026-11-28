"use client";

import { Trash2, Loader2 } from "lucide-react";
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
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import type { User } from "@/types";

interface UserDeleteDialogProps {
  open: boolean;
  /** Utilisateur ciblé en suppression unitaire. */
  deletingUser: User | null;
  /** Identifiants ciblés en suppression groupée (sinon `null`). */
  bulkDeleteIds: string[] | null;
  bulkHasAdmin: boolean;
  deleteConfirm: string;
  onDeleteConfirmChange: (value: string) => void;
  bulkConfirm: string;
  onBulkConfirmChange: (value: string) => void;
  busy: boolean;
  onClose: () => void;
  onConfirmSingle: () => void;
  onConfirmBulk: () => void;
}

export function UserDeleteDialog({
  open,
  deletingUser,
  bulkDeleteIds,
  bulkHasAdmin,
  deleteConfirm,
  onDeleteConfirmChange,
  bulkConfirm,
  onBulkConfirmChange,
  busy,
  onClose,
  onConfirmSingle,
  onConfirmBulk,
}: UserDeleteDialogProps) {
  const needsConfirm = deletingUser?.role === "admin" || bulkHasAdmin;

  return (
    <AlertDialog open={open} onOpenChange={(next) => { if (!next) onClose(); }}>
      <AlertDialogContent className="bg-white dark:bg-slate-900 border-2 border-slate-100 dark:border-slate-800 shadow-2xl rounded-2xl">
        <AlertDialogHeader>
          <AlertDialogTitle className="flex items-center gap-2 text-rose-600 dark:text-rose-400 font-bold text-xl">
            <Trash2 className="w-6 h-6" aria-hidden="true" />
            {bulkDeleteIds
              ? `Supprimer ${bulkDeleteIds.length} utilisateur${bulkDeleteIds.length > 1 ? "s" : ""} ?`
              : "Supprimer cet utilisateur ?"}
          </AlertDialogTitle>
          <AlertDialogDescription className="text-slate-600 dark:text-slate-300 text-base leading-relaxed">
            Cette action supprimera définitivement{" "}
            {bulkDeleteIds ? (
              <>les {bulkDeleteIds.length} comptes sélectionnés</>
            ) : (
              <>
                le compte
                {deletingUser ? (
                  <> de <strong>{deletingUser.name || deletingUser.email}</strong></>
                ) : (
                  " de l'utilisateur"
                )}
              </>
            )}{" "}
            ainsi que les données associées.
            <span className="block mt-2 font-bold text-rose-600 dark:text-rose-400 underline">
              Les données d&apos;examen et l&apos;historique seront perdus.
            </span>
            {needsConfirm && (
              <span className="mt-3 block rounded-xl bg-amber-50 dark:bg-amber-950 border border-amber-200 dark:border-amber-900 p-3 text-sm font-bold text-amber-800 dark:text-amber-200">
                Attention : la sélection contient un compte administrateur. Pour confirmer,
                saisissez {bulkDeleteIds ? "« SUPPRIMER »" : "son adresse email"} ci-dessous.
              </span>
            )}
          </AlertDialogDescription>
        </AlertDialogHeader>
        {needsConfirm && (
          <div className="mt-2">
            <Label htmlFor={bulkDeleteIds ? "bulk-delete-confirm" : "delete-confirm-email"}>
              Confirmation{bulkDeleteIds ? " — saisissez SUPPRIMER" : " — adresse email du compte"}
            </Label>
            {bulkDeleteIds ? (
              <Input
                id="bulk-delete-confirm"
                type="text"
                autoComplete="off"
                value={bulkConfirm}
                onChange={(e) => onBulkConfirmChange(e.target.value)}
                placeholder="SUPPRIMER"
                className="mt-1"
              />
            ) : (
              <Input
                id="delete-confirm-email"
                type="text"
                autoComplete="off"
                value={deleteConfirm}
                onChange={(e) => onDeleteConfirmChange(e.target.value)}
                placeholder={deletingUser?.email || ""}
                className="mt-1"
              />
            )}
          </div>
        )}
        <AlertDialogFooter className="mt-8 gap-3">
          <AlertDialogCancel
            disabled={busy}
            onClick={onClose}
            className="border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800 min-h-11"
          >
            Annuler
          </AlertDialogCancel>
          <AlertDialogAction
            onClick={(e) => {
              e.preventDefault();
              if (bulkDeleteIds) onConfirmBulk();
              else onConfirmSingle();
            }}
            className="bg-rose-600 hover:bg-rose-700 text-white shadow-lg shadow-rose-200 dark:shadow-none min-h-11 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-rose-600"
            disabled={
              busy ||
              (bulkDeleteIds
                ? bulkHasAdmin && bulkConfirm.trim() !== "SUPPRIMER"
                : deletingUser?.role === "admin" &&
                  deleteConfirm.trim().toLowerCase() !== (deletingUser.email || "").toLowerCase())
            }
          >
            {busy ? (
              <>
                <Loader2 className="mr-2 h-4 w-4 animate-spin" aria-hidden="true" />
                Suppression en cours...
              </>
            ) : (
              "Supprimer définitivement"
            )}
          </AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}
