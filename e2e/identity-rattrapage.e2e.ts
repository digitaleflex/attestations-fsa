/**
 * Vague 3 — chemin candidat « identité non vérifiée → rattrapage ».
 *
 * Prouve la chaîne complète que le parcours E2E historique ne couvrait pas :
 *  1. un candidat créé par la VRAIE route d'inscription reste `PENDING` ;
 *  2. il passe une épreuve officielle réussie SANS attestation (le backend
 *     n'exige l'identité vérifiée que pour RECEVOIR le document) ;
 *  3. l'administrateur vérifie l'identité via la route réelle, ce qui déclenche
 *     le rattrapage des sessions GRADED ;
 *  4. l'attestation est émise, une notification est créée, le PDF est
 *     téléchargeable et un tiers vérifie le code sans session.
 *
 * ⚠️ Écart de seed documenté : `e2e/setup/seed.ts:111-117` force
 * `identityStatus: "VERIFIED"` sur `CANDIDATE_EMAIL`. Le candidat semé ne peut
 * donc PAS servir à ce scénario. Ce spec crée un candidat dédié dans la base
 * E2E (jamais la base de dev/production) via `POST /api/auth/sign-up/email`,
 * puis lui attribue ses données d'identité et son inscription à l'examen via
 * `PATCH /api/users/[id]` — c'est-à-dire par les routes applicatives, sans
 * insertion directe d'attestation ni contournement de l'éligibilité.
 *
 * Le projet `chromium` exécute ce spec (le fichier n'est pas dans le
 * `testIgnore` de `playwright.config.ts`). Les données sont propres à chaque
 * run (email horodaté) : aucun autre parcours n'en dépend.
 */
import { test, expect, type Page } from "@playwright/test";
import { withE2eDb } from "./setup/db";
import { ADMIN_EMAIL, ADMIN_PASSWORD } from "./setup/env";
import { getSeededExam } from "./support/database";

const RATTRAPAGE_NAME = "Aminata Rattrapage";
const RATTRAPAGE_PASSWORD = "Rattrapage123!";
const RATTRAPAGE_BIRTH_DATE = "1994-05-12";
const RATTRAPAGE_BIRTH_PLACE = "Cotonou";

interface RattrapageState {
  identityStatus: string | null;
  attestation: {
    id: string;
    code: string;
    status: string;
    sessionId: string | null;
  } | null;
  notification: {
    type: string;
    title: string;
    link: string | null;
  } | null;
}

/** Oracle de lecture : jamais d'écriture applicative simulée ici. */
async function readRattrapageState(userId: string): Promise<RattrapageState> {
  return withE2eDb(async (prisma) => {
    const [user, attestation, notification] = await Promise.all([
      prisma.user.findUnique({
        where: { id: userId },
        select: { identityStatus: true },
      }),
      prisma.attestation.findFirst({
        where: { userId, type: "CERTIFICATION" },
        orderBy: { issuedAt: "desc" },
        select: { id: true, code: true, status: true, sessionId: true },
      }),
      prisma.notification.findFirst({
        where: { userId, type: "ATTESTATION_VALIDATED" },
        orderBy: { createdAt: "desc" },
        select: { type: true, title: true, link: true },
      }),
    ]);

    return {
      identityStatus: user?.identityStatus ?? null,
      attestation,
      notification,
    };
  });
}

/** Connexion UI du candidat créé dans ce run (jamais d'injection de cookie). */
async function loginAsRattrapageCandidate(
  page: Page,
  email: string,
): Promise<void> {
  await page.goto("/auth");
  await expect(page.locator("#email")).toBeVisible();
  await page.locator("#email").fill(email);
  await page.locator("#password").fill(RATTRAPAGE_PASSWORD);
  await page.getByRole("button", { name: "Se connecter" }).click();
  await page.waitForURL(/\/dashboard$/, { timeout: 60_000 });
}

