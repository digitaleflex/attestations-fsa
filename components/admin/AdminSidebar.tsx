"use client";

import * as React from "react";
import {
  Sidebar,
  SidebarContent,
  SidebarFooter,
  SidebarGroup,
  SidebarGroupContent,
  SidebarGroupLabel,
  SidebarHeader,
  SidebarMenu,
  SidebarMenuButton,
  SidebarMenuItem,
  SidebarRail,
  SidebarSeparator,
  useSidebar,
} from "@/components/ui/sidebar";
import {
  Activity,
  AlertCircle,
  BarChart3,
  Bell,
  BookOpen,
  Briefcase,
  ClipboardCheck,
  ClipboardList,
  FileCheck,
  FileText,
  Home,
  Inbox,
  Key,
  LayoutDashboard,
  LogOut,
  Mail,
  ScrollText,
  Settings,
  ShieldCheck,
  User,
  Users,
  X,
} from "lucide-react";
import Link from "next/link";
import Image from "next/image";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { useQuery } from "@tanstack/react-query";
import { authClient } from "@/lib/auth-client";
import { cn } from "@/lib/utils";
import type { PendingCounts } from "@/app/api/admin/pending-counts/route";

interface NavLink {
  href: string;
  label: string;
  icon: React.ComponentType<{ className?: string }>;
  pendingKey?: keyof PendingCounts;
}

interface NavSection {
  title: string;
  links: NavLink[];
}

const NAV_SECTIONS: NavSection[] = [
  {
    title: "Pilotage",
    links: [
      { href: "/admin/dashboard", label: "Vue d'ensemble", icon: LayoutDashboard },
      { href: "/admin/analytics", label: "Analytique", icon: BarChart3 },
    ],
  },
  {
    title: "Pédagogie",
    links: [
      { href: "/admin/users", label: "Candidats", icon: Users },
      { href: "/admin/formations", label: "Formations", icon: BookOpen },
      { href: "/admin/contacts?category=FORMATION_INSCRIPTION", label: "Inscriptions formations", icon: ClipboardList },
      { href: "/admin/exams", label: "Examens", icon: ClipboardCheck },
      { href: "/admin/corrections", label: "Corrections", icon: FileCheck, pendingKey: "corrections" },
      { href: "/admin/submissions", label: "Soumissions", icon: Inbox, pendingKey: "submissions" },
      { href: "/admin/sessions", label: "Sessions actives", icon: Activity, pendingKey: "sessionsOverdue" },
      { href: "/admin/internships", label: "Stages", icon: Briefcase, pendingKey: "internships" },
    ],
  },
  {
    title: "Administration",
    links: [
      { href: "/admin/identities", label: "Identités", icon: ShieldCheck, pendingKey: "identities" },
      { href: "/admin/attestations", label: "Attestations", icon: FileText, pendingKey: "attestations" },
      { href: "/admin/codes-fsa", label: "Codes FSA", icon: Key },
      { href: "/admin/reclamations", label: "Réclamations", icon: AlertCircle, pendingKey: "reclamations" },
      { href: "/admin/contacts", label: "Demandes", icon: Mail, pendingKey: "contacts" },
      { href: "/admin/notifications", label: "Notifications", icon: Bell },
      { href: "/admin/audit", label: "Journal d'audit", icon: ScrollText },
    ],
  },
];

const SYSTEM_LINKS: NavLink[] = [
  { href: "/admin/settings", label: "Paramètres", icon: Settings },
  { href: "/admin/profile", label: "Mon profil", icon: User },
  { href: "/", label: "Site public", icon: Home },
];

function isLinkActive(
  pathname: string | null,
  href: string,
  searchParams?: URLSearchParams | null,
): boolean {
  if (!pathname) return false;
  const [baseHref, query] = href.split("?");
  if (href === "/admin/dashboard") return pathname === href && (!searchParams || !searchParams.toString());
  if (href === "/") return pathname === href;
  if (pathname !== baseHref && !pathname.startsWith(`${baseHref}/`)) return false;
  if (query) {
    const params = new URLSearchParams(query);
    return params.entries().every(([k, v]) => searchParams?.get(k) === v);
  }
  if (baseHref === "/admin/contacts") {
    const cat = searchParams?.get("category");
    return !cat || cat === "ALL";
  }
  return true;
}

