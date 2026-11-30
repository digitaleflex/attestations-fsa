import { expect, test } from "@playwright/test";
import { loginAsCandidate } from "./support/auth";

test.use({ viewport: { width: 390, height: 844 } });

test.describe("Parcours candidat mobile", () => {
  test("affiche la navigation mobile et les libellés du glossaire", async ({ page }) => {
    await loginAsCandidate(page);

    const nav = page.getByRole("navigation", { name: "Navigation principale candidat" });
    await expect(nav).toBeVisible();

    for (const label of ["Accueil", "Épreuves", "Résultats", "Documents", "Profil"]) {
      await expect(nav.getByRole("link", { name: label })).toBeVisible();
    }

    await nav.getByRole("link", { name: "Épreuves" }).click();
    await expect(page).toHaveURL(/\/exams$/);
    await expect(page.getByRole("heading", { level: 1 }).first()).toBeVisible();

    await nav.getByRole("link", { name: "Documents" }).click();
    await expect(page).toHaveURL(/\/attestations$/);
    await expect(page.getByRole("heading", { name: "Mes attestations" })).toBeVisible();
  });
});
