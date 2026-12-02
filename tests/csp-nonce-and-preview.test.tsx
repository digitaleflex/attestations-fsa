import { vi, describe, it, expect, afterEach } from "vitest";
import { NextRequest } from "next/server";
import { renderToStaticMarkup } from "react-dom/server";

// --- Layout racine : dépendances non pertinentes simulées ---------------
vi.mock("@/app/globals.css", () => ({}));
vi.mock("@/components/documents/print.css", () => ({}));
const h = vi.hoisted(() => ({ nonce: null as string | null }));
vi.mock("next/headers", () => ({
  headers: async () => new Headers(h.nonce ? { "x-nonce": h.nonce } : {}),
}));
vi.mock("next/font/google", () => ({ Plus_Jakarta_Sans: () => ({ className: "font" }) }));
vi.mock("next/script", () => ({
  default: (props: { id?: string; nonce?: string }) => <script id={props.id} nonce={props.nonce} />,
}));
vi.mock("@/components/TopLoader", () => ({ TopLoader: () => null }));
vi.mock("@/app/providers", () => ({ Providers: ({ children }: { children: React.ReactNode }) => <>{children}</> }));
vi.mock("../app/providers", () => ({ Providers: ({ children }: { children: React.ReactNode }) => <>{children}</> }));

import RootLayout from "@/app/layout";
import proxy from "@/proxy";

const THEME = "localStorage.getItem('theme')";

async function render() {
  return renderToStaticMarkup(await RootLayout({ children: <p>contenu</p> }));
}

afterEach(() => {
  h.nonce = null;
  vi.unstubAllEnvs();
});

describe("CSP — script de thème du layout racine", () => {
  it("porte le nonce de la requête (sinon la CSP le bloque)", async () => {
    h.nonce = "abc123nonce";
    const html = await render();
    const theme = html.match(/<script[^>]*>[^<]*localStorage\.getItem\('theme'\)/)?.[0] ?? "";
    expect(theme).toContain(THEME);
    expect(theme).toContain('nonce="abc123nonce"');
  });

  it("le script de nettoyage du service worker reçoit aussi le nonce", async () => {
    h.nonce = "abc123nonce";
    expect(await render()).toMatch(/<script id="sw-register" nonce="abc123nonce"/);
  });

  it("sans nonce (hors proxy) : rendu sans erreur ni attribut vide", async () => {
    const html = await render();
    expect(html).toContain(THEME);
    expect(html).not.toContain('nonce=""');
  });
});

describe("CSP — barre d'outils Vercel", () => {
  const csp = async () =>
    (await proxy(new NextRequest("http://localhost:3000/"))).headers.get("Content-Security-Policy") ?? "";

  it("production (VPS) : aucun frame-src vers vercel.live", async () => {
    vi.stubEnv("VERCEL_ENV", "");
    expect(await csp()).not.toContain("vercel.live");
  });

  it("aperçu Vercel : l'iframe de la barre d'outils est autorisé, et rien d'autre ne s'ouvre", async () => {
    vi.stubEnv("VERCEL_ENV", "preview");
    const value = await csp();
    expect(value).toContain("frame-src 'self' https://vercel.live");
    expect(value).toContain("frame-ancestors 'none'");
    expect(value).toMatch(/script-src 'self' 'nonce-[0-9a-f]+' 'strict-dynamic'/);
  });

  it("déploiement de production sur Vercel : pas d'ouverture non plus", async () => {
    vi.stubEnv("VERCEL_ENV", "production");
    expect(await csp()).not.toContain("vercel.live");
  });
});