function formatCount(n: number): string {
  return n > 99 ? "99+" : String(n);
}

function initialsOf(admin: { name?: string | null; email?: string | null } | null | undefined): string {
  const source = admin?.name?.trim() || admin?.email?.trim() || "FSA";
  const parts = source.split(/[\s@._-]+/).filter(Boolean);
  return (parts[0]?.[0] ?? "F").toUpperCase() + (parts[1]?.[0] ?? "").toUpperCase();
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
  const { isMobile, setOpenMobile } = useSidebar();
  const accessibleLabel = pending
    ? `${item.label}, ${pending} à traiter`
    : item.label;

  return (
    <SidebarMenuItem>
      <SidebarMenuButton
        asChild
        isActive={isActive}
        tooltip={item.label}
        className={cn(
          "group/nav relative min-h-11 gap-3 rounded-xl border border-transparent px-2.5 py-1.5 text-slate-600 transition-colors duration-200 md:min-h-10",
          isActive
            ? "border-brand/20 bg-brand/10 font-semibold text-brand-dark shadow-sm before:absolute before:left-0 before:top-1/2 before:h-5 before:w-1 before:-translate-y-1/2 before:rounded-r-full before:bg-brand before:content-[''] hover:bg-brand/15"
            : "hover:border-slate-200 hover:bg-slate-50 hover:text-slate-900 dark:text-slate-300 dark:hover:border-slate-700 dark:hover:bg-slate-800 dark:hover:text-white",
        )}
      >
        <Link
          href={item.href}
          aria-current={isActive ? "page" : undefined}
          aria-label={accessibleLabel}
          title={item.label}
          onClick={() => {
            if (isMobile) setOpenMobile(false);
          }}
        >
          <span
            className={cn(
              "relative flex h-8 w-8 shrink-0 items-center justify-center rounded-lg transition-colors",
              isActive
                ? "bg-brand text-white shadow-sm"
                : "bg-slate-100 text-slate-500 group-hover/nav:bg-white group-hover/nav:text-brand dark:bg-slate-800 dark:text-slate-400",
            )}
          >
            <Icon className="h-4 w-4" aria-hidden="true" />
            {pending > 0 && (
              <span
                aria-hidden="true"
                className="absolute -right-1 -top-1 hidden h-2 w-2 rounded-full bg-brand ring-2 ring-white group-data-[collapsible=icon]:block dark:ring-slate-900"
              />
            )}
          </span>
          <span className="min-w-0 flex-1 truncate text-sm group-data-[collapsible=icon]:hidden">
            {item.label}
          </span>
          {pending > 0 && (
            <span className="ml-auto rounded-full bg-brand/10 px-2 py-0.5 text-[11px] font-bold text-brand-dark group-data-[collapsible=icon]:hidden">
              {formatCount(pending)}
            </span>
          )}
        </Link>
      </SidebarMenuButton>
    </SidebarMenuItem>
  );
}

function UserCard({
  admin,
  className,
}: {
  admin: { name?: string | null; email?: string | null } | null | undefined;
  className?: string;
}) {
  return (
    <div
      className={cn(
        "mt-2 flex min-h-11 items-center gap-2.5 rounded-xl border border-slate-200/80 bg-slate-50/80 p-1.5 dark:border-slate-700 dark:bg-slate-800/60",
        className,
      )}
    >
      <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-brand text-xs font-bold text-white shadow-sm">
        {initialsOf(admin)}
      </span>
      <div className="min-w-0 group-data-[collapsible=icon]:hidden">
        <p className="truncate text-xs font-semibold text-slate-800 dark:text-slate-100">
          {admin?.name || "Administrateur"}
        </p>
        <p className="truncate text-[11px] text-slate-500 dark:text-slate-400">
          {admin?.email || "Session active"}
        </p>
      </div>
    </div>
  );
}

