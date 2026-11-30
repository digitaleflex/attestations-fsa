"use client";

import { useEffect, useMemo, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  AlertCircle,
  BookOpen,
  Calendar,
  CheckCircle2,
  Clock,
  Eye,
  Inbox,
  Loader2,
  Mail,
  MailOpen,
  Phone,
  RefreshCw,
  Search,
  Trash2,
  User as UserIcon,
} from "lucide-react";

import { Card } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Skeleton } from "@/components/ui/skeleton";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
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
import { toast } from "sonner";
import { cn } from "@/lib/utils";
import { apiFetch } from "@/lib/api-client";
import { PageHeader } from "@/components/admin/PageHeader";
import { formatDateTime } from "@/lib/admin/format";
import { STATUS_TONE_CLASSES, type StatusTone } from "@/lib/admin/status";

interface Contact {
  id: string;
  name: string | null;
  email: string | null;
  phone: string | null;
  subject: string | null;
  message: string;
  status: string;
  category: string;
  codeAttestation: string | null;
  motif: string | null;
  formationId: string | null;
  createdAt: string;
  updatedAt: string;
  formation?: { id: string; name: string } | null;
  accountStatus?: {
    hasAccount: boolean;
    emailVerified: boolean;
    fsaCodeGenerated: boolean;
    fsaCodeSent: boolean;
    fsaCodeConfirmed: boolean;
  } | null;
}

interface ContactsResponse {
  contacts: Contact[];
  total: number;
}

type ContactStatus = "READ" | "UNREAD";

const CATEGORY_OPTIONS = [
  { value: "ALL", label: "Tous les types" },
  { value: "FORMATION_INSCRIPTION", label: "Inscriptions formations" },
  { value: "CONTACT", label: "Contact" },
  { value: "RDV", label: "Rendez-vous" },
  { value: "SUPPORT", label: "Support" },
  { value: "SIGNALEMENT", label: "Signalements" },
];

const STATUS_OPTIONS = [
  { value: "ALL", label: "Tous les statuts" },
  { value: "UNREAD", label: "Non lus" },
  { value: "READ", label: "Lus" },
  { value: "NOUVEAU", label: "Nouveaux" },
];

const CATEGORY_META: Record<string, { label: string; className: string }> = {
  FORMATION_INSCRIPTION: {
    label: "Inscription formation",
    className: "bg-slate-50 text-slate-700 border-slate-100 dark:bg-slate-950 dark:text-slate-300 dark:border-slate-900",
  },
  CONTACT: {
    label: "Contact",
    className: "bg-slate-100 text-slate-700 dark:text-slate-200 border-slate-200 dark:bg-slate-800 dark:text-slate-300 dark:border-slate-700",
  },
  RDV: {
    label: "Rendez-vous",
    className: "bg-amber-50 text-amber-700 border-amber-100 dark:bg-amber-950 dark:text-amber-300 dark:border-amber-900",
  },
  SUPPORT: {
    label: "Support",
    className: "bg-sky-50 text-sky-700 border-sky-100 dark:bg-sky-950 dark:text-sky-300 dark:border-sky-900",
  },
  SIGNALEMENT: {
    label: "Signalement",
    className: "bg-rose-50 text-rose-700 border-rose-100 dark:bg-rose-950 dark:text-rose-300 dark:text-rose-700 dark:border-rose-900",
  },
};

function getCategoryMeta(category: string) {
  return (
    CATEGORY_META[category] ?? {
      label: category.replace(/_/g, " ").toLowerCase(),
      className: "bg-slate-100 text-slate-600 border-slate-200 dark:bg-slate-800 dark:text-slate-300 dark:border-slate-700",
    }
  );
}

// Pas de domaine « contact » dans lib/admin/status.ts : tons partagés, libellés locaux.
const CONTACT_STATUS: Record<string, { label: string; tone: StatusTone; dot: string }> = {
  READ: { label: "Lu", tone: "success", dot: "bg-emerald-500" },
  UNREAD: { label: "Non lu", tone: "danger", dot: "bg-rose-500" },
  NOUVEAU: { label: "Nouveau", tone: "warning", dot: "bg-amber-500" },
};

function getStatusMeta(status: string) {
  const meta = CONTACT_STATUS[status] ?? {
    label: status.replace(/_/g, " ").toLowerCase(),
    tone: "neutral" as StatusTone,
    dot: "bg-slate-400",
  };
  return { label: meta.label, className: STATUS_TONE_CLASSES[meta.tone], dot: meta.dot };
}

