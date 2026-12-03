"use client";

import { useState } from "react";
import Link from "next/link";
import {
  ShieldCheck,
  Menu,
  X,
  LogIn,
  ArrowRight,
  UserPlus,
} from "lucide-react";
import { AccountMenu, AccountPanel, useNavAccount } from "@/components/AccountMenu";
import { usePathname } from "next/navigation";
import Image from "next/image";
import {
  Sheet,
  SheetClose,
  SheetContent,
  SheetDescription,
  SheetTitle,
  SheetTrigger,
} from "@/components/ui/sheet";

/**
 * Hauteur réelle de l'en-tête collant : le bouton 44 px impose la hauteur,
 * soit `py-3 + 44 + 1` = 69 px sur mobile et `py-4 + 44 + 1` = 77 px à partir
 * de `md`. Le panneau et son voile démarrent exactement dessous, sans
 * recouvrir le bouton qui sert à refermer.
 */
const HEADER_OFFSET = "top-[69px] md:top-[77px]";
const HEADER_HEIGHT = "max-h-[calc(100dvh_-_69px)] md:max-h-[calc(100dvh_-_77px)]";

export function PublicHeader() {
  const account = useNavAccount();
  const isIn = account.status === "in" || account.status === "in-pending";
  const [open, setOpen] = useState(false);
  const pathname = usePathname();

  const isActive = (path: string) => {
    if (path === "/" && pathname === "/") return true;
    if (path !== "/" && pathname?.startsWith(path)) return true;
    return false;
  };

  const navLinks = [
    { label: "Accueil", href: "/" },
    { label: "Formations", href: "/formations" },
    { label: "Examens", href: "/examens" },
    { label: "Stages", href: "/demande-stage" },
  ];

  // Page d'inscription : navigation allégée (logo + retour + connexion),
  // les menus Formations/Examens/Stages y sont secondaires.
  if (pathname === "/inscription") {
    return (
      <header className="sticky top-0 z-50 flex w-full items-center justify-between border-b border-brand-line/80 bg-white px-4 py-3 shadow-sm md:px-10 md:py-4 lg:px-12">
        <Link href="/" className="flex min-h-11 items-center gap-2.5 rounded-xl md:gap-3" aria-label="Ferme Agro-piscicole Saint André — Accueil">
          <div className="relative h-9 w-9 overflow-hidden rounded-xl shadow-sm md:h-10 md:w-10">
            <Image src="/logo-fsa.png" alt="" fill sizes="40px" className="object-cover" priority />
          </div>
          <div className="flex flex-col">
            <span className="text-xs font-bold leading-none tracking-[-0.02em] text-brand-ink">Ferme Agro-piscicole</span>
            <span className="mt-1 text-xs font-bold leading-none text-brand">Saint André</span>
          </div>
        </Link>
        <div className="flex items-center gap-2">
          <Link href="/" className="hidden h-11 items-center rounded-xl px-3 text-sm font-semibold text-slate-500 transition-colors hover:text-brand-ink sm:inline-flex">
            Retour au portail
          </Link>
          {isIn ? (
            <AccountMenu account={account} />
          ) : (
            <Link href="/auth" className="inline-flex h-11 shrink-0 items-center whitespace-nowrap rounded-xl bg-brand px-5 text-sm font-bold text-white transition-colors hover:bg-brand-dark">
              Se connecter
            </Link>
          )}
        </div>
      </header>
    );
  }

  return (
    <header className="sticky top-0 z-50 flex w-full items-center justify-between border-b border-brand-line/80 bg-white px-4 py-3 shadow-sm md:px-10 md:py-4 lg:px-12">
      <div className="flex items-center gap-3">
        <Link href="/" className="flex min-h-11 items-center gap-2.5 rounded-xl md:gap-3" aria-label="Ferme Agro-piscicole Saint André — Accueil">
          <div className="relative h-9 w-9 overflow-hidden rounded-xl shadow-sm md:h-10 md:w-10">
            <Image src="/logo-fsa.png" alt="" fill sizes="40px" className="object-cover" priority />
          </div>
          <div className="flex flex-col">
            <span className="text-xs font-bold leading-none tracking-[-0.02em] text-brand-ink">Ferme Agro-piscicole</span>
            <span className="mt-1 text-xs font-bold leading-none text-brand">Saint André</span>
          </div>
        </Link>
      </div>

      <nav className="hidden items-center gap-1 rounded-2xl border border-brand-line/70 bg-slate-50/90 p-1 lg:flex" aria-label="Navigation principale">
        {navLinks.map((link) => (
          <Link
            key={link.href}
            href={link.href}
            aria-current={isActive(link.href) ? "page" : undefined}
            className={`inline-flex min-h-11 items-center justify-center gap-2 rounded-xl px-3 text-center text-sm font-bold transition-colors ${isActive(link.href) ? "bg-white text-brand shadow-sm" : "text-slate-500 hover:bg-white/70 hover:text-brand-ink"}`}
          >
            {link.label}
            {isActive(link.href) && <span className="ml-0.5 h-1 w-1 rounded-full bg-brand" aria-hidden="true" />}
          </Link>
        ))}
        <div className="mx-2 h-6 w-px bg-slate-200/50" aria-hidden="true" />
        {isIn ? (
          <AccountMenu account={account} />
        ) : account.status === "loading" ? (
          // Gabarit neutre de la largeur du bouton : aucun saut de mise en page
          // pendant la lecture de la session (visiteur jamais vu).
          <span aria-hidden="true" className="h-11 w-[9rem] rounded-xl bg-slate-100" />
        ) : (
          <Link href="/auth" className="inline-flex min-h-11 items-center gap-2 rounded-xl px-3 text-sm font-bold text-slate-600 transition-colors hover:bg-white hover:text-brand-ink">
            <LogIn className="h-4 w-4" aria-hidden="true" />
            Espace candidat
          </Link>
        )}
        <Link href="/formations/inscription" className="inline-flex min-h-11 items-center gap-2 rounded-xl bg-brand px-3 text-sm font-bold text-white transition-colors hover:bg-brand-dark">
          <UserPlus className="h-4 w-4" aria-hidden="true" />
          Préinscription
        </Link>
        <Link href="/verifier" className="inline-flex min-h-11 items-center gap-2 rounded-xl bg-brand-ink px-3 text-sm font-bold text-white transition-colors hover:bg-brand">
          <ShieldCheck className="h-4 w-4" aria-hidden="true" />
          Vérifier
        </Link>
      </nav>

      <div className="flex items-center gap-3 lg:hidden">
        <Link href="/verifier" className="inline-flex min-h-11 items-center gap-2 rounded-xl bg-brand-ink px-3 text-sm font-bold text-white transition-colors hover:bg-brand">
          <ShieldCheck className="h-5 w-5" aria-hidden="true" />
          Vérifier
        </Link>
        {isIn && <AccountMenu account={account} />}
        <Sheet open={open} onOpenChange={setOpen}>
          <SheetTrigger asChild>
            <button
              type="button"
              aria-label={open ? "Fermer le menu" : "Ouvrir le menu"}
              aria-expanded={open}
              aria-controls="public-mobile-menu"
              className="inline-flex h-11 w-11 items-center justify-center rounded-xl border border-brand-line bg-white text-slate-600 shadow-sm transition-colors hover:bg-slate-50 hover:text-brand-ink"
            >
              {open ? (
                <X className="h-6 w-6" aria-hidden="true" />
              ) : (
                <Menu className="h-6 w-6" aria-hidden="true" />
              )}
            </button>
          </SheetTrigger>
          <SheetContent
            id="public-mobile-menu"
            side="bottom"
            hideCloseButton
            // `side="bottom"` n'apporte que le positionnement sous l'en-tête :
            // le volet reste un panneau déroulant, pas un tiroir plein écran.
            className={`inset-x-0 bottom-auto ${HEADER_OFFSET} ${HEADER_HEIGHT} overflow-y-auto border-b border-brand-line bg-white p-3 shadow-md sm:p-4`}
            overlayClassName={`${HEADER_OFFSET} bg-slate-900/25`}
          >
            <SheetTitle className="sr-only">Menu principal</SheetTitle>
            <SheetDescription className="sr-only">
              Accéder aux pages principales du site.
            </SheetDescription>
            <div className="mb-3 flex justify-end">
              <SheetClose asChild>
                <button
                  type="button"
                  className="inline-flex min-h-11 items-center gap-2 rounded-xl border border-brand-line bg-white px-4 text-sm font-bold text-slate-600 transition-colors hover:bg-slate-50 hover:text-brand-ink"
                >
                  <X className="h-4 w-4" aria-hidden="true" />
                  Fermer le menu
                </button>
              </SheetClose>
            </div>
            <nav aria-label="Navigation mobile" className="grid grid-cols-1 gap-1.5">
              {navLinks.map((link) => (
                <Link
                  key={link.href}
                  href={link.href}
                  aria-current={isActive(link.href) ? "page" : undefined}
                  onClick={() => setOpen(false)}
                  className={`flex min-h-11 items-center justify-between rounded-xl px-4 py-3 text-sm font-bold transition-colors ${isActive(link.href) ? "bg-brand/8 text-brand" : "text-slate-600 hover:bg-slate-50 hover:text-brand-ink"}`}
                >
                  {link.label}
                  {isActive(link.href) && (
                    <ArrowRight className="h-4 w-4 text-brand" aria-hidden="true" />
                  )}
                </Link>
              ))}
              <div className="my-2 h-px bg-slate-100" aria-hidden="true" />
              <Link
                href="/formations/inscription"
                onClick={() => setOpen(false)}
                className="flex min-h-11 items-center justify-between rounded-xl bg-brand/10 px-4 text-sm font-bold text-brand-dark transition-colors hover:bg-brand/20"
              >
                Préinscription
                <ArrowRight className="h-4 w-4" aria-hidden="true" />
              </Link>
              <p className="px-1 pt-1 text-sm font-bold text-brand-ink" id="public-mobile-account-label">
                Espace candidat
              </p>
              {isIn ? (
                <AccountPanel account={account} onNavigate={() => setOpen(false)} />
              ) : (
                <div className="grid grid-cols-2 gap-2" role="group" aria-labelledby="public-mobile-account-label">
                  <Link
                    href="/auth"
                    onClick={() => setOpen(false)}
                    className="flex min-h-11 items-center justify-center gap-2 rounded-xl bg-slate-50 px-3 text-sm font-bold text-slate-600 transition-colors hover:bg-slate-100"
                  >
                    <LogIn className="h-4 w-4" aria-hidden="true" />
                    Connexion
                  </Link>
                  <Link
                    href="/inscription"
                    onClick={() => setOpen(false)}
                    className="flex min-h-11 items-center justify-center gap-2 rounded-xl bg-brand/10 px-3 text-sm font-bold text-brand-dark transition-colors hover:bg-brand/20"
                  >
                    <UserPlus className="h-4 w-4" aria-hidden="true" />
                    Inscription
                  </Link>
                </div>
              )}
              <Link
                href="/verifier"
                onClick={() => setOpen(false)}
                className="flex min-h-11 w-full items-center justify-center gap-2 rounded-xl bg-brand px-4 text-sm font-bold text-white transition-colors hover:bg-brand-dark"
              >
                <ShieldCheck className="h-4 w-4" aria-hidden="true" />
                Vérifier une attestation
              </Link>
            </nav>
          </SheetContent>
        </Sheet>
      </div>
    </header>
  );
}
