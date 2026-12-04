/**
 * Bloc « Mon code FSA » du tableau de bord (issue #492).
 *
 * Le candidat seedé peut ou non posséder un code : les deux états sont
 * acceptés, mais le bloc dédié doit être visible, sans débordement, avec
 * des actions nommées — et le stepper ne doit plus dupliquer de commande.
 */
import { expect, test } from "@playwright/test";
import { loginAsCandidate } from "./support/auth";

const VIEWPORTS = [
  { width: 320, height: 640 },
  { width: 360, height: 800 },
  { width: 390, height: 844 },
  { width: 430, height: 932 },
] as const;

test.describe("Bloc Mon code FSA (issue #492)", () => {
  test.beforeEach(async ({ page }) => {
    await loginAsCandidate(page);
  });

  for (const viewport of VIEWPORTS) {
    test(`${viewport.width}px : bloc visible, sans débordement`, async ({ page }) => {
      await page.setViewportSize({ width: viewport.width, height: viewport.height });
      await page.goto("/dashboard", { waitUntil: "domcontentloaded" });
      await page.waitForTimeout(2500);

      const card = page.getByRole("region", { name: "Mon code FSA" });
      await expect(card).toBeVisible();

      // État avec code : masque + actions nommées. État sans code :
      // message explicite + prochaine étape, jamais « Disponible ».
      const withCode = await page
        .getByRole("button", { name: /Afficher le code FSA|Masquer le code FSA/ })
        .count();
      if (withCode > 0) {
        await expect(
          page.getByRole("button", { name: /Copier mon code FSA|Code FSA copié/ }),
        ).toBeVisible();
      } else {
        await expect(page.getByText("Code FSA non attribué", { exact: true })).toBeVisible();
      }

      // Source unique : le stepper ne duplique plus les commandes du code.
      await expect(page.getByText("Voir mon code FSA en clair")).toHaveCount(0);
      await expect(page.getByText("Masquer mon code FSA")).toHaveCount(0);

      const sizes = await page.evaluate(() => ({
        viewport: window.innerWidth,
        document: document.documentElement.scrollWidth,
      }));
      expect(sizes.document, `scrollWidth à ${viewport.width}px`).toBeLessThanOrEqual(
        sizes.viewport,
      );
    });
  }

  test("révélation et masquage sans rechargement", async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto("/dashboard", { waitUntil: "domcontentloaded" });
    await page.waitForTimeout(2500);

    const toggle = page.getByRole("button", { name: /Afficher le code FSA|Masquer le code FSA/ });
    // Le seed garantit un code au candidat : la révélation est testable.
    await expect(toggle).toHaveCount(1);
    const masked = (await page.getByText("•••••", { exact: false }).first().textContent()) ?? "";
    await toggle.click();
    await expect(page.getByRole("button", { name: "Masquer le code FSA" })).toBeVisible();
    const revealed = (await page.locator("section[aria-labelledby='fsa-code-title'] p.font-mono").textContent()) ?? "";
    expect(revealed.trim()).not.toBe(masked.trim());
    await page.getByRole("button", { name: "Masquer le code FSA" }).click();
    await expect(page.getByRole("button", { name: "Afficher le code FSA" })).toBeVisible();
  });
});