function SystemSection({
  pathname,
  searchParams,
  admin,
  onLogout,
}: {
  pathname: string | null;
  searchParams?: URLSearchParams | null;
  admin: { name?: string | null; email?: string | null } | null | undefined;
  onLogout: () => void;
}) {
  return (
    <SidebarGroup className="p-0">
      <SidebarGroupLabel className="px-3 pb-1.5 text-xs font-semibold text-slate-500">
        Compte
      </SidebarGroupLabel>
      <SidebarGroupContent>
        <SidebarMenu className="gap-1">
          {SYSTEM_LINKS.map((item) => (
            <NavItem
              key={item.href}
              item={item}
              pathname={pathname}
              searchParams={searchParams}
            />
          ))}
          <SidebarMenuItem>
            <SidebarMenuButton
              tooltip="Déconnexion"
              onClick={onLogout}
              className="min-h-11 gap-3 rounded-xl px-2.5 text-rose-700 transition-colors hover:bg-rose-50 hover:text-rose-800 dark:text-rose-300 dark:hover:bg-rose-950/40"
            >
              <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-rose-50 text-rose-700 dark:bg-rose-950/50 dark:text-rose-300">
                <LogOut className="h-4 w-4" aria-hidden="true" />
              </span>
              <span className="truncate text-sm group-data-[collapsible=icon]:hidden">
                Déconnexion
              </span>
            </SidebarMenuButton>
          </SidebarMenuItem>
        </SidebarMenu>
      </SidebarGroupContent>
      <UserCard admin={admin} />
    </SidebarGroup>
  );
}

function FooterNavItem({
  item,
  pathname,
  searchParams,
}: {
  item: NavLink;
  pathname: string | null;
  searchParams?: URLSearchParams | null;
}) {
  const Icon = item.icon;
  const isActive = isLinkActive(pathname, item.href, searchParams);
  const { isMobile, setOpenMobile } = useSidebar();
  return (
    <SidebarMenuItem>
      <SidebarMenuButton
        asChild
        isActive={isActive}
        tooltip={item.label}
        className={cn(
          "min-h-11 gap-1.5 rounded-lg px-2 text-xs font-semibold group-data-[collapsible=icon]:justify-center group-data-[collapsible=icon]:gap-0 group-data-[collapsible=icon]:px-0 md:min-h-10",
          isActive
            ? "bg-brand/10 text-brand-dark"
            : "text-slate-600 hover:bg-slate-100 hover:text-slate-900 dark:text-slate-300 dark:hover:bg-slate-800 dark:hover:text-white",
        )}
      >
        <Link
          href={item.href}
          aria-current={isActive ? "page" : undefined}
          aria-label={item.label}
          title={item.label}
          onClick={() => {
            if (isMobile) setOpenMobile(false);
          }}
        >
          <Icon className="h-4 w-4 shrink-0" aria-hidden="true" />
          <span className="truncate group-data-[collapsible=icon]:hidden">{item.label}</span>
        </Link>
      </SidebarMenuButton>
    </SidebarMenuItem>
  );
}

function SystemFooter({
  pathname,
  searchParams,
  admin,
  onLogout,
}: {
  pathname: string | null;
  searchParams?: URLSearchParams | null;
  admin: { name?: string | null; email?: string | null } | null | undefined;
  onLogout: () => void;
}) {
  const [settings, profile, publicSite] = SYSTEM_LINKS;

  return (
    <div className="flex flex-col gap-1">
      <SidebarMenu className="grid grid-cols-2 gap-1 group-data-[collapsible=icon]:grid-cols-1">
        {[settings, profile].map((item) => (
          <FooterNavItem
            key={item.href}
            item={item}
            pathname={pathname}
            searchParams={searchParams}
          />
        ))}
      </SidebarMenu>
      {publicSite && (
        <SidebarMenu>
          <FooterNavItem
            item={publicSite}
            pathname={pathname}
            searchParams={searchParams}
          />
        </SidebarMenu>
      )}
      <div className="flex items-center gap-1 group-data-[collapsible=icon]:flex-col">
        <UserCard admin={admin} className="mt-0 flex-1 group-data-[collapsible=icon]:hidden" />
        <SidebarMenuButton
          tooltip="Déconnexion"
          onClick={onLogout}
          className="h-11 w-11 shrink-0 justify-center rounded-xl text-rose-700 transition-colors hover:bg-rose-50 hover:text-rose-800 dark:text-rose-300 dark:hover:bg-rose-950/40"
          aria-label="Déconnexion"
        >
          <LogOut className="h-4 w-4" aria-hidden="true" />
        </SidebarMenuButton>
      </div>
    </div>
  );
}