const formatDate = (value: string) => formatDateTime(value);

function getDisplayName(contact: Contact): string {
  if (contact.name) return contact.name;
  if (contact.category === "SIGNALEMENT") return "Signalement anonyme";
  return "Anonyme";
}

function getDisplayEmail(contact: Contact): string {
  return contact.email ?? "—";
}

export default function AdminContactsPage() {
  const queryClient = useQueryClient();
  const [categoryFilter, setCategoryFilter] = useState("ALL");
  const [statusFilter, setStatusFilter] = useState("ALL");
  const [search, setSearch] = useState("");
  const [detailContact, setDetailContact] = useState<Contact | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<Contact | null>(null);

  // Pré-sélection du filtre par type depuis l'URL (?category=FORMATION_INSCRIPTION)
  // pour permettre des raccourcis sidebar vers une file filtrée.
  useEffect(() => {
    if (typeof window === "undefined") return;
    const param = new URLSearchParams(window.location.search).get("category");
    if (param && CATEGORY_OPTIONS.some((option) => option.value === param)) {
      setCategoryFilter(param);
    }
  }, []);

  const queryKey = ["admin-contacts", categoryFilter, statusFilter];

  const { data, isLoading, isError, isFetching, refetch } =
    useQuery<ContactsResponse>({
      queryKey,
      queryFn: async () => {
        const params = new URLSearchParams({ limit: "100" });
        if (categoryFilter !== "ALL") params.set("category", categoryFilter);
        if (statusFilter !== "ALL") params.set("status", statusFilter);

        return apiFetch<ContactsResponse>(
          `/api/admin/contacts?${params.toString()}`,
          {},
          false,
        );
      },
    });

  const updateStatus = useMutation({
    mutationFn: async ({
      id,
      status,
    }: {
      id: string;
      status: ContactStatus;
    }) => {
      return apiFetch<Contact>(
        "/api/admin/contacts",
        { method: "PATCH", body: JSON.stringify({ id, status }) },
        false,
      );
    },
    onSuccess: (_updated, variables) => {
      queryClient.invalidateQueries({ queryKey: ["admin-contacts"] });
      setDetailContact((current) =>
        current && current.id === variables.id
          ? { ...current, status: variables.status }
          : current
      );
      toast.success(
        variables.status === "READ"
          ? "Demande marquée comme lue"
          : "Demande marquée comme non lue"
      );
    },
    onError: () => {
      toast.error("Impossible de mettre à jour le statut de la demande.");
    },
  });

  const deleteContact = useMutation({
    mutationFn: async (id: string) => {
      return apiFetch<{ success: boolean }>(
        `/api/admin/contacts?id=${encodeURIComponent(id)}`,
        { method: "DELETE" },
        false,
      );
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["admin-contacts"] });
      setDeleteTarget(null);
      setDetailContact(null);
      toast.success("Demande supprimée");
    },
    onError: () => {
      toast.error("Impossible de supprimer la demande.");
    },
  });

  const contacts = useMemo(() => data?.contacts ?? [], [data?.contacts]);

  const filtered = useMemo(() => {
    const term = search.trim().toLowerCase();
    if (!term) return contacts;
    return contacts.filter((contact) => {
      const haystack = [
        getDisplayName(contact),
        getDisplayEmail(contact),
        contact.subject ?? "",
        contact.motif ?? "",
        contact.codeAttestation ?? "",
        contact.formation?.name ?? "",
      ]
        .join(" ")
        .toLowerCase();
      return haystack.includes(term);
    });
  }, [contacts, search]);

  const unreadCount = contacts.filter(
    (c) => c.status === "UNREAD" || c.status === "NOUVEAU"
  ).length;

  const handleToggleStatus = (contact: Contact) => {
    const newStatus: ContactStatus = contact.status === "READ" ? "UNREAD" : "READ";
    updateStatus.mutate({ id: contact.id, status: newStatus });
  };

  return (
    <div className="p-4 md:p-8 max-w-7xl mx-auto space-y-6">
      <PageHeader
        title="Demandes et messages"
        description="Consultez les inscriptions aux formations, messages et signalements reçus."
      />

      <Card className="p-4 md:p-5 border-slate-100 dark:border-slate-800 shadow-sm rounded-2xl">
        <div className="grid gap-4 md:grid-cols-[1fr_220px_200px] md:items-center">
          <div className="relative">
            <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-slate-400 dark:text-slate-400" />
            <Input
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              aria-label="Rechercher une demande"
              placeholder="Rechercher par nom, email, sujet, motif, code..."
              className="pl-9 h-11 rounded-xl border-slate-200 dark:border-slate-700 bg-slate-50/50 dark:bg-slate-800/50 focus-visible:ring-slate-900 dark:focus-visible:ring-slate-300"
            />
          </div>

          <Select value={categoryFilter} onValueChange={setCategoryFilter}>
            <SelectTrigger
              aria-label="Filtrer par type de demande"
              className="h-11 rounded-xl border-slate-200 dark:border-slate-700 bg-slate-50/50 dark:bg-slate-800/50"
            >
              <SelectValue placeholder="Type de demande" />
            </SelectTrigger>
            <SelectContent>
              {CATEGORY_OPTIONS.map((option) => (
                <SelectItem key={option.value} value={option.value}>
                  {option.label}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>

          <Select value={statusFilter} onValueChange={setStatusFilter}>
            <SelectTrigger
              aria-label="Filtrer par statut"
              className="h-11 rounded-xl border-slate-200 dark:border-slate-700 bg-slate-50/50 dark:bg-slate-800/50"
            >
              <SelectValue placeholder="Statut" />
            </SelectTrigger>
            <SelectContent>
              {STATUS_OPTIONS.map((option) => (
                <SelectItem key={option.value} value={option.value}>
                  {option.label}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>

        <div className="flex items-center justify-between mt-4 px-1">
          <p className="text-xs font-medium text-slate-500 dark:text-slate-400">
            {filtered.length} demande{filtered.length > 1 ? "s" : ""} affichée
            {filtered.length > 1 ? "s" : ""}
            {isFetching && !isLoading ? " · actualisation..." : ""}
          </p>
          {unreadCount > 0 && (
            <p className="text-xs font-bold text-rose-600 dark:text-rose-400">
              {unreadCount} non lue{unreadCount > 1 ? "s" : ""}
            </p>
          )}
        </div>
      </Card>

      {isLoading ? (
        <div className="grid gap-4">
          {Array.from({ length: 4 }).map((_, index) => (
            <Card
              key={index}
              className="p-6 rounded-2xl border-slate-100 dark:border-slate-800 shadow-sm"
            >
              <div className="flex items-start justify-between gap-4">
                <div className="space-y-3 flex-1">
                  <Skeleton className="h-4 w-44" />
                  <Skeleton className="h-3 w-64" />
                  <Skeleton className="h-3 w-full" />
                  <Skeleton className="h-3 w-5/6" />
                </div>
                <Skeleton className="h-6 w-20" />
              </div>
            </Card>
          ))}
        </div>
      ) : isError ? (
        <Card className="p-16 text-center border-dashed border-2 bg-rose-50/40 dark:bg-rose-950/30 rounded-2xl">
          <AlertCircle className="w-12 h-12 text-rose-300 dark:text-rose-700 mx-auto mb-4" />
          <h3 className="text-lg font-bold text-slate-700 dark:text-slate-200">
            Une erreur est survenue
          </h3>
          <p className="text-sm text-slate-500 dark:text-slate-400 mt-1 mb-6">
            Les demandes n&apos;ont pas pu être chargées.
          </p>
          <Button
            variant="outline"
            onClick={() => refetch()}
            className="rounded-xl font-semibold"
          >
            <RefreshCw className="w-4 h-4" />
            Réessayer
          </Button>
        </Card>
      ) : filtered.length === 0 ? (
        <Card className="p-20 text-center border-dashed border-2 bg-slate-50/50 dark:bg-slate-900/50 rounded-2xl">
          <Inbox className="w-16 h-16 text-slate-200 dark:text-slate-700 mx-auto mb-4" />
          <h3 className="text-xl font-bold text-slate-500 dark:text-slate-400">
            Aucune demande à afficher
          </h3>
          <p className="text-sm text-slate-500 dark:text-slate-400 mt-2">
            Modifiez les filtres ou la recherche pour élargir les résultats.
          </p>
        </Card>
      ) : (
        <div className="grid gap-4">
          {filtered.map((contact) => {
            const categoryMeta = getCategoryMeta(contact.category);
            const statusMeta = getStatusMeta(contact.status);
            const isUnread = contact.status === "UNREAD" || contact.status === "NOUVEAU";
            const isUpdating =
              updateStatus.isPending && updateStatus.variables?.id === contact.id;

            return (
              <Card
                key={contact.id}
                className={cn(
                  "p-6 rounded-2xl border-slate-100 dark:border-slate-800 shadow-sm hover:shadow-md transition-shadow relative overflow-hidden",
                  isUnread ? "bg-white dark:bg-slate-900" : "bg-slate-50/60 dark:bg-slate-900/50"
                )}
              >
                <span
                  className={cn(
                    "absolute top-0 left-0 h-full w-1.5",
                    isUnread ? "bg-rose-500" : "bg-emerald-500"
                  )}
                />

                <div className="flex flex-col gap-4 pl-2">
                  <div className="flex flex-wrap items-start justify-between gap-3">
                    <div className="space-y-1 min-w-0">
                      <div className="flex items-center gap-2 flex-wrap">
                        <h3
                          className={cn(
                            "text-lg  truncate",
                            isUnread
                              ? "font-bold text-slate-900 dark:text-slate-100"
                              : "font-bold text-slate-700 dark:text-slate-200"
                          )}
                        >
                          {getDisplayName(contact)}
                        </h3>
                        <Badge
                          variant="outline"
                          className={cn(
                            "text-xs font-bold px-2 py-0.5",
                            categoryMeta.className
                          )}
                        >
                          {categoryMeta.label}
                        </Badge>
                      </div>
                      <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs font-medium text-slate-500 dark:text-slate-400">
                        <span className="inline-flex items-center gap-1.5">
                          <Mail className="w-3.5 h-3.5 text-slate-400 dark:text-slate-400" />
                          <a
                            href={contact.email ? `mailto:${contact.email}` : "#"}
                            className="hover:text-slate-900 dark:text-slate-100 hover:underline"
                          >
                            {getDisplayEmail(contact)}
                          </a>
                        </span>
                        {contact.phone && (
                          <span className="inline-flex items-center gap-1.5">
                            <Phone className="w-3.5 h-3.5 text-slate-400 dark:text-slate-400" />
                            <a
                              href={`tel:${contact.phone}`}
                              className="hover:text-slate-900 dark:text-slate-100 hover:underline"
                            >
                              {contact.phone}
                            </a>
                          </span>
                        )}
                      </div>
                    </div>

                    <Badge
                      variant="outline"
                      className={cn(
                        "text-xs font-bold px-2.5 py-1 shrink-0 inline-flex items-center gap-1.5",
                        statusMeta.className
                      )}
                    >
                      <span
                        className={cn(
                          "w-1.5 h-1.5 rounded-full",
                          statusMeta.dot
                        )}
                      />
                      {statusMeta.label}
                    </Badge>
                  </div>

                  {contact.subject && (
                    <p className="text-sm font-semibold text-slate-700 dark:text-slate-200">
                      {contact.subject}
                    </p>
                  )}

                  {contact.motif && (
                    <p className="text-sm font-medium text-rose-700 dark:text-rose-300">
                      Motif : {contact.motif}
                    </p>
                  )}

                  {contact.codeAttestation && (
                    <p className="text-sm font-mono text-sky-700 dark:text-sky-300">
                      Code : {contact.codeAttestation}
                    </p>
                  )}

                  {contact.category === "FORMATION_INSCRIPTION" && (
                    <div className="flex flex-wrap items-center gap-2 text-xs">
                      <span className="font-medium text-slate-600 dark:text-slate-300">
                        Formation : {contact.formation?.name ?? "Non liée"}
                      </span>
                      {contact.accountStatus && (
                        <>
                          <Badge variant="outline" className={cn("px-2 py-0.5", contact.accountStatus.hasAccount ? "bg-emerald-50 text-emerald-700 border-emerald-100 dark:bg-emerald-950 dark:text-emerald-300 dark:border-emerald-900" : "bg-slate-50 text-slate-600 border-slate-200 dark:bg-slate-800 dark:text-slate-300 dark:border-slate-700")}>
                            {contact.accountStatus.hasAccount ? "Compte créé" : "Pas de compte"}
                          </Badge>
                          <Badge variant="outline" className={cn("px-2 py-0.5", contact.accountStatus.emailVerified ? "bg-emerald-50 text-emerald-700 border-emerald-100 dark:bg-emerald-950 dark:text-emerald-300 dark:border-emerald-900" : "bg-amber-50 text-amber-700 border-amber-100 dark:bg-amber-950 dark:text-amber-300 dark:border-amber-900")}>
                            {contact.accountStatus.emailVerified ? "Email vérifié" : "Email non vérifié"}
                          </Badge>
                          <Badge variant="outline" className={cn("px-2 py-0.5", contact.accountStatus.fsaCodeGenerated ? "bg-emerald-50 text-emerald-700 border-emerald-100 dark:bg-emerald-950 dark:text-emerald-300 dark:border-emerald-900" : "bg-slate-50 text-slate-600 border-slate-200 dark:bg-slate-800 dark:text-slate-300 dark:border-slate-700")}>
                            {contact.accountStatus.fsaCodeGenerated ? "Code FSA généré" : "Code FSA non généré"}
                          </Badge>
                          <Badge variant="outline" className={cn("px-2 py-0.5", contact.accountStatus.fsaCodeSent ? "bg-emerald-50 text-emerald-700 border-emerald-100 dark:bg-emerald-950 dark:text-emerald-300 dark:border-emerald-900" : "bg-amber-50 text-amber-700 border-amber-100 dark:bg-amber-950 dark:text-amber-300 dark:border-amber-900")}>
                            {contact.accountStatus.fsaCodeSent ? "Code envoyé" : "Code non envoyé"}
                          </Badge>
                        </>
                      )}
                    </div>
                  )}

                  <p className="text-sm text-slate-500 dark:text-slate-400 leading-relaxed line-clamp-2">
                    {contact.message}
                  </p>

                  <div className="flex flex-wrap items-center justify-between gap-3 pt-2 border-t border-slate-100 dark:border-slate-800">
                    <span className="inline-flex items-center gap-1.5 text-xs font-medium text-slate-500 dark:text-slate-400">
                      <Clock className="w-3.5 h-3.5" />
                      Reçu le {formatDate(contact.createdAt)}
                    </span>

                    <div className="flex items-center gap-1.5">
                      <Button
                        variant="ghost"
                        size="sm"
                        onClick={() => setDetailContact(contact)}
                        className="rounded-lg font-semibold text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-slate-100 dark:text-slate-100"
                      >
                        <Eye className="w-4 h-4" />
                        Voir le message
                      </Button>
                      <Button
                        variant="ghost"
                        size="sm"
                        onClick={() => handleToggleStatus(contact)}
                        disabled={isUpdating}
                        className="rounded-lg font-semibold text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-slate-100 dark:text-slate-100"
                      >
                        {isUpdating ? (
                          <Loader2 className="w-4 h-4 animate-spin" />
                        ) : isUnread ? (
                          <MailOpen className="w-4 h-4" />
                        ) : (
                          <Mail className="w-4 h-4" />
                        )}
                        {isUnread ? "Marquer comme lu" : "Marquer comme non lu"}
                      </Button>
                      <Button
                        variant="ghost"
                        size="sm"
                        onClick={() => setDeleteTarget(contact)}
                        className="rounded-lg font-semibold text-rose-600 dark:text-rose-400 hover:text-rose-700 hover:bg-rose-50 dark:hover:bg-rose-950"
                      >
                        <Trash2 className="w-4 h-4" />
                        Supprimer
                      </Button>
                    </div>
                  </div>
                </div>
              </Card>
            );
          })}
        </div>
      )}

      <Dialog
        open={detailContact !== null}
        onOpenChange={(open) => {
          if (!open) setDetailContact(null);
        }}
      >
        <DialogContent className="max-h-[90vh] max-w-2xl overflow-y-auto rounded-2xl">
          {detailContact && (
            <>
              <DialogHeader className="space-y-3 pr-6">
                <div className="flex items-center gap-2 flex-wrap">
                  <Badge
                    variant="outline"
                    className={cn(
                      "text-xs font-bold px-2 py-0.5",
                      getCategoryMeta(detailContact.category).className
                    )}
                  >
                    {getCategoryMeta(detailContact.category).label}
                  </Badge>
                  <Badge
                    variant="outline"
                    className={cn(
                      "text-xs font-bold px-2.5 py-1",
                      getStatusMeta(detailContact.status).className
                    )}
                  >
                    {getStatusMeta(detailContact.status).label}
                  </Badge>
                </div>
                <DialogTitle className="text-xl font-bold text-slate-900 dark:text-slate-100 text-left">
                  {detailContact.subject || "Demande sans sujet"}
                </DialogTitle>
                <DialogDescription className="text-left">
                  Reçu le {formatDate(detailContact.createdAt)}
                </DialogDescription>
              </DialogHeader>

              <div className="grid gap-3 rounded-xl bg-slate-50 dark:bg-slate-800/60 p-4 border border-slate-100 dark:border-slate-700">
                <div className="flex items-center gap-2 text-sm text-slate-700 dark:text-slate-200">
                  <UserIcon className="w-4 h-4 text-slate-400 dark:text-slate-400 shrink-0" />
                  <span className="font-semibold">{getDisplayName(detailContact)}</span>
                </div>
                <div className="flex items-center gap-2 text-sm text-slate-700 dark:text-slate-200">
                  <Mail className="w-4 h-4 text-slate-400 dark:text-slate-400 shrink-0" />
                  <a
                    href={detailContact.email ? `mailto:${detailContact.email}` : "#"}
                    className="hover:underline"
                  >
                    {getDisplayEmail(detailContact)}
                  </a>
                </div>
                {detailContact.phone && (
                  <div className="flex items-center gap-2 text-sm text-slate-700 dark:text-slate-200">
                    <Phone className="w-4 h-4 text-slate-400 dark:text-slate-400 shrink-0" />
                    <a
                      href={`tel:${detailContact.phone}`}
                      className="hover:underline"
                    >
                      {detailContact.phone}
                    </a>
                  </div>
                )}
                {detailContact.motif && (
                  <div className="flex items-center gap-2 text-sm text-slate-700 dark:text-slate-200">
                    <AlertCircle className="w-4 h-4 text-rose-500 shrink-0" />
                    <span className="font-medium text-rose-700 dark:text-rose-300">
                      Motif : {detailContact.motif}
                    </span>
                  </div>
                )}
                {detailContact.codeAttestation && (
                  <div className="flex items-center gap-2 text-sm text-slate-700 dark:text-slate-200">
                    <Calendar className="w-4 h-4 text-sky-500 shrink-0" />
                    <span className="font-mono text-sky-700 dark:text-sky-300">
                      Code attestation : {detailContact.codeAttestation}
                    </span>
                  </div>
                )}
                {detailContact.category === "FORMATION_INSCRIPTION" && (
                  <div className="space-y-2 text-sm text-slate-700 dark:text-slate-200">
                    <div className="flex items-center gap-2">
                      <BookOpen className="w-4 h-4 text-slate-400 dark:text-slate-400 shrink-0" />
                      <span>Formation : <span className="font-semibold">{detailContact.formation?.name ?? "Non liée"}</span></span>
                    </div>
                    {detailContact.accountStatus && (
                      <div className="flex flex-wrap gap-2 pl-6">
                        <Badge variant="outline" className={cn("px-2 py-0.5", detailContact.accountStatus.hasAccount ? "bg-emerald-50 text-emerald-700 border-emerald-100 dark:bg-emerald-950 dark:text-emerald-300 dark:border-emerald-900" : "bg-slate-50 text-slate-600 border-slate-200 dark:bg-slate-800 dark:text-slate-300 dark:border-slate-700")}>
                          {detailContact.accountStatus.hasAccount ? "Compte créé" : "Pas de compte"}
                        </Badge>
                        <Badge variant="outline" className={cn("px-2 py-0.5", detailContact.accountStatus.emailVerified ? "bg-emerald-50 text-emerald-700 border-emerald-100 dark:bg-emerald-950 dark:text-emerald-300 dark:border-emerald-900" : "bg-amber-50 text-amber-700 border-amber-100 dark:bg-amber-950 dark:text-amber-300 dark:border-amber-900")}>
                          {detailContact.accountStatus.emailVerified ? "Email vérifié" : "Email non vérifié"}
                        </Badge>
                        <Badge variant="outline" className={cn("px-2 py-0.5", detailContact.accountStatus.fsaCodeGenerated ? "bg-emerald-50 text-emerald-700 border-emerald-100 dark:bg-emerald-950 dark:text-emerald-300 dark:border-emerald-900" : "bg-slate-50 text-slate-600 border-slate-200 dark:bg-slate-800 dark:text-slate-300 dark:border-slate-700")}>
                          {detailContact.accountStatus.fsaCodeGenerated ? "Code FSA généré" : "Code FSA non généré"}
                        </Badge>
                        <Badge variant="outline" className={cn("px-2 py-0.5", detailContact.accountStatus.fsaCodeSent ? "bg-emerald-50 text-emerald-700 border-emerald-100 dark:bg-emerald-950 dark:text-emerald-300 dark:border-emerald-900" : "bg-amber-50 text-amber-700 border-amber-100 dark:bg-amber-950 dark:text-amber-300 dark:border-amber-900")}>
                          {detailContact.accountStatus.fsaCodeSent ? "Code envoyé" : "Code non envoyé"}
                        </Badge>
                        <Badge variant="outline" className={cn("px-2 py-0.5", detailContact.accountStatus.fsaCodeConfirmed ? "bg-emerald-50 text-emerald-700 border-emerald-100 dark:bg-emerald-950 dark:text-emerald-300 dark:border-emerald-900" : "bg-slate-50 text-slate-600 border-slate-200 dark:bg-slate-800 dark:text-slate-300 dark:border-slate-700")}>
                          {detailContact.accountStatus.fsaCodeConfirmed ? "Code confirmé" : "Code non confirmé"}
                        </Badge>
                      </div>
                    )}
                  </div>
                )}
                <div className="flex items-center gap-2 text-sm text-slate-700 dark:text-slate-200">
                  <Calendar className="w-4 h-4 text-slate-400 dark:text-slate-400 shrink-0" />
                  {formatDate(detailContact.createdAt)}
                </div>
              </div>

              <div className="space-y-2">
                <p className="text-xs font-bold text-slate-400">
                  Message
                </p>
                <div className="max-h-[40vh] overflow-y-auto rounded-xl bg-slate-900 dark:bg-slate-950 text-slate-100 p-5 text-sm leading-relaxed whitespace-pre-wrap">
                  {detailContact.message}
                </div>
              </div>

              <DialogFooter className="gap-2 sm:gap-2">
                <Button
                  variant="outline"
                  onClick={() => handleToggleStatus(detailContact)}
                  disabled={
                    updateStatus.isPending &&
                    updateStatus.variables?.id === detailContact.id
                  }
                  className="rounded-xl font-semibold"
                >
                  {detailContact.status === "READ" ? (
                    <Mail className="w-4 h-4" />
                  ) : (
                    <CheckCircle2 className="w-4 h-4" />
                  )}
                  {detailContact.status === "READ"
                    ? "Marquer comme non lu"
                    : "Marquer comme lu"}
                </Button>
                <Button
                  variant="outline"
                  onClick={() => setDeleteTarget(detailContact)}
                  className="rounded-xl font-semibold border-rose-200 dark:border-rose-900 text-rose-600 dark:text-rose-400 hover:bg-rose-50 dark:hover:bg-rose-950 hover:text-rose-700 dark:text-rose-300"
                >
                  <Trash2 className="w-4 h-4" />
                  Supprimer
                </Button>
              </DialogFooter>
            </>
          )}
        </DialogContent>
      </Dialog>

      <AlertDialog
        open={deleteTarget !== null}
        onOpenChange={(open) => {
          if (!open) setDeleteTarget(null);
        }}
      >
        <AlertDialogContent className="rounded-2xl">
          <AlertDialogHeader>
            <AlertDialogTitle>
              Supprimer cette demande ?
            </AlertDialogTitle>
            <AlertDialogDescription>
              La demande de{" "}
              <span className="font-semibold text-slate-700 dark:text-slate-200">
                {deleteTarget ? getDisplayName(deleteTarget) : "cette personne"}
              </span>{" "}
              sera définitivement supprimée. Cette action est irréversible.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel className="rounded-xl font-semibold">
              Annuler
            </AlertDialogCancel>
            <AlertDialogAction
              onClick={(event) => {
                event.preventDefault();
                if (deleteTarget) deleteContact.mutate(deleteTarget.id);
              }}
              disabled={deleteContact.isPending}
              className="rounded-xl font-semibold bg-rose-600 hover:bg-rose-700"
            >
              {deleteContact.isPending && (
                <Loader2 className="w-4 h-4 animate-spin" />
              )}
              Supprimer
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}