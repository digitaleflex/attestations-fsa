"use client";

import * as React from "react";
import {
  Sidebar,
  SidebarContent,
  SidebarHeader,
  SidebarMenu,
  SidebarMenuItem,
  SidebarSeparator,
  SidebarMenuButton,
  SidebarRail,
  SidebarGroup,
  SidebarGroupLabel,
  SidebarGroupContent,
  SidebarMenuBadge,
  useSidebar,
} from "@/components/ui/sidebar";
import {
  LayoutDashboard,
  Users,
  BookOpen,
  FileText,
  Settings,
  LogOut,
  Home,
  AlertCircle,
  ClipboardCheck,
  ClipboardList,
  FileCheck,
  Bell,
  Mail,
  User,
  BarChart3,
  Briefcase,
  Inbox,
  Key,
} from "lucide-react";
import Link from "next/link";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { useQuery } from "@tanstack/react-query";
import { authClient } from "@/lib/auth-client";
import type { PendingCounts } from "@/app/api/admin/pending-counts/route";

interface NavLink {
  href: string;
  label: string;
  icon: React.ComponentType<{ className?: string }>;
  /** File de travail dont le nombre d'éléments « à traiter » est affiché en badge. */
  pendingKey?: keyof PendingCounts;
}

interface NavSection {
  title: string;
  links: NavLink[];
}

const NAV_SECTIONS: NavSection[] = [
  {
    title: "Principal",
    links: [
      { href: "/admin/dashboard", label: "Vue d'ensemble", icon: LayoutDashboard },
    ],
  },
  {
    title: "Formation",
    links: [
      { href: "/admin/users", label: "Candidats", icon: Users },
      { href: "/admin/formations", label: "Formations", icon: BookOpen },
      { href: "/admin/contacts?category=FORMATION_INSCRIPTION", label: "Inscriptions formations", icon: ClipboardList },
      { href: "/admin/exams", label: "Examens", icon: ClipboardCheck },
      { href: "/admin/corrections", label: "Corrections", icon: FileCheck, pendingKey: "corrections" },
      { href: "/admin/submissions", label: "Soumissions", icon: Inbox, pendingKey: "submissions" },
      { href: "/admin/internships", label: "Stages", icon: Briefcase, pendingKey: "internships" },
    ],
  },
  {
    title: "Administration",
    links: [
      { href: "/admin/attestations", label: "Attestations", icon: FileText, pendingKey: "attestations" },
      { href: "/admin/analytics", label: "Analytique", icon: BarChart3 },
      { href: "/admin/codes-fsa", label: "Codes FSA", icon: Key },
      { href: "/admin/reclamations", label: "Réclamations", icon: AlertCircle, pendingKey: "reclamations" },
      { href: "/admin/contacts", label: "Demandes", icon: Mail, pendingKey: "contacts" },
      { href: "/admin/notifications", label: "Notifications", icon: Bell },
    ],
  },
];

const SYSTEM_LINKS: NavLink[] = [
  { href: "/admin/settings", label: "Paramètres", icon: Settings },
  { href: "/admin/profile", label: "Mon profil", icon: User },
  { href: "/", label: "Site public", icon: Home },
];

function isLinkActive(pathname: string | null, href: string, searchParams?: URLSearchParams | null): boolean {
  if (!pathname) return false;
  const [baseHref, query] = href.split("?");
  if (href === "/admin/dashboard") return pathname === href && (!searchParams || !searchParams.toString());
  if (href === "/") return pathname === href;
  if (pathname !== baseHref && !pathname.startsWith(`${baseHref}/`)) return false;
  // Lien avec paramètre de requête : actif seulement si le paramètre correspond.
  if (query) {
    const params = new URLSearchParams(query);
    return params.entries().every(([k, v]) => searchParams?.get(k) === v);
  }
  // Lien « Demandes » (sans paramètre) : actif sur /admin/contacts sans filtre formation.
  if (baseHref === "/admin/contacts") {
    const cat = searchParams?.get("category");
    return !cat || cat === "ALL";
  }
  return true;
}

function formatCount(n: number): string {
  return n > 99 ? "99+" : String(n);
}

function NavItem({
  item,
  pathname,
  searchParams,
  count,
}: {
  item: NavLink;
  pathname: string | null;
  searchParams?: URLSearchParams | null;
  count?: number | null;
}) {
  const Icon = item.icon;
  const pending = typeof count === "number" && count > 0 ? count : 0;
  const isActive = isLinkActive(pathname, item.href, searchParams);
  return (
    <SidebarMenuItem>
      <SidebarMenuButton
        asChild
        isActive={isActive}
        tooltip={item.label}
        className={`min-h-11 transition-all duration-200 border-l-2 ${
          isActive
            ? "bg-brand/10 text-brand border-brand hover:bg-brand/15"
            : "text-slate-600 border-transparent hover:bg-slate-100 dark:text-slate-300 dark:hover:bg-slate-800"
        }`}
      >
        <Link
          href={item.href}
          aria-current={isActive ? "page" : undefined}
          aria-label={pending ? `${item.label}, ${pending} à traiter` : undefined}
        >
          <span className="relative shrink-0">
            <Icon className={`w-4 h-4 ${isActive ? "text-brand" : "text-slate-400 dark:text-slate-500"}`} />
            {/* Repère visible quand la sidebar est repliée (le badge chiffré est masqué). */}
            {pending > 0 && (
              <span
                aria-hidden="true"
                className="absolute -right-1 -top-1 hidden h-2 w-2 rounded-full bg-brand ring-2 ring-white group-data-[collapsible=icon]:block dark:ring-slate-900"
              />
            )}
          </span>
          <span className={`text-sm ${isActive ? "font-semibold" : "font-medium"}`}>{item.label}</span>
        </Link>
      </SidebarMenuButton>
      {pending > 0 && (
        <SidebarMenuBadge
          aria-hidden="true"
          className="bg-brand/10 font-bold text-brand"
        >
          {formatCount(pending)}
        </SidebarMenuBadge>
      )}
    </SidebarMenuItem>
  );
}

