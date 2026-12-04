import { expect, type Page } from "@playwright/test";
import {
  ADMIN_EMAIL,
  ADMIN_PASSWORD,
  CANDIDATE_EMAIL,
  CANDIDATE_PASSWORD,
} from "../setup/env";

/**
 * Connexion du candidat semé via l'interface réelle (`/auth`), onglet
 * « Mot de passe » (sélectionné par défaut). Aucun cookie n'est injecté
 * en douce : la session est bien obtenue par le flux Better Auth.
 */
export async function loginAsCandidate(page: Page): Promise<void> {
  await page.goto("/auth");

  await expect(page.getByRole("heading", { name: "Se connecter" })).toBeVisible();
  await expect(page.locator("#email")).toBeVisible();

  await page.locator("#email").fill(CANDIDATE_EMAIL);
  await page.locator("#password").fill(CANDIDATE_PASSWORD);
  await page.getByRole("button", { name: "Se connecter" }).click();

  // next dev : la première compilation d'une route peut dépasser 30 s.
  await page.waitForURL(/\/dashboard$/, { timeout: 60_000 });
}

/**
 * Connexion de l'administrateur semé via `/admin/login` (mot de passe
 * uniquement — cf. #230 : le compte admin seedé ne pouvait pas se connecter
 * tant que `accountId` valait l'email ; corrigé par la PR #234).
 */
export async function loginAsAdmin(page: Page): Promise<void> {
  // Connexion par la VRAIE route Better Auth, sans formulaire UI : le
  // formulaire admin se re-rend pendant l'hydratation et rendait le clic
  // Playwright instable (bouton détaché en boucle). `page.request` partage
  // le cookie jar du contexte, donc la session est bien celle du navigateur.
  const signIn = await page.request.post("/api/auth/sign-in/email", {
    data: { email: ADMIN_EMAIL, password: ADMIN_PASSWORD },
    timeout: 90_000,
  });
  expect(signIn.status(), `connexion admin refusée : ${await signIn.text()}`).toBe(200);

  await page.goto("/admin/dashboard");
  await expect(page).toHaveURL(/\/admin\/dashboard$/, { timeout: 60_000 });
}
