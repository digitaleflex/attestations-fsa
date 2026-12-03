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
  title: "FSA — Attestations et formations",
  description: "La Ferme Agro-piscicole Saint André, à Abomey-Calavi au Bénin : formations en pisciculture, agriculture et élevage, sessions d’examen et attestations vérifiables.",
  icons: {
    icon: "/favicon.ico?v=2",
    apple: "/icon-192.png",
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
        <meta name="theme-color" content="#d2100f" />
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
          id="sw-register"
          nonce={nonce}
          strategy="afterInteractive"
          dangerouslySetInnerHTML={{
            __html: `
          // Nettoyage UNE SEULE FOIS des anciens service workers/caches, puis
          // enregistrement du worker courant. L'ancien script désinscrivait à
          // chaque chargement : le mode standalone et les notifications push
          // ne pouvaient donc jamais fonctionner durablement.
          (function () {
            if (typeof window === 'undefined' || !('serviceWorker' in navigator)) return;
            var KEY = 'fsa-sw-cleanup-v1';
            var register = function () {
              navigator.serviceWorker.register('/sw.js', { scope: '/' }).catch(function () {});
            };
            var cleanup = function () {
              var workers = navigator.serviceWorker.getRegistrations().then(function (registrations) {
                return Promise.all(registrations.map(function (registration) {
                  return registration.unregister();
                }));
              });
              var cachesCleanup = (typeof caches !== 'undefined')
                ? caches.keys().then(function (keys) {
                    return Promise.all(keys.map(function (key) { return caches.delete(key); }));
                  })
                : Promise.resolve();
              return Promise.all([workers, cachesCleanup]);
            };
            try {
              if (!localStorage.getItem(KEY)) {
                cleanup().finally(function () {
                  try { localStorage.setItem(KEY, '1'); } catch (e) {}
                  register();
                });
              } else {
                register();
              }
            } catch (e) {
              register();
            }
          })();
        `,
          }}
        />
        <TopLoader />
        <Providers>{children}</Providers>
      </body>
    </html>
  );
}
