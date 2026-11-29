/**
 * Logique PURE du menu « Mon compte » de la barre de navigation publique.
 * Aucun accès réseau ni React ici : tout est testable à part.
 */

export type AccountLinkKey = "space" | "exams" | "attestations" | "profile" | "admin" | "verify-email";

export interface AccountLink {
  key: AccountLinkKey;
  href: string;
  label: string;
}

/** Le rôle administrateur, tel que Better Auth le porte (casse indifférente). */
export function isAdminRole(role: unknown): boolean {
  return typeof role === "string" && role.trim().toLowerCase() === "admin";
}

/** Initiales (2 lettres au plus) ; repli sur l'e-mail, puis sur un point d'interrogation. */
export function initialsOf(name?: string | null, email?: string | null): string {
  const words = (name ?? "").trim().split(/\s+/).filter(Boolean);
  if (words.length >= 2) {
    return (Array.from(words[0])[0] + Array.from(words[words.length - 1])[0]).toLocaleUpperCase("fr");
  }
  if (words.length === 1) {
    return Array.from(words[0]).slice(0, 2).join("").toLocaleUpperCase("fr");
  }
  const local = (email ?? "").trim();
  return local ? Array.from(local)[0].toLocaleUpperCase("fr") : "?";
}

/**
 * Liens du menu selon le profil. Un administrateur n'a pas d'espace candidat :
 * il va à l'administration ; un candidat dont l'e-mail n'est pas confirmé voit
 * en tête le rappel de le faire (la bannière de vérification est sur son espace).
 */
export function accountLinks(role: unknown, emailVerified: boolean): AccountLink[] {
  if (isAdminRole(role)) {
    return [
      { key: "admin", href: "/admin/dashboard", label: "Administration" },
      { key: "profile", href: "/admin/profile", label: "Mon profil" },
    ];
  }
  const links: AccountLink[] = [
    { key: "space", href: "/dashboard", label: "Mon espace" },
    { key: "exams", href: "/exams", label: "Mes examens" },
    { key: "attestations", href: "/attestations", label: "Mes attestations" },
    { key: "profile", href: "/profile", label: "Mon profil" },
  ];
  return emailVerified
    ? links
    : [{ key: "verify-email", href: "/dashboard", label: "Confirmer mon e-mail" }, ...links];
}

/* ── Mémoire du dernier état connu ───────────────────────────────────────
 * Évite le « clignotement » au chargement : avant que la session soit lue, on
 * sait déjà s'il faut afficher l'avatar (visiteur connecté) ou les boutons.
 * Ce n'est PAS une authentification : seule la session réelle ouvre quoi que ce
 * soit. On ne garde que l'état, le rôle admin et les initiales (jamais le nom
 * ni l'e-mail complets). */

export const SESSION_HINT_KEY = "fsa:session-hint";
export const SESSION_HINT_EVENT = "fsa:session-hint-change";

export interface SessionHint {
  state: "in" | "out";
  admin: boolean;
  initials: string;
}

export function serializeHint(hint: SessionHint): string {
  return JSON.stringify({ v: 1, ...hint });
}

export function parseHint(raw: string | null | undefined): SessionHint | null {
  if (!raw) return null;
  try {
    const value = JSON.parse(raw) as Partial<SessionHint> & { v?: number };
    if (value?.v !== 1) return null;
    if (value.state !== "in" && value.state !== "out") return null;
    return {
      state: value.state,
      admin: value.admin === true,
      initials: typeof value.initials === "string" ? value.initials.slice(0, 2) : "?",
    };
  } catch {
    return null;
  }
}

export type NavAuthStatus = "loading" | "in-pending" | "in" | "out";

/**
 * État d'affichage de la zone « compte » :
 *  - session lue et valide → `in` ;
 *  - session en cours de lecture : on s'appuie sur la mémoire — `in-pending`
 *    (avatar provisoire) si le visiteur était connecté, `out` s'il ne l'était
 *    pas, `loading` (gabarit neutre) sans mémoire ;
 *  - session lue et absente → `out` (session expirée ou déconnexion ailleurs).
 */
export function resolveNavAuthStatus(input: {
  hasSession: boolean;
  isPending: boolean;
  hint: SessionHint | null;
}): NavAuthStatus {
  if (input.hasSession) return "in";
  if (!input.isPending) return "out";
  if (!input.hint) return "loading";
  return input.hint.state === "in" ? "in-pending" : "out";
}
