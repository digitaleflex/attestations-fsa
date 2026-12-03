import fs from "node:fs";
import path from "node:path";
import { expect, test, type Page } from "@playwright/test";

/**
 * Tests réels de la page d'accueil FSA sur un serveur de prévisualisation
 * isolé (aucun webServer dans la config, aucune base E2E publique).
 *
 * Le serveur doit déjà répondre sur HOME_PREVIEW_URL (par défaut
 * http://127.0.0.1:3210) avant de lancer :
 *   npx playwright test -c e2e/homepage.playwright.config.ts
 */

type Viewport = { label: string; width: number; height: number };

const VIEWPORTS: Viewport[] = [
  { label: "320x568", width: 320, height: 568 },
  { label: "360x800", width: 360, height: 800 },
  { label: "375x812", width: 375, height: 812 },
  { label: "390x844", width: 390, height: 844 },
  { label: "430x932", width: 430, height: 932 },
  { label: "768x1024", width: 768, height: 1024 },
  { label: "1024x768", width: 1024, height: 768 },
  { label: "1366x768", width: 1366, height: 768 },
  { label: "1440x900", width: 1440, height: 900 },
  { label: "1920x1080", width: 1920, height: 1080 },
];

const SECTION_IDS = [
  "hero-title",
  "formations-title",
  "sessions-title",
  "farm-title",
  "journey-title",
  "faq-title",
  "cta-title",
];

const MAIN_LINKS = [
  "/formations",
  "/examens",
  "/verifier",
  "/formations/inscription",
  "/auth",
];

const MAIN_CTAS = [
  "Explorer les formations",
  "Voir les sessions d'examen",
  "Demander une préinscription",
];

const BASE_URL = process.env.HOME_PREVIEW_URL?.trim() || "http://127.0.0.1:3210";
// Le canonical est produit par NEXT_PUBLIC_APP_URL du serveur, pas par
// l'URL de prévisualisation utilisée par le navigateur (voir rapport).
const CANONICAL_ORIGIN =
  process.env.HOME_CANONICAL_URL?.trim() || "http://127.0.0.1:3210";
const SHOT_DIR = path.join(
  process.cwd(),
  "docs",
  "homepage-refonte",
  "screenshots",
);
const OBS_FILE =
  process.env.HOME_OBSERVATIONS_FILE ||
  "/tmp/opencode/home-preview-observations.json";

fs.mkdirSync(SHOT_DIR, { recursive: true });

function record(section: string, data: unknown): void {
  let all: Record<string, unknown> = {};
  try {
    if (fs.existsSync(OBS_FILE)) {
      all = JSON.parse(fs.readFileSync(OBS_FILE, "utf8")) as Record<
        string,
        unknown
      >;
    }
  } catch {
    all = {};
  }
  all[section] = data;
  fs.mkdirSync(path.dirname(OBS_FILE), { recursive: true });
  fs.writeFileSync(OBS_FILE, JSON.stringify(all, null, 2));
}

async function gotoHome(page: Page): Promise<void> {
  await page.goto("/", { waitUntil: "domcontentloaded" });
  await expect(page.locator("#hero-title")).toBeVisible();
}

declare global {
  interface Window {
    __homeLcp?: { startTime: number; tag?: string } | null;
  }
}

// Cette spec cible un serveur de prévisualisation isolé (port 3210), pas le
// webServer E2E standard (port 3100). Elle ne s'active que si l'environnement
// de prévisualisation est explicitement demandé, afin de ne pas faire échouer
// `pnpm test:e2e` sur la suite existante.
const previewEnabled = Boolean(process.env.HOME_PREVIEW_URL?.trim());
const describePreview = previewEnabled ? test.describe : test.describe.skip;

