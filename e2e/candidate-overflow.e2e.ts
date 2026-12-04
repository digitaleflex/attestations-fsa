/**
 * Non-régression mobile de l'espace candidat (issue #485).
 *
 * Pour les six pages et les cinq largeurs mobiles (320 → 430 px) :
 * - aucun débordement horizontal du document ;
 * - en cas de dépassement, le rapport liste les éléments responsables
 *   (sélecteur, dimensions) au lieu d'un simple booléen ;
 * - capture pleine page conservée pour examen visuel.
 *
 * Lecture seule : aucune mutation de données métier. Les états vide /
 * erreur / chargement sont couverts par les specs dédiées
 * (`dashboard-responsive`, `exams-responsive`, `z-attestations-mobile`).
 */
import { expect, test, type Page } from "@playwright/test";
import { loginAsCandidate } from "./support/auth";

const MOBILE_VIEWPORTS = [
  { width: 320, height: 640 },
  { width: 360, height: 800 },
  { width: 375, height: 812 },
  { width: 390, height: 844 },
  { width: 430, height: 932 },
] as const;

const CANDIDATE_PAGES = [
  "/dashboard",
  "/exams",
  "/results",
  "/attestations",
  "/internships",
  "/profile",
] as const;

type Offender = {
  selector: string;
  scrollWidth: number;
  clientWidth: number;
  html: string;
};

/** Éléments dont le contenu déborde de leur boîte (tolérance 1 px). */
async function findOverflowOffenders(page: Page): Promise<Offender[]> {
  return page.evaluate(() => {
    const offenders: Offender[] = [];
    const seen = new WeakSet<Element>();
    for (const el of document.querySelectorAll("main *:not(.sr-only)")) {
      if (seen.has(el)) continue;
      seen.add(el);
      const html = el as HTMLElement;
      // Les lecteurs d'écran seuls (1 px), les contenus repliés et les
      // éléments masqués ne provoquent aucun débordement visible.
      if (html.closest(".sr-only")) continue;
      if (html.clientWidth <= 1) continue;
      // Les champs éditables défilent nativement : leur scrollWidth reflète
      // la valeur saisie, pas un défaut de mise en page.
      if (/^(INPUT|TEXTAREA|SELECT)$/.test(el.tagName)) continue;
      // Seuil de 4 px : les pastilles et anneaux décoratifs qui dépassent
      // du disque d'étape (`-bottom-1 -right-1`, anneau `-inset-1`) créent
      // un dépassement interne de 4 px sans aucun effet sur le viewport.
      // Le débordement du document, lui, reste contrôlé à 0 px ci-dessous.
      if (html.scrollWidth > html.clientWidth + 4) {
        const tag = el.tagName.toLowerCase();
        const id = html.id ? `#${html.id}` : "";
        const cls =
          typeof el.className === "string" && el.className.trim()
            ? `.${el.className.trim().split(/\s+/).slice(0, 2).join(".")}`
            : "";
        offenders.push({
          selector: `${tag}${id}${cls}`.slice(0, 120),
          scrollWidth: html.scrollWidth,
          clientWidth: html.clientWidth,
          html: html.outerHTML.slice(0, 160),
        });
      }
    }
    return offenders.slice(0, 20);
  });
}

test.describe("Espace candidat — zéro scroll horizontal (issue #485)", () => {
  for (const path of CANDIDATE_PAGES) {
    test.describe(`page ${path}`, () => {
      test.beforeEach(async ({ page }) => {
        await loginAsCandidate(page);
        // La navigation qui suit immédiatement la connexion peut être
        // avortée par une redirection Better Auth (`ERR_ABORTED`) : on
        // réessaie, l'opération est idempotente.
        let lastError: unknown = null;
        for (let attempt = 0; attempt < 3; attempt++) {
          try {
            await page.goto(path, { waitUntil: "domcontentloaded" });
            lastError = null;
            break;
          } catch (error) {
            lastError = error;
          }
        }
        if (lastError) throw lastError;
        // Laisse React Query résoudre : le contenu réel (listes, stepper)
        // est celui qui peut déborder, pas le squelette de chargement.
        await page.waitForTimeout(2500);
      });

      for (const viewport of MOBILE_VIEWPORTS) {
        test(`${viewport.width}px : pas de débordement`, async ({ page }) => {
          await page.setViewportSize({ width: viewport.width, height: viewport.height });
          await page.waitForTimeout(800);

          const sizes = await page.evaluate(() => ({
            viewport: window.innerWidth,
            document: document.documentElement.scrollWidth,
            body: document.body.scrollWidth,
          }));
          const offenders = await findOverflowOffenders(page);
          await page.screenshot({
            path: `test-results/candidate-overflow/${path.replace(/\//g, "_")}-${viewport.width}.png`,
            fullPage: true,
          });
          expect(
            offenders,
            `éléments en débordement sur ${path} à ${viewport.width}px : ${JSON.stringify(offenders)}`,
          ).toEqual([]);
          expect(
            sizes.document,
            `document.scrollWidth sur ${path} à ${viewport.width}px`,
          ).toBeLessThanOrEqual(sizes.viewport);
          expect(
            sizes.body,
            `body.scrollWidth sur ${path} à ${viewport.width}px`,
          ).toBeLessThanOrEqual(sizes.viewport);
        });
      }
    });
  }
});