export function AdminSidebar({
  admin,
}: {
  admin: { name?: string | null; email?: string | null } | null | undefined;
}) {
  const pathname = usePathname();
  const router = useRouter();
  const searchParams = useSearchParams();
  const { state, isMobile, setOpenMobile } = useSidebar();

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
    if (isMobile) setOpenMobile(false);
    try {
      await authClient.signOut();
      await fetch("/api/auth/logout", { method: "POST" });
      router.push("/admin/login");
      router.refresh();
    } catch {
      window.location.href = "/admin/login";
    }
  };

  return (
    <Sidebar
      collapsible="icon"
      className="border-r border-slate-200/80 bg-white shadow-none dark:border-slate-800 dark:bg-slate-950"
    >
      <SidebarHeader className="h-[68px] shrink-0 flex-row items-center gap-2 border-b border-slate-100 px-3 py-0 dark:border-slate-800">
        <Link
          href="/admin/dashboard"
          className="flex min-w-0 flex-1 items-center gap-2.5 rounded-xl p-1 transition-colors hover:bg-slate-50 dark:hover:bg-slate-800"
          aria-label="Administration FSA — Tableau de bord"
          onClick={() => {
            if (isMobile) setOpenMobile(false);
          }}
        >
          <span className="relative flex h-9 w-9 shrink-0 items-center justify-center overflow-hidden rounded-xl bg-white shadow-sm ring-1 ring-brand/10">
            <Image
              src="/logo-fsa.png"
              alt="Logo Ferme Agro-piscicole Saint André"
              fill
              sizes="36px"
              className="object-contain p-0.5"
            />
          </span>
          {state === "expanded" && (
            <span className="min-w-0">
              <span className="block truncate text-sm font-bold leading-tight text-slate-900 dark:text-slate-100">
                Administration
              </span>
              <span className="mt-0.5 block truncate text-xs font-medium leading-tight text-slate-500 dark:text-slate-400">
                Ferme Saint André
              </span>
            </span>
          )}
        </Link>
        <button
          type="button"
          onClick={() => setOpenMobile(false)}
          aria-label="Fermer le menu"
          className="inline-flex h-11 w-11 shrink-0 items-center justify-center rounded-xl text-slate-500 transition-colors hover:bg-slate-100 hover:text-slate-800 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand md:hidden dark:text-slate-400 dark:hover:bg-slate-800 dark:hover:text-slate-100"
        >
          <X className="h-5 w-5" aria-hidden="true" />
        </button>
      </SidebarHeader>

      <SidebarContent id="admin-sidebar-nav" role="navigation" aria-label="Navigation principale" className="flex-1 gap-0 overflow-x-hidden overflow-y-auto px-2 py-3">
        {NAV_SECTIONS.map((section) => (
          <SidebarGroup key={section.title} className="p-0 pb-0">
            <SidebarGroupLabel className="h-5 px-3 pb-0 text-xs font-semibold leading-5 text-slate-500">
              {section.title}
            </SidebarGroupLabel>
            <SidebarGroupContent>
              <SidebarMenu className="gap-1">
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

        <div className="mt-2 md:hidden">
          <SidebarSeparator className="my-2 bg-slate-100 dark:bg-slate-800" />
          <SystemSection
            pathname={pathname}
            searchParams={searchParams}
            admin={admin}
            onLogout={handleLogout}
          />
        </div>
      </SidebarContent>

      <SidebarSeparator className="mx-2 hidden bg-slate-100 md:block dark:bg-slate-800" />

      <SidebarFooter className="hidden shrink-0 border-t border-slate-100 p-2 md:flex dark:border-slate-800">
        <SystemFooter
          pathname={pathname}
          searchParams={searchParams}
          admin={admin}
          onLogout={handleLogout}
        />
      </SidebarFooter>

      <SidebarRail />
    </Sidebar>
  );
}