describePreview("home FSA — prévisualisation isolée", () => {
  test("10 viewports : débordement, sections, CTAs, cibles tactiles, lisibilité et captures", async ({
    page,
  }) => {
    test.setTimeout(600_000);
    const results: Record<string, unknown>[] = [];

    for (const vp of VIEWPORTS) {
      await page.setViewportSize({ width: vp.width, height: vp.height });
      await gotoHome(page);

      const metrics = await page.evaluate(
        ({ sectionIds, linkHrefs, ctaLabels }) => {
          const isVisible = (el: Element): boolean => {
            const rect = el.getBoundingClientRect();
            const style = getComputedStyle(el);
            return (
              rect.width > 0 &&
              rect.height > 0 &&
              style.visibility !== "hidden" &&
              style.display !== "none" &&
              !el.closest('[aria-hidden="true"], .sr-only')
            );
          };
          const clean = (el: Element): string =>
            (el.textContent || "").trim().replace(/\s+/g, " ");

          const allAnchors = Array.from(document.querySelectorAll("a"));
          const targets = Array.from(
            document.querySelectorAll(
              'header a, footer a, section[aria-labelledby="hero-title"] a, header button, footer button, section[aria-labelledby="hero-title"] button',
            ),
          ).filter(isVisible);
          const smallTargets = targets
            .map((el) => ({
              text: clean(el).slice(0, 60),
              href: el.getAttribute("href"),
              height: Math.round(el.getBoundingClientRect().height * 10) / 10,
            }))
            .filter((item) => item.height < 44);

          const textEls = Array.from(
            document.querySelectorAll(
              "p, span, a, li, dt, dd, h1, h2, h3, summary, button, label",
            ),
          ).filter((el) => isVisible(el) && clean(el).length > 0);
          const smallText = Array.from(
            new Map(
              textEls
                .map((el) => ({
                  tag: el.tagName,
                  text: clean(el).slice(0, 60),
                  size: parseFloat(getComputedStyle(el).fontSize),
                }))
                .filter((item) => item.size < 12)
                .map((item) => [`${item.tag}|${item.text}|${item.size}`, item]),
            ).values(),
          ).slice(0, 12);

          const sections: Record<string, boolean> = {};
          for (const id of sectionIds) {
            const el = document.getElementById(id);
            sections[id] = Boolean(el && isVisible(el));
          }
          const mainLinks: Record<string, boolean> = {};
          for (const href of linkHrefs) {
            mainLinks[href] = allAnchors.some(
              (el) => el.getAttribute("href") === href,
            );
          }
          const ctas: Record<string, boolean> = {};
          for (const label of ctaLabels) {
            ctas[label] = allAnchors.some(
              (el) => isVisible(el) && clean(el) === label,
            );
          }

          return {
            scrollWidth: document.documentElement.scrollWidth,
            innerWidth: window.innerWidth,
            bodyScrollWidth: document.body.scrollWidth,
            h1Count: document.querySelectorAll("h1").length,
            h1Text: clean(document.querySelector("h1") || document.body),
            sections,
            mainLinks,
            ctas,
            targetsChecked: targets.length,
            smallTargets,
            textChecked: textEls.length,
            smallText,
            // Un seul h3 par carte : les <li> incluraient les compétences.
            formationCards: document.querySelectorAll(
              'section[aria-labelledby="formations-title"] h3',
            ).length,
            sessionCards: document.querySelectorAll(
              'section[aria-labelledby="sessions-title"] h3',
            ).length,
          };
        },
        { sectionIds: SECTION_IDS, linkHrefs: MAIN_LINKS, ctaLabels: MAIN_CTAS },
      );

      const screenshot = path.join(SHOT_DIR, `${vp.label}.png`);
      await page.screenshot({ path: screenshot, fullPage: true });

      const line = {
        viewport: vp.label,
        ...metrics,
        screenshot: path.relative(process.cwd(), screenshot),
      };
      results.push(line);

      expect(
        metrics.scrollWidth,
        `${vp.label} : scrollWidth ${metrics.scrollWidth} > innerWidth ${metrics.innerWidth}`,
      ).toBeLessThanOrEqual(metrics.innerWidth);
      expect(metrics.h1Count, `${vp.label} : nombre de h1`).toBe(1);
      expect(metrics.h1Text.length, `${vp.label} : h1 vide`).toBeGreaterThan(0);
      for (const id of SECTION_IDS) {
        expect(
          metrics.sections[id],
          `${vp.label} : section ${id} absente ou masquée`,
        ).toBe(true);
      }
      for (const href of MAIN_LINKS) {
        expect(
          metrics.mainLinks[href],
          `${vp.label} : lien principal ${href} absent`,
        ).toBe(true);
      }
      for (const label of MAIN_CTAS) {
        expect(
          metrics.ctas[label],
          `${vp.label} : CTA « ${label} » absent`,
        ).toBe(true);
      }
      expect(
        metrics.smallTargets,
        `${vp.label} : cibles < 44 px (${JSON.stringify(metrics.smallTargets)})`,
      ).toEqual([]);
      expect(
        metrics.smallText,
        `${vp.label} : texte visible < 12 px (${JSON.stringify(metrics.smallText)})`,
      ).toEqual([]);

      console.log(
        `[home-responsive] ${vp.label} scrollWidth=${metrics.scrollWidth}/${metrics.innerWidth} cibles=${metrics.targetsChecked} textes=${metrics.textChecked} formations=${metrics.formationCards} sessions=${metrics.sessionCards} capture=${line.screenshot}`,
      );
    }

    record("responsive", results);
  });

  test("menu mobile : ouverture, liens, Échap et retour du focus", async ({
    page,
  }) => {
    test.setTimeout(180_000);
    await page.setViewportSize({ width: 390, height: 844 });
    await gotoHome(page);

    const button = page.locator('button[aria-controls="public-mobile-menu"]');
    const panel = page.locator("#public-mobile-menu");
    await expect(button).toHaveAttribute("aria-expanded", "false");
    await button.click();
    await expect(button).toHaveAttribute("aria-expanded", "true");
    await expect(panel).toBeVisible();

    const panelLinks: Record<string, boolean> = {};
    for (const href of [
      "/formations",
      "/examens",
      "/demande-stage",
      "/formations/inscription",
      "/auth",
      "/inscription",
      "/verifier",
    ]) {
      panelLinks[href] = (await panel.locator(`a[href="${href}"]`).count()) > 0;
      expect(panelLinks[href], `lien du panneau ${href} absent`).toBe(true);
    }
    await expect(
      panel.getByRole("button", { name: "Fermer le menu" }),
    ).toBeVisible();

    const screenshot = path.join(SHOT_DIR, "390x844-menu-ouvert.png");
    await page.screenshot({ path: screenshot, fullPage: false });

    await page.keyboard.press("Escape");
    await expect(panel).toBeHidden();
    await expect(button).toHaveAttribute("aria-expanded", "false");
    await expect(button).toBeFocused();

    record("menu-mobile", {
      viewport: "390x844",
      opened: true,
      panelLinks,
      closeButtonVisible: true,
      escapeCloses: true,
      focusReturnedToTrigger: true,
      screenshot: path.relative(process.cwd(), screenshot),
    });
  });

  test("clavier : lien d'évitement, focus visible et entrée dans <main>", async ({
    page,
  }) => {
    test.setTimeout(180_000);
    await page.setViewportSize({ width: 390, height: 844 });
    await gotoHome(page);

    await page.keyboard.press("Tab");
    const first = await page.evaluate(() => {
      const el = document.activeElement;
      return {
        tag: el?.tagName || "",
        text: (el?.textContent || "").trim(),
        href: el?.getAttribute("href") || "",
        focusVisible: el?.matches(":focus-visible") || false,
        outlineWidth: el ? getComputedStyle(el).outlineWidth : "0px",
      };
    });
    expect(first.href).toBe("#contenu-principal");
    expect(first.text).toContain("Aller au contenu principal");
    expect(first.focusVisible, "le lien d'évitement doit être :focus-visible").toBe(
      true,
    );
    expect(parseFloat(first.outlineWidth)).toBeGreaterThanOrEqual(2);

    await page.keyboard.press("Enter");
    await expect(page.locator("#contenu-principal")).toBeFocused();
    const mainFocus = await page.evaluate(() => ({
      id: document.activeElement?.id,
      tag: document.activeElement?.tagName,
    }));
    expect(mainFocus).toEqual({ id: "contenu-principal", tag: "MAIN" });

    record("clavier", { first, mainFocus });
  });

  test("métadonnées : langue, titre unique, description et canonical", async ({
    page,
  }) => {
    test.setTimeout(180_000);
    await gotoHome(page);

    const meta = await page.evaluate(() => ({
      lang: document.documentElement.lang,
      title: document.title,
      titleOccurrencesFsa: (document.title.match(/FSA/gi) || []).length,
      description:
        document.querySelector('meta[name="description"]')?.getAttribute("content") ||
        "",
      canonical:
        document.querySelector('link[rel="canonical"]')?.getAttribute("href") ||
        "",
      h1Count: document.querySelectorAll("h1").length,
    }));

    expect(meta.lang).toBe("fr");
    expect(meta.title.length).toBeGreaterThan(0);
    expect(
      meta.titleOccurrencesFsa,
      `titre contenant ${meta.titleOccurrencesFsa} occurrences de « FSA »`,
    ).toBeLessThanOrEqual(1);
    expect(meta.description.length).toBeGreaterThan(0);
    expect(meta.canonical.startsWith(CANONICAL_ORIGIN)).toBe(true);
    expect(meta.h1Count).toBe(1);

    record("metadonnees", meta);
  });

  test("liens internes principaux : statut HTTP sans 404/500", async ({
    page,
    request,
  }) => {
    test.setTimeout(180_000);
    await gotoHome(page);

    const firstFormationHref = await page
      .locator('section[aria-labelledby="formations-title"] a[href^="/formations/"]')
      .first()
      .getAttribute("href");
    const paths = [
      ...MAIN_LINKS,
      ...(firstFormationHref ? [firstFormationHref] : []),
    ];
    const statuses: { href: string; status: number }[] = [];
    for (const href of paths) {
      const response = await request.get(href);
      statuses.push({ href, status: response.status() });
      expect(response.status(), `${href} répond ${response.status()}`).toBe(200);
    }

    record("liens", { statuses });
  });

  test("timings locaux : navigation et LCP observé (environment dev)", async ({
    page,
  }) => {
    test.setTimeout(180_000);
    await page.addInitScript(() => {
      window.__homeLcp = null;
      try {
        new PerformanceObserver((list) => {
          const entries = list.getEntries();
          const last = entries[entries.length - 1] as PerformanceEntry & {
            element?: Element;
          };
          window.__homeLcp = {
            startTime: last.startTime,
            tag: last.element?.tagName,
          };
        }).observe({ type: "largest-contentful-paint", buffered: true });
      } catch {
        // LCP non supporté : l'absence est consignée, pas simulée.
      }
    });

    const samples: Record<string, unknown>[] = [];
    for (const vp of [
      { label: "390x844", width: 390, height: 844 },
      { label: "1440x900", width: 1440, height: 900 },
    ]) {
      await page.setViewportSize({ width: vp.width, height: vp.height });
      const t0 = Date.now();
      await page.goto("/", { waitUntil: "load" });
      const wallClockMs = Date.now() - t0;
      await expect(page.locator("#hero-title")).toBeVisible();
      await page.waitForTimeout(1200);
      const perf = await page.evaluate(() => {
        const nav = performance.getEntriesByType(
          "navigation",
        )[0] as PerformanceNavigationTiming | undefined;
        return {
          responseEndMs: nav ? Math.round(nav.responseEnd) : null,
          domContentLoadedMs: nav ? Math.round(nav.domContentLoadedEventEnd) : null,
          loadEventMs: nav ? Math.round(nav.loadEventEnd) : null,
          navigationDurationMs: nav ? Math.round(nav.duration) : null,
          lcp: window.__homeLcp || null,
        };
      });
      samples.push({ viewport: vp.label, wallClockMs, ...perf });
    }
    record("timings", samples);
    console.log(`[home-timings] ${JSON.stringify(samples)}`);
  });
});
