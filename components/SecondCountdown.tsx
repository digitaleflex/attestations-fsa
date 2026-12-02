// components/SecondCountdown.tsx
// Compte à rebours à la seconde pour les cartes d'examen (dont blancs).
//
// - tick réel toutes les secondes (recalcul sur l'heure réelle, pas d'accumulation
//   de dérive) ; `tabular-nums` pour éviter le saut de mise en page à chaque seconde.
// - accessibilité : chiffres `aria-hidden`, phrase live polie mise à jour à la
//   minute seulement (60 annonces/min rendraient la carte inutilisable au lecteur).
// - style plat (bordures nettes, sans ombres) cohérent avec les cartes candidat.
"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import {
  describeCountdown,
  getCountdownParts,
  padCountdown,
} from "@/lib/exams/schedule-ui";
import { cn } from "@/lib/utils";

interface SecondCountdownProps {
  /** Échéance ISO (ouverture ou démarrage selon le contexte). */
  target: string;
  /** Libellé court affiché au-dessus ("Ouverture dans", "Début dans"). */
  label?: string;
  /** Classes du conteneur. */
  className?: string;
}

export function SecondCountdown({
  target,
  label = "Ouverture dans",
  className,
}: SecondCountdownProps) {
  const targetDate = useMemo(() => {
    const d = new Date(target);
    return Number.isNaN(d.getTime()) ? null : d;
  }, [target]);

  const [nowMs, setNowMs] = useState(() => Date.now());
  useEffect(() => {
    if (!targetDate) return;
    const id = setInterval(() => setNowMs(Date.now()), 1000);
    return () => clearInterval(id);
  }, [targetDate]);

  const parts = useMemo(
    () => (targetDate ? getCountdownParts(targetDate, new Date(nowMs)) : null),
    [targetDate, nowMs],
  );

  // Annonce lecteur d'écran : une fois par minute suffit.
  const [announcement, setAnnouncement] = useState("");
  const lastMinute = useRef<number | null>(null);
  useEffect(() => {
    if (!parts || parts.isPast) return;
    if (lastMinute.current === parts.minutes) return;
    lastMinute.current = parts.minutes;
    setAnnouncement(describeCountdown(parts, label));
  }, [parts, label]);

  if (!targetDate || !parts || parts.isPast) return null;

  const imminent = parts.totalMs <= 60 * 60 * 1000;
  const cells: Array<[number, string]> = [
    [parts.days, "jours"],
    [parts.hours, "heures"],
    [parts.minutes, "min"],
    [parts.seconds, "sec"],
  ];

  return (
    <div className={cn("w-full", className)} role="timer" aria-label={`${label} : ${announcement}`}>
      <p className="mb-2 flex items-center gap-1.5 text-xs font-bold text-brand-muted">
        {imminent && (
          <span aria-hidden="true" className="relative flex h-2 w-2">
            <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-brand opacity-60" />
            <span className="relative inline-flex h-2 w-2 rounded-full bg-brand" />
          </span>
        )}
        {label}
      </p>
      <div className="grid grid-cols-4 gap-1.5 sm:gap-2" aria-hidden="true">
        {cells.map(([value, unit]) => (
          <div
            key={unit}
            className={cn(
              "rounded-xl border bg-white px-1 py-2 text-center sm:py-2.5",
              imminent ? "border-brand/30" : "border-slate-200",
            )}
          >
            <span
              className={cn(
                "block font-mono text-lg font-bold leading-none tabular-nums sm:text-2xl",
                imminent ? "text-brand-dark" : "text-brand-ink",
              )}
            >
              {padCountdown(value)}
            </span>
            <span className="mt-1 block text-[11px] font-bold text-brand-muted">
              {unit}
            </span>
          </div>
        ))}
      </div>
      <p className="sr-only" aria-live="polite" aria-atomic="true">
        {announcement}
      </p>
    </div>
  );
}
