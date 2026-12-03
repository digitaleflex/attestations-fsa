/**
 * Refonte de `/attestations` — validation responsive et captures.
 *
 * Périmètre : aucun fichier applicatif n'est modifié ici. L'attestation
 * affichée est émise par la chaîne applicative réelle (start → submit avec
 * les bonnes réponses lues dans la base E2E), exactement comme dans
 * `e2e/parcours-candidat.e2e.ts` : le seed n'insère jamais d'attestation.
 *
 * Les captures sont écrites dans `docs/attestations-refonte/screenshots/`.
 */
import fs from "node:fs";
import path from "node:path";
import { expect, test, type Page } from "@playwright/test";
import { loginAsCandidate } from "./support/auth";
import {
  getIssuedCertification,
  getSeededExam,
  type IssuedCertification,
} from "./support/database";
import { E2E_BASE_URL } from "./setup/env";

const VIEWPORTS = [
  { name: "320x568", width: 320, height: 568 },
  { name: "360x800", width: 360, height: 800 },
  { name: "390x844", width: 390, height: 844 },
  { name: "768x1024", width: 768, height: 1024 },
  { name: "1024x768", width: 1024, height: 768 },
  { name: "1440x900", width: 1440, height: 900 },
] as const;

const SCREENSHOT_DIR = path.join(
  "docs",
  "attestations-refonte",
  "screenshots",
);
/** Session unique, réutilisée par tous les scénarios (une seule connexion). */
const STORAGE_STATE = "/tmp/opencode/attestations-mobile-storage.json";
/** Captures complètes de la liste, en plus des états interactifs à 390 px. */
const FULL_PAGE_CAPTURES = new Set(["320x568", "390x844", "768x1024", "1440x900"]);

async function assertNoHorizontalOverflow(page: Page, where: string): Promise<void> {
  const widths = await page.evaluate(() => {
    const offenders = Array.from(document.querySelectorAll("body *"))
      .map((el) => ({
        tag: el.tagName,
        className: (el as HTMLElement).className?.toString().slice(0, 80) ?? "",
        text: el.textContent?.trim().slice(0, 30) ?? "",
        right: Math.round(el.getBoundingClientRect().right),
      }))
      .filter((item) => item.right > window.innerWidth + 1)
      .slice(0, 8);
    return {
      viewport: window.innerWidth,
      document: document.documentElement.scrollWidth,
      body: document.body.scrollWidth,
      offenders,
    };
  });
  // Soft : un débordement réel ne doit pas empêcher de mesurer les autres
  // viewports ni les autres contrats de la même page.
  expect.soft(
    widths.document,
    `${where} : document.scrollWidth ; débordeurs : ${JSON.stringify(widths.offenders)}`,
  ).toBeLessThanOrEqual(widths.viewport);
  expect.soft(widths.body, `${where} : body.scrollWidth`).toBeLessThanOrEqual(
    widths.viewport,
  );
}

/** Même convention que `e2e/dashboard-responsive.e2e.ts` (cibles < 44 px). */
async function tooSmallTargets(page: Page) {
  return page.evaluate(() =>
    Array.from(document.querySelectorAll("main a, main button"))
      .map((el) => ({
        label:
          (el as HTMLElement).ariaLabel ||
          el.textContent?.trim().slice(0, 40) ||
          el.tagName,
        height: Math.round(el.getBoundingClientRect().height * 10) / 10,
      }))
      .filter((item) => item.height > 0 && item.height < 44),
  );
}

/**
 * Texte visible < 12 px. L'aperçu du document officiel est volontairement
 * exclu : `OfficialDocument` utilise `text-[10px]` par contrat (voir
 * `docs/attestations-refonte/01-diagnostic-et-plan.md`, §3) et n'est pas
 * modifiable dans ce worktree.
 */
async function tooSmallText(page: Page) {
  return page.evaluate(() => {
    const root = document.querySelector("main") ?? document.body;
    const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
    const offenders: { text: string; size: number; tag: string }[] = [];
    let node: Node | null;
    while ((node = walker.nextNode()) !== null) {
      const text = node.textContent?.trim();
      if (!text) continue;
      const el = node.parentElement;
      if (!el) continue;
      if (
        el.closest(
          '[aria-hidden="true"], script, style, section[aria-label="Aperçu du document officiel"]',
        )
      ) {
        continue;
      }
      const style = getComputedStyle(el);
      const rect = el.getBoundingClientRect();
      if (
        style.display === "none" ||
        style.visibility === "hidden" ||
        rect.width === 0 ||
        rect.height === 0
      ) {
        continue;
      }
      const size = Number.parseFloat(style.fontSize);
      if (size < 12) {
        offenders.push({ text: text.slice(0, 40), size, tag: el.tagName });
      }
    }
    return offenders;
  });
}