test.describe("Vague 3 — identité non vérifiée puis rattrapage", () => {
  // Le scénario crée un candidat et mute une attestation : un retry ne peut
  // pas repartir d'un état propre sans rejouer le globalSetup.
  test.describe.configure({ retries: 0 });
  // `next dev` compile les routes à la volée : le délai global de 150 s est
  // trop court pour une chaîne qui touche à une douzaine de routes.
  test.setTimeout(300_000);

  test("réussite sans attestation → vérification admin → notification → PDF → vérification publique", async ({
    page,
    browser,
  }) => {
    page.setDefaultNavigationTimeout(120_000);
    const exam = await getSeededExam();
    expect(exam.questions.length).toBeGreaterThan(0);

    const email = `e2e-rattrapage-${Date.now()}@example.com`;

    // 1) Création du candidat par la route d'inscription réelle. Le mot de
    //    passe est une fixture de test, jamais un secret de production.
    // `next dev` compile la route d'inscription à la première visite : le
    // délai par défaut de 30 s de l'APIRequestContext est trop court ici.
    const signUp = await page.request.post("/api/auth/sign-up/email", {
      data: { name: RATTRAPAGE_NAME, email, password: RATTRAPAGE_PASSWORD },
      timeout: 90_000,
    });
    expect(
      signUp.status(),
      `inscription refusée : ${await signUp.text()}`,
    ).toBe(200);
    const signUpBody = (await signUp.json()) as { user?: { id?: string } };
    let userId = signUpBody.user?.id;
    if (!userId) {
      // Relecture de l'oracle si Better Auth change la forme de sa réponse.
      userId = await withE2eDb(
        async (prisma) =>
          (
            await prisma.user.findUnique({
              where: { email },
              select: { id: true },
            })
          )?.id ?? undefined,
      );
    }
    expect(userId, "aucun identifiant candidat après inscription").toBeTruthy();

    await loginAsRattrapageCandidate(page, email);

    // 2) L'identité est bien PENDING : c'est la condition du scénario.
    expect((await readRattrapageState(userId!)).identityStatus).toBe("PENDING");

    // 3) L'administrateur complète l'identité civile et affecte l'examen via
    //    la route réelle. Aucune ligne d'attestation n'est insérée ici.
    const adminContext = await browser.newContext();
    // Connexion admin par la vraie route Better Auth (pas d'injection de
    // cookie) dans un contexte séparé : le candidat garde sa session.
    const adminSignIn = await adminContext.request.post(
      "/api/auth/sign-in/email",
      {
        data: { email: ADMIN_EMAIL, password: ADMIN_PASSWORD },
        timeout: 90_000,
      },
    );
    expect(
      adminSignIn.status(),
      `connexion admin refusée : ${await adminSignIn.text()}`,
    ).toBe(200);

    const assignment = await adminContext.request.patch(`/api/users/${userId}`, {
      data: {
        birthDate: RATTRAPAGE_BIRTH_DATE,
        birthPlace: RATTRAPAGE_BIRTH_PLACE,
        examId: exam.id,
      },
      timeout: 90_000,
    });
    expect(
      assignment.status(),
      `affectation examen/identité refusée : ${await assignment.text()}`,
    ).toBe(200);
    expect((await readRattrapageState(userId!)).identityStatus).toBe("PENDING");

    // 4) Examen réussi par les endpoints applicatifs, dans le contexte
    //    authentifié du candidat (vrais cookies, vrai scoring serveur).
    const start = await page.request.post(`/api/exams/${exam.id}/start`, {
      timeout: 90_000,
    });
    expect(
      start.status(),
      `démarrage refusé : ${await start.text()}`,
    ).toBe(201);

    const answers: Record<string, string> = {};
    for (const question of exam.questions) {
      answers[question.id] = question.correctOptionId;
    }
    const submit = await page.request.post(`/api/exams/${exam.id}/submit`, {
      data: { answers },
      timeout: 90_000,
    });
    expect(submit.status(), `soumission refusée : ${await submit.text()}`).toBe(201);

    const submitBody = (await submit.json()) as {
      status: string;
      finalScore: number;
      submissionId: string;
      attestationPending?: boolean;
    };
    expect(submitBody.status).toBe("GRADED");
    expect(submitBody.finalScore).toBe(100);
    // Refus intentionnel pour identité non vérifiée : ni attestation, ni
    // drapeau d'incident technique (cf. `isIdentityBlock`).
    expect(submitBody.attestationPending).toBeUndefined();
    const sessionId = submitBody.submissionId;
    expect(sessionId).toBeTruthy();

    let state = await readRattrapageState(userId!);
    expect(state.attestation, "attestation émise avant vérification d'identité").toBeNull();
    expect(state.notification).toBeNull();

    // 5) L'interface le dit explicitement au candidat.
    const detailResponsePromise = page.waitForResponse(
      (response) =>
        response.request().method() === "GET" &&
        response.url().includes(`/api/user/results/${sessionId}`),
      { timeout: 90_000 },
    );
    await page.goto(`/results/${sessionId}`);
    expect((await detailResponsePromise).status()).toBe(200);
    await expect(page.getByText("Réussi", { exact: true })).toBeVisible();
    await expect(
      page.getByText("Faites vérifier votre identité pour recevoir votre attestation."),
    ).toBeVisible();
    await expect(page.getByText("Identité : En attente")).toBeVisible();

    // 6) Vérification par l'admin → rattrapage des sessions GRADED.
    const verify = await adminContext.request.patch(
      `/api/admin/users/${userId}/identity`,
      { data: { action: "VERIFY" }, timeout: 90_000 },
    );
    expect(
      verify.status(),
      `vérification identité refusée : ${await verify.text()}`,
    ).toBe(200);
    const report = (await verify.json()) as { attestationsIssued: number };
    expect(report.attestationsIssued).toBeGreaterThanOrEqual(1);

    // 7) Oracle : attestation VALIDATED liée à la session + notification.
    state = await readRattrapageState(userId!);
    expect(state.identityStatus).toBe("VERIFIED");
    expect(state.attestation).not.toBeNull();
    expect(state.attestation!.status).toBe("VALIDATED");
    expect(state.attestation!.sessionId).toBe(sessionId);
    const code = state.attestation!.code;
    expect(code).toMatch(/^FSA-\d{4}-M\d{2}-\d{5}-[0-9a-f]{5}$/);
    expect(state.notification).toMatchObject({
      type: "ATTESTATION_VALIDATED",
      title: "Attestation disponible",
      link: `/attestations/${state.attestation!.id}`,
    });

    // 8) Le candidat voit le document et son bouton de téléchargement.
    const listResponsePromise = page.waitForResponse(
      (response) =>
        response.request().method() === "GET" &&
        response.url().includes("/api/user/attestations"),
      { timeout: 90_000 },
    );
    await page.goto("/attestations");
    expect((await listResponsePromise).status()).toBe(200);
    await expect(page.getByText(code, { exact: true }).first()).toBeVisible();

    await page.goto(`/attestations/${state.attestation!.id}`);
    await expect(
      page.getByRole("button", { name: /Télécharger \(PDF\)/ }),
    ).toBeEnabled();

    // 9) PDF servi par la redirection courte, puis vérification publique
    //    depuis un navigateur SANS session : la boucle est bouclée.
    const pdf = await page.request.get(
      `/api/verifier/pdf?code=${encodeURIComponent(code)}`,
      { maxRedirects: 0, timeout: 90_000 },
    );
    expect(pdf.status()).toBe(307);
    expect(pdf.headers()["cache-control"]).toBe("private, no-store, max-age=0");

    const publicContext = await browser.newContext();
    const publicPage = await publicContext.newPage();
    publicPage.setDefaultNavigationTimeout(120_000);
    await publicPage.goto(`/verifier?code=${encodeURIComponent(code)}`);
    await expect(publicPage.getByText(code, { exact: true })).toBeVisible();
    await expect(publicPage.getByText(RATTRAPAGE_NAME)).toBeVisible();

    const publicApi = await publicContext.request.get(
      `/api/verifier?code=${encodeURIComponent(code)}`,
      { timeout: 90_000 },
    );
    expect(publicApi.status()).toBe(200);
    const proof = (await publicApi.json()) as {
      attestation?: { proof?: { valid?: boolean } };
    };
    expect(proof.attestation?.proof?.valid).toBe(true);

    await adminContext.close();
    await publicContext.close();
  });
});
