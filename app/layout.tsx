import "./globals.css";
import "../components/documents/print.css";
import { Plus_Jakarta_Sans } from "next/font/google";
import { Providers } from "./providers";
import * as React from "react";
import Script from "next/script";
import { headers } from "next/headers";
import { TopLoader } from "@/components/TopLoader";

const inter = Plus_Jakarta_Sans({ subsets: ["latin"], display: "swap" });

// Force all pages to use dynamic rendering instead of static generation
// This prevents build errors with client components that use React hooks
export const dynamic = 'force-dynamic';

export const metadata = {
  title: "FSA - Plateforme d'Attestations",
  description: "Gestion des attestations de formation",
  icons: {
    icon: "/favicon.ico?v=2",
  },
};

export default async function RootLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  // #290 — nonce CSP de la requête (posé par proxy.ts). Sans lui, la CSP
  // `script-src 'nonce-…' 'strict-dynamic'` bloque ce script en ligne et le
  // thème sombre n'est pas appliqué au chargement.
  const nonce = (await headers()).get("x-nonce") ?? undefined;
  return (
    <html lang="fr" suppressHydrationWarning>
      <head>
        <meta name="theme-color" content="#e60023" />
        <script
          nonce={nonce}
          dangerouslySetInnerHTML={{
            __html: `(function(){try{var t=localStorage.getItem('theme');if(t==='dark'){document.documentElement.classList.add('dark');}}catch(e){}})();`,
          }}
        />
      </head>
      <body className={inter.className} suppressHydrationWarning>
        <a href="#contenu-principal" className="skip-link">
          Aller au contenu principal
        </a>
        <Script
          id="sw-cleanup"
          nonce={nonce}
          strategy="afterInteractive"
          dangerouslySetInnerHTML={{
            __html: `
          // Force unregister all service workers to clear old cache issues
          if (typeof window !== 'undefined' && 'serviceWorker' in navigator) {
            navigator.serviceWorker.getRegistrations().then(function(registrations) {
              for(let registration of registrations) {
                registration.unregister();
                console.log('[SW CLEANUP] Unregistered old service worker');
              }
            });
          }
        `,
          }}
        />
        <TopLoader />
        <Providers>{children}</Providers>
      </body>
    </html>
  );
}
