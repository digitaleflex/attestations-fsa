"use client";

import * as React from "react";
import { SidebarTrigger, useSidebar } from "@/components/ui/sidebar";
import { cn } from "@/lib/utils";

/**
 * Déclencheur de la sidebar admin.
 *
 * Wrapper local pour garder un seul point d'entrée : la cible tactile
 * (44 px) et le nom accessible viennent de `SidebarTrigger`, l'état
 * `aria-expanded` suit le dispositif réel (tiroir sur mobile, repli
 * sur bureau).
 */
export function AdminSidebarTrigger({ className }: { className?: string }) {
  const { open, openMobile, isMobile } = useSidebar();
  const expanded = isMobile ? openMobile : open;
  return (
    <SidebarTrigger
      aria-label={expanded ? "Fermer le menu" : "Ouvrir le menu"}
      aria-expanded={expanded}
      aria-controls="admin-sidebar-nav"
      className={cn("h-11 w-11 text-slate-600 dark:text-slate-300", className)}
    />
  );
}