async function fontSizeOf(page: Page, selector: string): Promise<number> {
  return page.locator(selector).evaluate((el) =>
    Number.parseFloat(getComputedStyle(el).fontSize),
  );
}

async function capture(page: Page, name: string): Promise<string> {
  const target = path.join(SCREENSHOT_DIR, `${name}.png`);
  await page.screenshot({ path: target, fullPage: true });
  return target;
}

test.describe("Refonte /attestations — responsive, cibles et dialogues", () => {
  // L'attestation est créée une fois : un retry rejouerait start/submit sur
  // une session déjà consommée.
  test.describe.configure({ retries: 0 });
  test.use({ storageState: STORAGE_STATE });

  let certification: IssuedCertification;

  test.beforeAll(async ({ browser }) => {
    fs.mkdirSync(SCREENSHOT_DIR, { recursive: true });
    fs.mkdirSync(path.dirname(STORAGE_STATE), { recursive: true });

    // `test.use({ storageState })` s'applique aussi au contexte créé ici :
    // on repart donc d'un contexte vide, sans cookie préexistant.
    const context = await browser.newContext({
      baseURL: E2E_BASE_URL,
      storageState: { cookies: [], origins: [] },
    });
    const page = await context.newPage();
    try {
      await loginAsCandidate(page);
      // Évite une douzaine de connexions successives : chaque test reprend
      // exactement la session Better Auth obtenue par `loginAsCandidate`.
      await context.storageState({ path: STORAGE_STATE });

      // Un worker relance parfois son `beforeAll` après un test en échec :
      // réutiliser l'attestation déjà émise plutôt que rejouer start/submit
      // sur une session consommée (l'API refuserait « Examen déjà soumis »).
      const existing = await getIssuedCertification();
      if (existing?.status === "VALIDATED") {
        certification = existing;
        return;
      }

      const exam = await getSeededExam();
      expect(exam.questions.length).toBeGreaterThan(0);

      const start = await page.request.post(`/api/exams/${exam.id}/start`);
      expect(start.status(), await start.text()).toBe(201);

      const answers: Record<string, string> = {};
      for (const question of exam.questions) {
        answers[question.id] = question.correctOptionId;
      }
      const submit = await page.request.post(`/api/exams/${exam.id}/submit`, {
        data: { answers },
      });
      expect(submit.status(), await submit.text()).toBe(201);

      const issued = await getIssuedCertification();
      expect(issued, "aucune attestation émise par le flux applicatif").not.toBeNull();
      expect(issued!.status).toBe("VALIDATED");
      certification = issued!;
    } finally {
      await context.close();
    }
  });

  for (const viewport of VIEWPORTS) {
    test(`${viewport.name} : liste, filtres, cibles, dialogues et fiche`, async ({
      page,
    }) => {
      await page.setViewportSize({ width: viewport.width, height: viewport.height });
      await page.goto("/attestations");

      await expect(
        page.getByRole("heading", { name: "Mes attestations" }),
      ).toHaveCount(1);
      await expect(
        page.getByText(certification.code, { exact: true }),
      ).toBeVisible();
      await assertNoHorizontalOverflow(page, `liste ${viewport.name}`);
      expect.soft(await tooSmallTargets(page), `cibles < 44 px (${viewport.name})`).toEqual([]);
      expect.soft(await tooSmallText(page), `texte < 12 px (${viewport.name})`).toEqual([]);

      if (FULL_PAGE_CAPTURES.has(viewport.name)) {
        await capture(page, viewport.name);
      }

      // ── Filtres repliables ────────────────────────────────────────────────
      const filterButton = page.getByRole("button", {
        name: "Filtrer mes documents",
      });
      await expect(filterButton).toHaveAttribute("aria-expanded", "false");
      await filterButton.click();
      await expect(filterButton).toHaveAttribute("aria-expanded", "true");
      const panel = page.locator("#filtres-attestations");
      await expect(panel).toBeVisible();
      await expect(
        page.getByRole("searchbox", { name: "Rechercher une attestation" }),
      ).toBeVisible();
      await expect(
        page.getByRole("combobox", { name: "Filtrer par statut" }),
      ).toBeVisible();
      await expect(
        page.getByRole("combobox", { name: "Filtrer par type" }),
      ).toBeVisible();
      expect.soft(
        await tooSmallTargets(page),
        `cibles < 44 px, filtres ouverts (${viewport.name})`,
      ).toEqual([]);

      if (viewport.width < 768) {
        expect.soft(
          await fontSizeOf(page, 'input[type="search"]'),
          `recherche < 16 px (${viewport.name})`,
        ).toBeGreaterThanOrEqual(16);
      }

      if (viewport.name === "390x844") {
        await capture(page, "390x844-filtres-ouverts");
      }

      // La recherche filtre bien sur le code réel, puis l'état « aucun résultat »
      // propose une réinitialisation à 44 px.
      await page
        .getByRole("searchbox", { name: "Rechercher une attestation" })
        .fill(certification.code);
      await expect(
        page.getByText(certification.code, { exact: true }),
      ).toBeVisible();
      await page
        .getByRole("searchbox", { name: "Rechercher une attestation" })
        .fill("code-inexistant-e2e");
      await expect(
        page.getByText("Aucune attestation ne correspond à ces filtres"),
      ).toBeVisible();
      expect.soft(
        await tooSmallTargets(page),
        `cibles < 44 px, état vide filtré (${viewport.name})`,
      ).toEqual([]);
      await page.getByRole("button", { name: "Réinitialiser les filtres" }).click();
      await expect(
        page.getByText(certification.code, { exact: true }),
      ).toBeVisible();

      await filterButton.click();
      await expect(filterButton).toHaveAttribute("aria-expanded", "false");
      await expect(panel).toBeHidden();

      // ── Dialogues QR et duplicata ────────────────────────────────────────
      await page
        .getByRole("button", {
          name: `Afficher le QR code de vérification de l'attestation ${certification.code}`,
        })
        .click();
      const qrDialog = page.getByRole("dialog");
      await expect(qrDialog).toBeVisible();
      await expect(qrDialog.getByText("Code de vérification")).toBeVisible();
      const codeFit = await qrDialog
        .getByText(certification.code, { exact: true })
        .evaluate((el) => ({
          scrollWidth: el.scrollWidth,
          clientWidth: el.clientWidth,
        }));
      expect.soft(
        codeFit.scrollWidth,
        `code FSA débordant du dialogue QR (${viewport.name})`,
      ).toBeLessThanOrEqual(codeFit.clientWidth + 1);
      if (viewport.name === "390x844") {
        await capture(page, "390x844-dialogue-qr");
      }
      await page.keyboard.press("Escape");
      await expect(qrDialog).toBeHidden();

      await page
        .getByRole("button", {
          name: "J'ai perdu mon attestation ou besoin d'un duplicata",
        })
        .click();
      const duplicateDialog = page.getByRole("dialog");
      await expect(duplicateDialog).toBeVisible();
      await expect(duplicateDialog.getByText("Demander un duplicata")).toBeVisible();
      if (viewport.width < 768) {
        expect.soft(
          await fontSizeOf(page, "#motif-duplicata"),
          `textarea < 16 px (${viewport.name})`,
        ).toBeGreaterThanOrEqual(16);
      }
      if (viewport.name === "390x844") {
        await capture(page, "390x844-dialogue-duplicata");
      }
      await duplicateDialog.getByRole("button", { name: "Annuler" }).click();
      await expect(duplicateDialog).toBeHidden();

      // ── Fiche et retour ──────────────────────────────────────────────────
      await page.getByRole("link", { name: "Aperçu de l'attestation" }).click();
      await page.waitForURL(/\/attestations\/[0-9a-f-]+$/);
      await expect(
        page.getByRole("heading", { name: "Mon attestation" }),
      ).toBeVisible();
      await expect(
        page.getByText(certification.code, { exact: true }),
      ).toBeVisible();
      await assertNoHorizontalOverflow(page, `fiche ${viewport.name}`);
      expect.soft(
        await tooSmallTargets(page),
        `cibles < 44 px sur la fiche (${viewport.name})`,
      ).toEqual([]);
      expect.soft(
        await tooSmallText(page),
        `texte < 12 px sur la fiche (${viewport.name})`,
      ).toEqual([]);

      await page.getByRole("button", { name: "Retour à mes attestations" }).click();
      await expect(page).toHaveURL(/\/attestations$/);
    });
  }

  test("fiche inexistante : état 404 sans débordement à 390 px", async ({
    page,
  }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto(`/attestations/${crypto.randomUUID()}`);
    await expect(page.getByText("Document introuvable")).toBeVisible();
    await assertNoHorizontalOverflow(page, "fiche 404 390x844");
    expect(await tooSmallTargets(page), "cibles < 44 px (404)").toEqual([]);
    await capture(page, "390x844-fiche-introuvable");
  });
});
