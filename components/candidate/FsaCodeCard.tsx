"use client";

import Link from "next/link";
import { ArrowRight, Check, Copy, Eye, EyeOff, KeyRound } from "lucide-react";
import { Button } from "@/components/ui/button";

export interface FsaCodeCardProps {
  /** Le serveur confirme un code attribué (jamais la valeur en clair). */
  hasFsaCode: boolean;
  /** Masque renvoyé par l'API (`•••••xxxxx`), `null` si aucun code. */
  masked: string | null;
  /** E-mail vérifié : distingue l'attente de vérification d'un échec d'attribution. */
  emailVerified: boolean;
  /** Code en clair, uniquement après révélation explicite. */
  revealed: string | null;
  revealing: boolean;
  copied: boolean;
  onToggle: () => void;
  onCopy: () => void;
}

/**
 * Bloc de référence « Mon code FSA » (#492) : seule occurrence des actions
 * de révélation et de copie sur le tableau de bord. La valeur en clair
 * n'arrive dans le navigateur qu'après révélation explicite (endpoint
 * audité, `no-store`) et peut être masquée à nouveau.
 */
export function FsaCodeCard({
  hasFsaCode,
  masked,
  emailVerified,
  revealed,
  revealing,
  copied,
  onToggle,
  onCopy,
}: FsaCodeCardProps) {
  return (
    <section
      aria-labelledby="fsa-code-title"
      className="min-w-0 rounded-xl border border-app-line bg-app-surface"
    >
      <div className="border-b border-app-line px-4 py-3 sm:px-5">
        <h2
          id="fsa-code-title"
          className="flex min-w-0 items-center gap-2.5 text-base font-semibold text-app-ink"
        >
          <span
            aria-hidden="true"
            className="inline-block h-3.5 w-1.5 shrink-0 rounded-sm bg-brand"
          />
          Mon code FSA
        </h2>
      </div>
      <div className="px-4 py-4 sm:px-5">
        {hasFsaCode ? (
          <div className="space-y-3">
            <p className="text-sm text-app-muted">
              Votre code personnel, à conserver. Il est masqué par défaut.
            </p>
            <p
              className="break-all font-mono text-base font-bold text-app-ink"
              aria-live="polite"
            >
              {revealed ?? masked ?? "•••••"}
            </p>
            <div className="flex flex-col gap-2 sm:flex-row sm:flex-wrap">
              <Button
                type="button"
                onClick={onToggle}
                disabled={revealing}
                variant={revealed ? "outline" : "default"}
                className="min-h-11 w-full gap-2 font-bold sm:w-auto"
                aria-label={revealed ? "Masquer le code FSA" : "Afficher le code FSA"}
                aria-busy={revealing}
              >
                {revealed ? (
                  <EyeOff className="h-4 w-4 shrink-0" aria-hidden="true" />
                ) : (
                  <Eye className="h-4 w-4 shrink-0" aria-hidden="true" />
                )}
                {revealed ? "Masquer" : "Afficher"}
              </Button>
              <Button
                type="button"
                onClick={onCopy}
                disabled={revealing}
                variant="outline"
                className="min-h-11 w-full gap-2 font-bold sm:w-auto"
                aria-label={copied ? "Code FSA copié" : "Copier mon code FSA"}
              >
                {copied ? (
                  <Check className="h-4 w-4 shrink-0 text-app-success" aria-hidden="true" />
                ) : (
                  <Copy className="h-4 w-4 shrink-0" aria-hidden="true" />
                )}
                {copied ? "Copié" : "Copier"}
              </Button>
            </div>
          </div>
        ) : (
          <div className="flex items-start gap-3">
            <KeyRound
              className="mt-0.5 h-5 w-5 shrink-0 text-app-warning"
              aria-hidden="true"
            />
            <div className="min-w-0">
              <p className="text-sm font-bold text-app-ink">Code FSA non attribué</p>
              {emailVerified ? (
                <>
                  <p className="mt-1 break-words text-sm text-app-muted">
                    L&apos;attribution est en cours. Si ce message persiste,
                    contactez le bureau de la Ferme Saint André.
                  </p>
                  <Link
                    href="/contact"
                    className="mt-2 inline-flex min-h-11 items-center gap-1.5 text-sm font-semibold text-brand-dark hover:underline"
                  >
                    Contacter le support
                    <ArrowRight className="h-4 w-4" aria-hidden="true" />
                  </Link>
                </>
              ) : (
                <>
                  <p className="mt-1 break-words text-sm text-app-muted">
                    Vérifiez votre adresse e-mail : votre code personnel est
                    créé à la vérification.
                  </p>
                  <Link
                    href="/profile"
                    className="mt-2 inline-flex min-h-11 items-center gap-1.5 text-sm font-semibold text-brand-dark hover:underline"
                  >
                    Gérer mon e-mail
                    <ArrowRight className="h-4 w-4" aria-hidden="true" />
                  </Link>
                </>
              )}
            </div>
          </div>
        )}
      </div>
    </section>
  );
}
