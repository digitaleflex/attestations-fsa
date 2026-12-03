import * as React from "react";
import { PublicHeader } from "@/components/PublicHeader";
import { Footer } from "@/components/Footer";
import type { Metadata } from 'next';

const description = 'La Ferme Agro-piscicole Saint André, à Abomey-Calavi au Bénin, propose des formations en pisciculture, agriculture et élevage, des sessions d’examen et des attestations vérifiables.';

export const metadata: Metadata = {
  // `?.trim() ||` (et non `??`) : en Docker l'ARG peut arriver vide, et
  // `new URL("")` ferait échouer le build (`Failed to collect page data`).
  metadataBase: new URL(process.env.NEXT_PUBLIC_APP_URL?.trim() || "https://fsa.eurin.tech"),
  title: {
    default: 'Ferme Agro-piscicole Saint André — Portail officiel',
    template: '%s | FSA',
  },
  description,
  alternates: { canonical: "/" },
  openGraph: {
    type: 'website',
    locale: 'fr_FR',
    siteName: 'Ferme Agro-piscicole Saint André',
    title: 'Ferme Agro-piscicole Saint André — Portail officiel',
    description,
    images: [{ url: '/logo-fsa.png' }],
  },
  twitter: {
    card: 'summary',
    title: 'Ferme Agro-piscicole Saint André — Portail officiel',
    description,
    images: ['/logo-fsa.png'],
  },
}

export default function PublicLayout({ children }: { children: React.ReactNode }) {
  return (
    <div className="public-shell flex min-h-dvh flex-col items-center justify-between font-sans text-brand-ink selection:bg-brand selection:text-white bg-slate-50">
      {/* Navigation Client */}
      <PublicHeader />

      {/* Contenu Principal
          `tabIndex={-1}` JUSTIFIÉ : c'est la cible du lien d'évitement
          « Aller au contenu principal » (WCAG 2.4.1). Un conteneur n'est pas
          focusable par défaut, alors sans cet attribut le lien ne pourrait pas
          y amener le focus et le clavier resterait piégé dans l'en-tête.
          `focus:outline-none` évite l'anneau sur un focus bestowed
          programmatiquement (il n'y a pas d'interaction en cours). */}
      <main id="contenu-principal" tabIndex={-1} className="relative isolate flex w-full flex-1 flex-col items-center justify-center bg-white pt-4 focus:outline-none md:pt-8">
        {children}
      </main>

      {/* Footer réutilisable */}
      <Footer />
    </div>
  );
}
