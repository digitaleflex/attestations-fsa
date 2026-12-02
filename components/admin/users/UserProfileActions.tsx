"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { Button } from "@/components/ui/button";
import { Edit, Ban, Unlock, KeyRound, Trash2, Loader2, MailCheck, Send } from "lucide-react";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
  AlertDialogTrigger,
} from "@/components/ui/alert-dialog";
import { Input } from "@/components/ui/input";
import { toast } from "sonner";
import { apiFetch } from "@/lib/api-client";
import Link from "next/link";

export function UserProfileActions({ user }: { user: { id: string; status: string; name?: string | null; emailVerified: boolean } }) {
  const router = useRouter();
  const [busy, setBusy] = useState<string | null>(null);
  const [deleteConfirm, setDeleteConfirm] = useState("");

  const patch = async (body: Record<string, unknown>, success: string) => {
    setBusy(JSON.stringify(body));
    try {
      await apiFetch(
        `/api/users/${user.id}`,
        { method: "PATCH", body: JSON.stringify(body) },
        false,
      );
      toast.success(success);
      router.refresh();
    } catch {
      toast.error("Action impossible.");
    } finally {
      setBusy(null);
    }
  };

  const handleVerifyEmail = async () => {
    const reason = window.prompt(
      "Valider manuellement cet e-mail ? Le candidat recevra son code FSA par e-mail. Motif obligatoire (tracé dans le journal d'audit) :"
    );
    if (reason === null) return;
    if (reason.trim().length < 3) { toast.error("Motif trop court (3 caractères minimum)."); return; }
    setBusy("verify-email");
    try {
      await apiFetch(
        `/api/users/${user.id}`,
        { method: "PATCH", body: JSON.stringify({ verifyEmail: true, verifyEmailReason: reason.trim() }) },
        false,
      );
      toast.success("E-mail validé, candidat notifié par e-mail.");
      router.refresh();
    } catch {
      toast.error("Validation impossible.");
    } finally {
      setBusy(null);
    }
  };

  const handleDelete = async () => {
    setBusy("delete");
    try {
      await apiFetch(`/api/users/${user.id}`, { method: "DELETE" }, false);
      toast.success("Utilisateur supprimé");
      router.push("/admin/users");
    } catch {
      toast.error("Suppression impossible.");
    } finally {
      setBusy(null);
    }
  };

  const isActive = user.status === "ACTIVE";

  return (
    <div className="flex flex-wrap gap-2">
      <Link href={`/admin/users/${user.id}/edit`}>
        <Button variant="outline" className="gap-2">
          <Edit className="h-4 w-4" aria-hidden="true" />
          Modifier
        </Button>
      </Link>
      {isActive ? (
        <Button
          variant="outline"
          className="gap-2 border-amber-300 text-amber-700 hover:bg-amber-50 dark:border-amber-800 dark:text-amber-300 dark:hover:bg-amber-950"
          disabled={busy !== null}
          onClick={() => patch({ status: "SUSPENDED" }, "Utilisateur suspendu")}
        >
          {busy ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" /> : <Ban className="h-4 w-4" aria-hidden="true" />}
          Suspendre
        </Button>
      ) : (
        <Button
          variant="outline"
          className="gap-2 border-emerald-300 text-emerald-700 hover:bg-emerald-50 dark:border-emerald-800 dark:text-emerald-300 dark:hover:bg-emerald-950"
          disabled={busy !== null}
          onClick={() => patch({ status: "ACTIVE" }, "Utilisateur réactivé")}
        >
          {busy ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" /> : <Unlock className="h-4 w-4" aria-hidden="true" />}
          Réactiver
        </Button>
      )}
      <Button
        variant="outline"
        className="gap-2"
        disabled={busy !== null}
        onClick={() => patch({ resetPasswordRequired: true }, "Accès réinitialisé")}
      >
        {busy ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" /> : <KeyRound className="h-4 w-4" aria-hidden="true" />}
        Reset password
      </Button>
      {!user.emailVerified && (
        <Button
          variant="outline"
          className="gap-2 border-emerald-300 text-emerald-700 hover:bg-emerald-50 dark:border-emerald-800 dark:text-emerald-300 dark:hover:bg-emerald-950"
          disabled={busy !== null}
          onClick={handleVerifyEmail}
        >
          {busy === "verify-email" ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" /> : <MailCheck className="h-4 w-4" aria-hidden="true" />}
          Valider l'e-mail
        </Button>
      )}
      <Link href={`/admin/notifications?userId=${user.id}`}>
        <Button variant="outline" className="gap-2">
          <Send className="h-4 w-4" aria-hidden="true" />
          Envoyer un message
        </Button>
      </Link>
      <AlertDialog>
        <AlertDialogTrigger asChild>
          <Button variant="destructive" className="gap-2" disabled={busy !== null}>
            <Trash2 className="h-4 w-4" aria-hidden="true" />
            Supprimer
          </Button>
        </AlertDialogTrigger>
        <AlertDialogContent className="bg-white dark:bg-slate-900">
          <AlertDialogHeader>
            <AlertDialogTitle>Supprimer cet utilisateur ?</AlertDialogTitle>
            <AlertDialogDescription>
              Cette action est irréversible. Tapez le nom pour confirmer.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <Input
            aria-label="Nom de l'utilisateur à confirmer"
            value={deleteConfirm}
            onChange={(e) => setDeleteConfirm(e.target.value)}
            placeholder={user.name || ""}
          />
          <AlertDialogFooter>
            <AlertDialogCancel>Annuler</AlertDialogCancel>
            <AlertDialogAction
              onClick={handleDelete}
              disabled={deleteConfirm !== (user.name || "")}
              className="bg-rose-600 hover:bg-rose-700"
            >
              Confirmer
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}