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
    // La page /exams n'a pas de h1 : le repère stable est la section des
    // épreuves programmées (onglet OFFICIAL par défaut, examen semé).
    await expect(page.getByRole("heading", { name: "Épreuves programmées" })).toBeVisible();

    await nav.getByRole("link", { name: "Documents" }).click();
    await expect(page).toHaveURL(/\/attestations$/);
    // « Mes attestations » est un onglet (role="tab"), pas un titre : la
    // page n'a pas de h1 portant ce libellé.
    await expect(page.getByRole("tab", { name: "Mes attestations" })).toBeVisible();
  });
});
