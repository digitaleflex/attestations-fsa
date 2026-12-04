"use client";

import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { Card } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import {
  Bell,
  CheckCheck,
  ExternalLink,
  Filter,
  FileCheck2,
  FileX2,
  Trophy,
  Briefcase,
  PencilLine,
  TriangleAlert,
  MessageCircleReply,
  Info,
} from "lucide-react";
import {
  CandidateEmptyState,
  CandidateErrorState,
  CandidateLoading,
} from "@/components/CandidateStates";
import { useRouter } from "next/navigation";
import { useState } from "react";

export default function NotificationsPage() {
  const router = useRouter();
  const queryClient = useQueryClient();
  const [filter, setFilter] = useState<"all" | "unread">("all");

  const { data, isLoading, isError, isFetching, refetch } = useQuery({
    queryKey: ["user-notifications", filter],
    queryFn: async () => {
      const res = await fetch(`/api/user/notifications?limit=100&${filter === "unread" ? "unread=true" : ""}`);
      // Une panne réseau ne doit JAMAIS être rendue comme « aucune
      // notification » : on remonte l'erreur, l'écran d'erreur avec retry
      // prend le relais.
      if (!res.ok) {
        if (res.status === 401) router.push("/auth");
        throw new Error(
          res.status === 401
            ? "Session expirée"
            : "Erreur lors du chargement des notifications",
        );
      }
      return res.json();
    },
    // 4 req/min/onglet même caché : espacé à 60 s, recalcul au focus.
    refetchInterval: 60_000,
    staleTime: 30_000,
    refetchIntervalInBackground: false,
  });

  const markReadMutation = useMutation({
    mutationFn: async (notificationId: string) => {
      return fetch("/api/user/notifications", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ notificationId }),
      });
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["user-notifications"] });
    },
  });

  const markAllReadMutation = useMutation({
    mutationFn: async () => {
      return fetch("/api/user/notifications", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ markAllRead: true }),
      });
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["user-notifications"] });
    },
  });

  const TYPE_ICONS = {
    ATTESTATION_VALIDATED: FileCheck2,
    ATTESTATION_REJECTED: FileX2,
    EXAM_RESULT_PUBLISHED: Trophy,
    INTERNSHIP_ACCEPTED: Briefcase,
    INTERNSHIP_REJECTED: Briefcase,
    CORRECTION_APPROVED: PencilLine,
    CORRECTION_REJECTED: TriangleAlert,
    SUPPORT_REPLY: MessageCircleReply,
  } as const;

  const getTypeIcon = (type: string) => {
    return (TYPE_ICONS as Record<string, typeof Info>)[type] ?? Info;
  };

  const getTypeLabel = (type: string) => {
    switch (type) {
      case "ATTESTATION_VALIDATED": return "Attestation validée";
      case "ATTESTATION_REJECTED": return "Attestation rejetée";
      case "EXAM_RESULT_PUBLISHED": return "Résultat publié";
      case "INTERNSHIP_ACCEPTED": return "Stage accepté";
      case "INTERNSHIP_REJECTED": return "Stage rejeté";
      case "CORRECTION_APPROVED": return "Correction approuvée";
      case "CORRECTION_REJECTED": return "Correction rejetée";
      case "SUPPORT_REPLY": return "Réponse du support";
      default: return "Information";
    }
  };

  const formatRelativeTime = (dateStr: string) => {
    const date = new Date(dateStr);
    const now = new Date();
    const diffMs = now.getTime() - date.getTime();
    const diffMin = Math.floor(diffMs / 60000);
    const diffHours = Math.floor(diffMin / 60);
    const diffDays = Math.floor(diffHours / 24);

    if (diffMin < 1) return "À l'instant";
    if (diffMin < 60) return `Il y a ${diffMin}min`;
    if (diffHours < 24) return `Il y a ${diffHours}h`;
    if (diffDays < 7) return `Il y a ${diffDays}j`;
    return date.toLocaleDateString("fr-FR", { timeZone: "Africa/Porto-Novo", day: "2-digit", month: "long", year: "numeric" });
  };

  const handleNotificationClick = async (notif: any) => {
    if (!notif.isRead) {
      await markReadMutation.mutateAsync(notif.id);
    }
    if (notif.link) {
      router.push(notif.link);
    }
  };

  const notifications = data?.notifications || [];
  const unreadCount = data?.unreadCount || 0;

  // En-tête réutilisé dans les états nominal, d'erreur et de chargement :
  // le titre de la page ne disparaît jamais.
  const headerCard = (
    <Card className="p-6 sm:p-8 bg-app-surface border border-app-line shadow-none">
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-6 relative z-10">
        <div className="space-y-2">
          <Badge className="bg-brand/5 text-brand border border-brand/20 px-3 py-1 text-xs font-bold mb-2">
            Centre de notifications
          </Badge>
          <div className="flex items-center gap-3">
            <Bell className="w-8 h-8 text-brand" aria-hidden="true" />
            <h1 className="text-2xl sm:text-3xl font-bold tracking-tight text-app-ink">Notifications</h1>
          </div>
          <p className="text-app-muted font-medium">
            {unreadCount > 0
              ? `Vous avez ${unreadCount} notification${unreadCount > 1 ? "s" : ""} non lue${unreadCount > 1 ? "s" : ""}`
              : "Toutes vos notifications sont à jour"}
          </p>
        </div>
        {unreadCount > 0 && (
          <Button
            onClick={() => markAllReadMutation.mutate()}
            variant="outline"
            className="rounded-xl px-6 font-bold gap-2 border-app-line"
          >
            <CheckCheck className="w-4 h-4" aria-hidden="true" />
            Tout marquer comme lu
          </Button>
        )}
      </div>
    </Card>
  );

  if (isLoading) {
    return (
      <div className="min-h-dvh bg-app-bg px-4 py-6 text-app-ink sm:px-6 lg:px-8 lg:py-8">
      <div className="mx-auto w-full max-w-6xl space-y-6">
        {headerCard}
        <CandidateLoading label="Chargement de vos notifications…">
          <div className="mt-6 space-y-3" aria-hidden="true">
            {[1, 2, 3, 4].map((i) => (
              <Card key={i} className="p-6 animate-pulse">
                <div className="flex items-start gap-4">
                  <div className="w-12 h-12 rounded-xl bg-app-bg" />
                  <div className="flex-1 space-y-2">
                    <div className="h-4 bg-app-bg rounded w-3/4" />
                    <div className="h-3 bg-app-bg rounded w-1/2" />
                  </div>
                </div>
              </Card>
            ))}
          </div>
        </CandidateLoading>
      </div>
      </div>
    );
  }

  // Panne réseau / serveur : message dédié + relance, distinct de l'état vide.
  if (isError) {
    return (
      <div className="min-h-dvh bg-app-bg px-4 py-6 text-app-ink sm:px-6 lg:px-8 lg:py-8">
      <div className="mx-auto w-full max-w-6xl space-y-6">
        {headerCard}
        <CandidateErrorState
          onRetry={() => {
            void refetch();
          }}
          isRetrying={isFetching}
          title="Impossible de charger vos notifications"
          description="Le serveur n'a pas répondu. Vérifiez votre connexion internet puis relancez le chargement. Vos notifications vous attendront ici."
        />
      </div>
      </div>
    );
  }

  return (
    <div className="min-h-dvh bg-app-bg px-4 py-6 text-app-ink sm:px-6 lg:px-8 lg:py-8">
      <div className="mx-auto w-full max-w-6xl space-y-6">
      {headerCard}

      {/* Filters */}
      <Card className="p-4 bg-app-surface shadow-none border-app-line">
        <div className="flex items-center gap-2 mb-3">
          <Filter className="w-4 h-4 text-app-muted" aria-hidden="true" />
          <span className="text-sm font-semibold text-app-ink">Filtres</span>
        </div>
        <div className="flex flex-wrap gap-2">
          <Button
            variant={filter === "all" ? "default" : "outline"}
            size="sm"
            onClick={() => setFilter("all")}
            className={`min-h-11 ${filter === "all" ? "bg-brand hover:bg-brand-dark" : ""}`}
          >
            Toutes ({data?.notifications?.length || 0})
          </Button>
          <Button
            variant={filter === "unread" ? "default" : "outline"}
            size="sm"
            onClick={() => setFilter("unread")}
            className={`min-h-11 ${filter === "unread" ? "bg-brand hover:bg-brand-dark" : ""}`}
          >
            Non lues ({unreadCount})
          </Button>
        </div>
      </Card>

      {/* Notifications List */}
      {!notifications.length ? (
        <CandidateEmptyState
          icon={<Bell className="h-8 w-8 text-app-muted" aria-hidden="true" />}
          title={
            filter === "unread"
              ? "Aucune notification non lue"
              : "Aucune notification pour le moment"
          }
          description={
            filter === "unread"
              ? "Vous avez lu toutes vos notifications. Basculez sur « Toutes » pour consulter votre historique complet."
              : "Vous serez notifié des mises à jour importantes concernant vos attestations, examens et stages."
          }
          primaryAction={
            filter === "unread"
              ? { label: "Voir toutes les notifications", onClick: () => setFilter("all") }
              : undefined
          }
        />
      ) : (
        <div className="space-y-3">
          {notifications.map((notif: any) => {
            const TypeIcon = getTypeIcon(notif.type);
            const cardClass = `w-full p-5 text-left bg-app-surface shadow-none hover:bg-app-bg transition-colors border border-app-line border-l-4 ${
              !notif.isRead
                ? "border-l-brand bg-brand/5"
                : "border-l-app-line"
            }`;
            const inner = (
              <span className="flex items-start gap-4">
                <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-brand/5 text-brand">
                  <TypeIcon className="h-5 w-5" aria-hidden="true" />
                </span>
                <span className="flex-1 min-w-0">
                  <span className="flex items-center gap-2 mb-1 flex-wrap">
                    <span className={`text-sm ${!notif.isRead ? "font-bold text-app-ink" : "font-semibold text-app-ink"}`}>
                      {notif.title}
                    </span>
                    <Badge variant="outline" className="text-xs font-medium">
                      {getTypeLabel(notif.type)}
                    </Badge>
                    {!notif.isRead && (
                      <span className="h-2 w-2 rounded-full bg-brand flex-shrink-0" aria-label="Non lue" />
                    )}
                  </span>
                  <span className="block text-sm text-app-muted leading-relaxed">{notif.message}</span>
                  <span className="block text-xs text-app-muted font-medium mt-2">{formatRelativeTime(notif.createdAt)}</span>
                </span>
                {notif.link && (
                  <ExternalLink className="w-4 h-4 text-app-muted flex-shrink-0 mt-1" aria-hidden="true" />
                )}
              </span>
            );
            return notif.link ? (
              <Card key={notif.id} className="p-0 overflow-hidden">
                <button
                  type="button"
                  onClick={() => void handleNotificationClick(notif)}
                  aria-label={`${notif.title} — ${getTypeLabel(notif.type)}${notif.isRead ? "" : " — non lue"}`}
                  className={cardClass}
                >
                  {inner}
                </button>
              </Card>
            ) : (
              <Card key={notif.id} className="p-0 overflow-hidden">
                <button
                  type="button"
                  onClick={() => void handleNotificationClick(notif)}
                  aria-label={`${notif.title} — ${getTypeLabel(notif.type)}${notif.isRead ? "" : " — non lue"}`}
                  className={cardClass}
                >
                  {inner}
                </button>
              </Card>
            );
          })}
        </div>
      )}
      </div>
    </div>
  );
}
