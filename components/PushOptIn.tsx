"use client";

import { Bell } from "lucide-react";
import { Button } from "@/components/ui/button";
import { usePushNotifications } from "@/hooks/use-push-notifications";

/**
 * Opt-in téléphone (Web Push) — annonce des résultats.
 *
 * Le candidat active les notifications dans SON navigateur : à la prochaine
 * correction, le téléphone reçoit le verdict même application fermée
 * (voir `lib/push.ts` + `correct/route.ts`). Sans activation, l'e-mail et
 * la notification in-app restent les canaux garantis.
 */
export function PushOptIn() {
  const push = usePushNotifications();

  if (!push.isSupported) return null;

  return (
    <div className="flex flex-col sm:flex-row sm:items-center gap-3 justify-between rounded-xl border border-slate-200 bg-slate-50/60 p-4">
      <div>
        <p className="text-sm font-semibold text-slate-800 flex items-center gap-2">
          <Bell className="w-4 h-4 text-brand" aria-hidden="true" /> Résultats annoncés sur mon téléphone
        </p>
        <p className="text-xs text-slate-500 mt-1">
          Recevez le verdict dès la correction, même sans ouvrir l'application. Désactivable dans le navigateur.
        </p>
      </div>
      <Button
        type="button"
        variant={push.isSubscribed ? "ghost" : "outline"}
        onClick={() => push.subscribe()}
        disabled={push.loading || push.isSubscribed}
        className="h-11 shrink-0 gap-2"
      >
        <Bell className="w-4 h-4" aria-hidden="true" />
        {push.loading ? "Activation..." : push.isSubscribed ? "Activées" : "Activer"}
      </Button>
    </div>
  );
}
