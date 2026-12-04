/**
 * Refonte Minimal Academic — page Mes examens : responsive 320 → 1440 px.
 * Vérifie l'absence de débordement, la présence des sections clés et des
 * cibles tactiles, sans toucher aux données métier.
 */
import { test, expect } from "@playwright/test";
import { loginAsCandidate } from "./support/auth";

const VIEWPORTS = [320, 360, 375, 390, 430, 768, 1024, 1440] as const;

test.describe("Mes examens — responsive et accessibilité", () => {
  test.beforeEach(async ({ page }) => {
    await loginAsCandidate(page);
  });

  for (const width of VIEWPORTS) {
    test(`${width} px : aucune débordement, sections et actions présentes`, async ({ page }) => {
      await page.setViewportSize({ width, height: 900 });
      await page.goto("/exams");
      await expect(page.getByRole("heading", { name: "Mes examens" })).toBeVisible();

      const sizes = await page.evaluate(() => ({
        viewport: window.innerWidth,
        document: document.documentElement.scrollWidth,
        body: document.body.scrollWidth,
      }));
      expect(sizes.document, `document.scrollWidth à ${width} px`).toBeLessThanOrEqual(sizes.viewport);
      expect(sizes.body, `body.scrollWidth à ${width} px`).toBeLessThanOrEqual(sizes.viewport);

      await expect(page.getByRole("tablist", { name: "Type d'épreuve" })).toBeVisible();
      await expect(page.getByRole("heading", { name: "Liste des épreuves" })).toBeVisible();
      await expect(page.getByLabel("Filtrer par statut")).toBeVisible();
    });
  }

  test("les actions principales mesurent au moins 44 px", async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto("/exams");
    const tooSmall = await page.evaluate(() =>
      Array.from(document.querySelectorAll("main a[href], main button:not([disabled])"))
        .map((el) => ({
          label: (el as HTMLElement).ariaLabel || el.textContent?.trim().slice(0, 40) || el.tagName,
          height: el.getBoundingClientRect().height,
        }))
        .filter((item) => item.height > 0 && item.height < 44),
    );
    expect(tooSmall, JSON.stringify(tooSmall)).toEqual([]);
  });

  test("la navigation au clavier atteint les onglets et le filtre", async ({ page }) => {
    await page.goto("/exams");
    const tabs = page.getByRole("tab");
    await expect(tabs).toHaveCount(2);
    await tabs.first().focus();
    await expect(tabs.first()).toBeFocused();
    await page.keyboard.press("Tab");
    await expect(tabs.nth(1)).toBeFocused();
    await expect(page.getByLabel("Filtrer par statut")).toHaveCount(1);
  });
});
