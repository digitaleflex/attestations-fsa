/**
 * `globalSetup` Playwright : (re)prépare la base E2E avant la suite.
 *
 * Ne démarre pas l'application (c'est le rôle de `webServer` dans
 * `playwright.config.ts`) et n'écrit jamais d'attestation : voir `seed.ts`.
 */
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { createE2ePrismaClient } from "./db";
import { seedE2eData } from "./seed";
import { E2E_BASE_URL, E2E_STORAGE_DIR } from "./env";

/**
 * Vide le stockage local des PDF du run précédent (#258).
 *
 * Les PDF de test vivent hors du dépôt (voir `E2E_STORAGE_DIR`) : sans ce
 * reset, chaque run empile des documents orphelins dans le répertoire
 * temporaire. Le garde-fou refuse toute suppression hors de `os.tmpdir()`.
 */
async function resetE2eStorage(): Promise<void> {
  const target = path.resolve(E2E_STORAGE_DIR);
  const tmp = path.resolve(os.tmpdir());
  if (target === tmp || !target.startsWith(tmp + path.sep)) {
    throw new Error(
      `[e2e] Refus : E2E_STORAGE_DIR ("${target}") est hors de os.tmpdir() — rien n'est supprimé.`,
    );
  }
  await fs.rm(target, { recursive: true, force: true });
}

/**
 * Pré-compile les routes les plus utilisées avant les tests.
 *
 * Le serveur E2E tourne en `next dev` : la première requête sur une route
 * coûte plusieurs secondes (compilation à la volée). Sans ce préchauffage,
 * les premiers tests frôlent leurs délais d'attente et deviennent instables.
 */
async function warmUpRoutes(): Promise<void> {
  const routes = [
    "/api/health",
    "/",
    "/auth",
    "/formations",
    "/examens",
    "/verifier",
    "/api/public/settings",
    // Pages candidat : les plus lourdes à compiler (client + graphes).
    // Sans session, la réponse est une redirection : la compilation a
    // quand même eu lieu, c'est tout ce que le warm-up exige.
    "/dashboard",
    "/exams",
    "/results",
    "/attestations",
    "/internships",
    "/profile",
    "/notifications",
  ];

  for (const route of routes) {
    try {
      await fetch(`${E2E_BASE_URL}${route}`, { redirect: "manual" });
    } catch {
      // Le préchauffage est un confort : une route en échec ne doit pas
      // faire échouer la suite (les tests le constateront eux-mêmes).
    }
  }
}

export default async function globalSetup(): Promise<void> {
  await resetE2eStorage();

  const prisma = createE2ePrismaClient();
  try {
    const summary = await seedE2eData(prisma);
    console.log(
      `[e2e] seed OK — examen "${summary.examName}" ` +
        `(${summary.questionCount} questions QCM), candidat ${summary.candidateEmail}`,
    );
    if (summary.repairedCandidateCredential) {
      console.warn(
        "[e2e] ⚠️ BUG SEED APPLICATIF : le candidat semé n'avait aucun Account " +
          'providerId="credential" valide (prisma/seed.ts ne le crée que pour ' +
          "l'admin, avec un accountId incompatible better-auth 1.7). " +
          "Le harnais E2E a complété ce compte de test — à corriger côté seed.",
      );
    }
  } finally {
    await prisma.$disconnect();
  }

  await warmUpRoutes();
}
