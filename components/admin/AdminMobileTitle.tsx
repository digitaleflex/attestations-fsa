"use client";

import * as React from "react";
import { usePathname } from "next/navigation";

const SEGMENT_LABELS: Record<string, string> = {
  dashboard: "Vue d'ensemble",
  users: "Candidats",
  formations: "Formations",
  exams: "Examens",
  corrections: "Corrections",
  notifications: "Notifications",
  attestations: "Attestations",
  reclamations: "Réclamations",
  contacts: "Demandes",
  "codes-fsa": "Codes FSA",
  settings: "Paramètres",
  profile: "Mon profil",
  submissions: "Soumissions",
  internships: "Stages",
  analytics: "Analytique",
  new: "Nouveau",
  edit: "Modifier",
};

/**
 * Titre compact de la rubrique courante, affiché uniquement sur mobile
 * (le fil d'Ariane complet reste réservé au bureau). Ne duplique aucune
 * règle de navigation : simple lecture du pathname.
 */
export function AdminMobileTitle() {
  const pathname = usePathname();
  const label = React.useMemo(() => {
    const segments = (pathname || "").split("/").filter(Boolean);
    const last = segments[segments.length - 1];
    if (!last || last === "admin") return "Administration";
    return SEGMENT_LABELS[last] ?? "Détail";
  }, [pathname]);
  return (
    <span className="truncate text-sm font-bold text-slate-800 sm:hidden dark:text-slate-100">
      {label}
    </span>
  );
}
