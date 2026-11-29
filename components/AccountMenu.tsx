"use client";

import * as React from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  Award,
  ClipboardList,
  LayoutDashboard,
  LogOut,
  Mail,
  User,
} from "lucide-react";
import { useSession, signOut } from "@/lib/auth-client";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import {
  SESSION_HINT_EVENT,
  SESSION_HINT_KEY,
  accountLinks,
  initialsOf,
  isAdminRole,
  parseHint,
  resolveNavAuthStatus,
  serializeHint,
  type AccountLinkKey,
  type NavAuthStatus,
} from "@/lib/nav/account";

/* ── Mémoire du dernier état connu (voir lib/nav/account.ts) ─────────────
 * Le stockage peut être indisponible (navigation privée, données bloquées) :
 * chaque accès est protégé et la barre fonctionne sans. */

function readHintRaw(): string | null {
  try {
    return window.localStorage.getItem(SESSION_HINT_KEY);
  } catch {
    return null;
  }
}

function writeHintRaw(raw: string | null): void {
  try {
    if (raw === null) window.localStorage.removeItem(SESSION_HINT_KEY);
    else window.localStorage.setItem(SESSION_HINT_KEY, raw);
    window.dispatchEvent(new Event(SESSION_HINT_EVENT));
  } catch {
    /* stockage indisponible : la barre se contente de la session réelle */
  }
}

function subscribeHint(callback: () => void): () => void {
  // `storage` : une autre fenêtre s'est connectée ou déconnectée.
  window.addEventListener("storage", callback);
  window.addEventListener(SESSION_HINT_EVENT, callback);
  return () => {
    window.removeEventListener("storage", callback);
    window.removeEventListener(SESSION_HINT_EVENT, callback);
  };
}

export interface NavAccount {
  status: NavAuthStatus;
  name: string;
  email: string;
  admin: boolean;
  initials: string;
  emailVerified: boolean;
}

/**
 * État du compte pour la barre de navigation. La session RÉELLE (cookie
 * Better Auth, 30 jours glissants) fait foi ; la mémoire locale ne sert qu'à
 * éviter le clignotement au chargement. Une session expirée ou fermée dans un
 * autre onglet ramène aussitôt l'état « déconnecté ».
 */
export function useNavAccount(): NavAccount {
  const { data, isPending } = useSession();
  const user = data?.user;

  const rawHint = React.useSyncExternalStore(subscribeHint, readHintRaw, () => null);
  const hint = React.useMemo(() => parseHint(rawHint), [rawHint]);

  const admin = user ? isAdminRole((user as { role?: unknown }).role) : (hint?.admin ?? false);
  const initials = user ? initialsOf(user.name, user.email) : (hint?.initials ?? "?");

  React.useEffect(() => {
    if (isPending) return;
    const next = user
      ? serializeHint({ state: "in", admin, initials })
      : serializeHint({ state: "out", admin: false, initials: "?" });
    if (next !== readHintRaw()) writeHintRaw(next);
  }, [isPending, user, admin, initials]);

  return {
    status: resolveNavAuthStatus({ hasSession: Boolean(user), isPending, hint }),
    name: user?.name ?? "",
    email: user?.email ?? "",
    admin,
    initials,
    emailVerified: Boolean(user?.emailVerified),
  };
}

/** Déconnexion complète : Better Auth, cookie historique, mémoire locale, retour accueil. */
function useSignOut() {
  const router = useRouter();
  const [busy, setBusy] = React.useState(false);

  const run = React.useCallback(async () => {
    if (busy) return;
    setBusy(true);
    try {
      await signOut();
      await fetch("/api/auth/logout", { method: "POST" }).catch(() => undefined);
    } catch (error) {
      console.error("[NAV] déconnexion :", error);
    } finally {
      writeHintRaw(serializeHint({ state: "out", admin: false, initials: "?" }));
      setBusy(false);
      router.push("/");
      router.refresh();
    }
  }, [busy, router]);

  return { signOutNow: run, busy };
}

const LINK_ICONS: Record<AccountLinkKey, React.ComponentType<{ className?: string }>> = {
  space: LayoutDashboard,
  admin: LayoutDashboard,
  exams: ClipboardList,
  attestations: Award,
  profile: User,
  "verify-email": Mail,
};

/** Pastille d'initiales : texte blanc sur le rouge de marque (4,78:1). */
function Avatar({ initials, pending }: { initials: string; pending?: boolean }) {
  return (
    <span
      aria-hidden="true"
      className={`inline-flex h-9 w-9 items-center justify-center rounded-full bg-brand text-xs font-extrabold tracking-wide text-white ${pending ? "animate-pulse" : ""}`}
    >
      {initials}
    </span>
  );
}

