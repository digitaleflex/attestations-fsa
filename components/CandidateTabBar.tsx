"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { Award, BarChart3, ClipboardList, LayoutDashboard, User } from "lucide-react";
import { CANDIDATE_TABS, isTabActive } from "@/lib/candidate/dashboard";

const ICONS = {
  home: LayoutDashboard,
  exams: ClipboardList,
  results: BarChart3,
  documents: Award,
  profile: User,
} as const;

/**
 * Barre d'onglets du candidat sur téléphone : les 5 destinations principales
 * en un geste, à portée de pouce. Masquée sur grand écran (barre latérale).
 * Respecte la zone de geste des téléphones (`safe-area-inset-bottom`).
 */
export function CandidateTabBar() {
  const pathname = usePathname();
  return (
    <nav
      aria-label="Navigation principale candidat"
      className="fixed inset-x-0 bottom-0 z-40 border-t border-slate-200 bg-white pb-[env(safe-area-inset-bottom)] lg:hidden"
    >
      <ul className="grid grid-cols-5">
        {CANDIDATE_TABS.map((tab) => {
          const Icon = ICONS[tab.key];
          const active = isTabActive(pathname, tab.href);
          return (
            <li key={tab.key}>
              <Link
                href={tab.href}
                aria-current={active ? "page" : undefined}
                className={`flex min-h-14 flex-col items-center justify-center gap-0.5 text-xs font-semibold ${
                  active ? "text-brand-dark" : "text-slate-600"
                }`}
              >
                <Icon className="h-5 w-5" aria-hidden="true" />
                {tab.label}
              </Link>
            </li>
          );
        })}
      </ul>
    </nav>
  );
}
