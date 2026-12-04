/**
 * Phase 5 de la refonte du tableau de bord candidat : responsive, cibles
 * tactiles et navigation clavier. Aucune mutation de données métier.
 */
import { test, expect } from "@playwright/test";
import { loginAsCandidate } from "./support/auth";

const VIEWPORTS = [
  { width: 320, height: 720 },
  { width: 360, height: 780 },
  { width: 390, height: 844 },
  { width: 768, height: 900 },
  { width: 1024, height: 900 },
  { width: 1440, height: 1000 },
  { width: 1920, height: 1080 },
] as const;

test.describe("Tableau de bord candidat — responsive et accessibilité", () => {
  test.beforeEach(async ({ page }) => {
    await loginAsCandidate(page);
  });

  for (const viewport of VIEWPORTS) {
    test(`${viewport.width} px : aucun débordement, sections présentes`, async ({ page }) => {
      await page.setViewportSize({ width: viewport.width, height: viewport.height });
      await page.goto("/dashboard");
      await expect(page.getByRole("heading", { name: "Tableau de bord" })).toBeVisible();

      const widths = await page.evaluate(() => ({
        viewport: window.innerWidth,
        document: document.documentElement.scrollWidth,
        body: document.body.scrollWidth,
      }));
      expect(widths.document, `document.scrollWidth à ${viewport.width} px`).toBeLessThanOrEqual(widths.viewport);
      expect(widths.body, `body.scrollWidth à ${viewport.width} px`).toBeLessThanOrEqual(widths.viewport);

      for (const title of [
        "Mon code FSA",
        "Ma prochaine action",
        "À faire",
        "Votre parcours",
        "Activité récente",
      ]) {
        await expect(page.getByText(title, { exact: true }).first()).toBeVisible();
      }

      // Le parcours est résumé : les cinq étapes restent consultables et
      // numérotées, y compris l'étape 2 « Code FSA », après dépliage du détail.
      await page.getByText("Voir le détail des 5 étapes", { exact: true }).click();
      for (const label of [
        "Inscription",
        "Code FSA",
        "Examen",
        "Résultat",
        "Attestation",
      ]) {
        await expect(page.getByText(label, { exact: true }).first()).toBeVisible();
      }
    });
  }

  test("toutes les cibles interactives mesurent au moins 44 px", async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto("/dashboard");
    const tooSmall = await page.evaluate(() =>
      Array.from(document.querySelectorAll("main a, main button"))
        .map((el) => ({ label: (el as HTMLElement).ariaLabel || el.textContent?.trim().slice(0, 40) || el.tagName, height: el.getBoundingClientRect().height }))
        .filter((item) => item.height > 0 && item.height < 44),
    );
    expect(tooSmall, JSON.stringify(tooSmall)).toEqual([]);
  });

  test("le lien d'évitement amène le focus au contenu principal", async ({ page }) => {
    await page.goto("/dashboard");
    await expect(page.getByRole("heading", { name: "Tableau de bord" })).toBeVisible();
    await page.keyboard.press("Tab");
    await expect(page.getByRole("link", { name: /Aller au contenu principal/ })).toBeFocused();
    await page.keyboard.press("Enter");
    await expect(page.locator("#contenu-principal")).toBeFocused();
  });

  test("tous les liens internes pointent vers une route candidate connue", async ({ page }) => {
    await page.goto("/dashboard");
    await expect(page.getByRole("heading", { name: "Tableau de bord" })).toBeVisible();
    const hrefs = await page.evaluate(() =>
      Array.from(document.querySelectorAll("main a[href]")).map((a) => a.getAttribute("href") ?? ""),
    );
    const routes = [
      /^\/dashboard$/,
      /^\/exams(\/[^#]*)?$/,
      /^\/results(\/[^#]*)?$/,
      /^\/attestations(\/[^#]*)?$/,
      /^\/profile$/,
      /^\/notifications$/,
      // Liens légaux du bandeau de consentement.
      /^\/legal\/[a-z-]+$/,
    ];
    const unexpected = hrefs.filter((href) => !routes.some((route) => route.test(href)));
    expect(unexpected, JSON.stringify(unexpected)).toEqual([]);
  });
});

test.describe("Tableau de bord — permissions", () => {
  test("un visiteur non authentifié est redirigé vers la connexion", async ({ browser }) => {
    const context = await browser.newContext();
    try {
      const page = await context.newPage();
      await page.goto("/dashboard");
      await expect(page).toHaveURL(/\/auth/);
      const response = await page.request.get("/api/user/dashboard-data");
      expect(response.status()).toBe(401);
    } finally {
      await context.close();
    }
  });
});