/**
 * Icône « Mon compte » : remplace Connexion/Inscription (et « Sortie ») quand
 * le visiteur est connecté. Donne accès à son espace sans le déconnecter.
 */
export function AccountMenu({ account }: { account: NavAccount }) {
  const { signOutNow, busy } = useSignOut();
  const links = accountLinks(account.admin ? "admin" : "user", account.emailVerified);
  const pending = account.status === "in-pending";

  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <button
          type="button"
          disabled={pending}
          aria-busy={pending || undefined}
          aria-label={pending ? "Mon compte (chargement)" : "Mon compte"}
          className="relative inline-flex h-11 w-11 items-center justify-center rounded-xl border border-brand-line bg-white shadow-sm transition-colors hover:bg-slate-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand focus-visible:ring-offset-2 disabled:cursor-wait"
        >
          <Avatar initials={account.initials} pending={pending} />
          {!pending && !account.emailVerified && !account.admin && (
            <span
              aria-hidden="true"
              className="absolute right-1 top-1 h-2.5 w-2.5 rounded-full bg-amber-500 ring-2 ring-white"
            />
          )}
        </button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="w-64">
        <DropdownMenuLabel className="space-y-0.5">
          <span className="block truncate text-sm font-bold text-brand-ink">
            {account.name || "Mon compte"}
          </span>
          {account.email && (
            <span className="block truncate text-xs font-medium text-brand-muted">{account.email}</span>
          )}
          {account.admin && (
            <span className="mt-1 inline-block rounded-md bg-brand/10 px-1.5 py-0.5 text-xs font-bold text-brand-dark">
              Administrateur
            </span>
          )}
        </DropdownMenuLabel>
        <DropdownMenuSeparator />
        {links.map((link) => {
          const Icon = LINK_ICONS[link.key];
          return (
            <DropdownMenuItem key={link.key} asChild>
              <Link href={link.href} className="flex min-h-11 cursor-pointer items-center gap-2">
                <Icon className="h-4 w-4 text-brand-muted" aria-hidden="true" />
                {link.label}
              </Link>
            </DropdownMenuItem>
          );
        })}
        <DropdownMenuSeparator />
        <DropdownMenuItem
          disabled={busy}
          onSelect={(event) => {
            event.preventDefault();
            void signOutNow();
          }}
          className="flex min-h-11 cursor-pointer items-center gap-2 text-rose-700 focus:text-rose-700"
        >
          <LogOut className="h-4 w-4" aria-hidden="true" />
          {busy ? "Déconnexion…" : "Se déconnecter"}
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

/** Version « panneau » pour le menu mobile (pas de menu déroulant dans un tiroir). */
export function AccountPanel({
  account,
  onNavigate,
}: {
  account: NavAccount;
  onNavigate?: () => void;
}) {
  const { signOutNow, busy } = useSignOut();
  const links = accountLinks(account.admin ? "admin" : "user", account.emailVerified);

  return (
    <div className="space-y-1.5 rounded-2xl border border-brand-line bg-slate-50/70 p-3" aria-label="Mon compte" role="group">
      <div className="flex items-center gap-3 px-1 pb-2">
        <Avatar initials={account.initials} pending={account.status === "in-pending"} />
        <div className="min-w-0">
          <p className="truncate text-sm font-bold text-brand-ink">{account.name || "Mon compte"}</p>
          {account.email && <p className="truncate text-xs font-medium text-brand-muted">{account.email}</p>}
        </div>
      </div>
      {links.map((link) => {
        const Icon = LINK_ICONS[link.key];
        return (
          <Link
            key={link.key}
            href={link.href}
            onClick={onNavigate}
            className="flex min-h-11 items-center gap-2 rounded-xl px-3 text-xs font-bold tracking-wide text-slate-600 transition-colors hover:bg-white hover:text-brand-ink"
          >
            <Icon className="h-4 w-4" aria-hidden="true" />
            {link.label}
          </Link>
        );
      })}
      <button
        type="button"
        disabled={busy}
        onClick={() => {
          onNavigate?.();
          void signOutNow();
        }}
        className="flex min-h-11 w-full items-center justify-center gap-2 rounded-xl bg-rose-50 px-4 text-xs font-bold tracking-wide text-rose-700 transition-colors hover:bg-rose-100 disabled:opacity-60"
      >
        <LogOut className="h-4 w-4" aria-hidden="true" />
        {busy ? "Déconnexion…" : "Se déconnecter"}
      </button>
    </div>
  );
}