export function AdminSidebar({ admin }: { admin: { name?: string | null; email?: string | null } | null | undefined }) {
  const pathname = usePathname();
  const router = useRouter();
  const searchParams = useSearchParams();
  const { state } = useSidebar();

  // Compteurs « à traiter » : rafraîchis toutes les 60 s et au retour sur l'onglet.
  const { data: counts } = useQuery<PendingCounts>({
    queryKey: ["admin-pending-counts"],
    queryFn: async () => {
      const res = await fetch("/api/admin/pending-counts", { credentials: "same-origin" });
      if (!res.ok) throw new Error("pending-counts indisponible");
      return res.json();
    },
    refetchInterval: 60_000,
    staleTime: 30_000,
  });

  const handleLogout = async () => {
    try {
        await authClient.signOut();
        await fetch("/api/auth/logout", { method: "POST" });
        router.push("/admin/login");
        router.refresh();
    } catch {
        // Repli : si la déconnexion échoue en cours de route, un rechargement
        // complet repart d'un état client propre (cache React Query, session
        // Better Auth en mémoire) que router.push ne réinitialise pas.
        window.location.href = "/admin/login";
    }
  };

  return (
    <Sidebar collapsible="icon" className="border-r shadow-sm">
      <SidebarHeader className="h-16 flex flex-row items-center border-b border-slate-100 px-4 py-0 shrink-0 dark:border-slate-800">
        <SidebarHeaderContent state={state} />
      </SidebarHeader>

      <SidebarContent className="flex-1 px-2 py-6 overflow-x-hidden">
        {NAV_SECTIONS.map((section) => (
          <SidebarGroup key={section.title} className="p-0 pb-4">
            <SidebarGroupLabel className="px-3 pb-1.5 text-xs font-bold text-slate-400">
              {section.title}
            </SidebarGroupLabel>
            <SidebarGroupContent>
              <SidebarMenu className="space-y-1">
                {section.links.map((item) => (
                  <NavItem
                    key={item.href}
                    item={item}
                    pathname={pathname}
                    searchParams={searchParams}
                    count={item.pendingKey ? counts?.[item.pendingKey] : null}
                  />
                ))}
              </SidebarMenu>
            </SidebarGroupContent>
          </SidebarGroup>
        ))}

        <SidebarSeparator className="my-3 bg-slate-100 dark:bg-slate-800" />

        {/* Un seul conteneur défilant : sur mobile, les liens « Système »
            restent atteignables avec le reste du menu au lieu d'être poussés
            sous un pied de page fixe qui masquait quatre destinations. */}
        <SidebarGroup className="p-0">
          <SidebarGroupLabel className="px-3 pb-1.5 text-xs font-bold text-slate-400">
            Système
          </SidebarGroupLabel>
          <SidebarGroupContent>
            <SidebarMenu className="space-y-1">
              {SYSTEM_LINKS.map((item) => (
                <NavItem key={item.href} item={item} pathname={pathname} searchParams={searchParams} />
              ))}
              <SidebarMenuItem>
                <SidebarMenuButton
                  onClick={handleLogout}
                  tooltip="Déconnexion"
                  className="min-h-11 text-rose-600 transition-colors hover:bg-rose-50 hover:text-rose-700 dark:hover:bg-rose-950/30"
                >
                  <LogOut className="h-4 w-4 shrink-0" aria-hidden="true" />
                  <span className="text-sm font-medium">Déconnexion</span>
                </SidebarMenuButton>
              </SidebarMenuItem>
            </SidebarMenu>
          </SidebarGroupContent>
        </SidebarGroup>

        {admin && state === "expanded" && (
          <p
            className="mx-1 mt-2 truncate rounded-lg bg-slate-50 px-3 py-2 text-xs font-medium text-slate-600 dark:bg-slate-800 dark:text-slate-200"
            title={admin.name || admin.email || undefined}
          >
            <span className="sr-only">Session active : </span>
            {admin.name || admin.email}
          </p>
        )}
      </SidebarContent>
      <SidebarRail />
    </Sidebar>
  );
}

function SidebarHeaderContent({ state }: { state: string }) {
  const isExpanded = state === "expanded";
  return (
    <div className="flex items-center gap-3 overflow-hidden w-full">
      <div className="shrink-0 w-8 h-8 rounded-lg flex items-center justify-center shadow-sm bg-brand">
        <span className="text-white font-bold text-xs">FSA</span>
      </div>
      {isExpanded && (
        <div className="flex flex-col min-w-0 animate-in fade-in duration-200">
          <span className="text-sm font-bold text-slate-800 truncate leading-none mb-1 dark:text-slate-100">
            Admin FSA
          </span>
          <span className="text-xs text-slate-400 font-semibold truncate leading-none dark:text-slate-500">
            Gestion Centrale
          </span>
        </div>
      )}
    </div>
  );
}
