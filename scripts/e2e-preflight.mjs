#!/usr/bin/env node
/**
 * Pré-vol E2E (#501) : échoue vite avec un message actionnable au lieu de
 * laisser Playwright tourner 4 minutes vers un timeout incompréhensible.
 *
 * Vérifie, sans rien muter :
 *  1. le port de l'app (3100) est libre — un `next dev` résiduel (run
 *     précédent tué, serveur lancé à la main) sert sinon des sessions
 *     invalides et fait échouer la suite en `ERR_ABORTED` / boucles /auth ;
 *  2. postgres E2E (5434) accepte les connexions — sinon `pnpm e2e:setup`
 *     (ou `pnpm e2e:db:up`) n'a pas été lancé.
 *
 * Ne tue jamais un processus : la décision de `pkill` appartient à
 * l'opérateur (voir le message d'erreur). Exécuté automatiquement avant
 * `pnpm test:e2e` via le hook `pretest:e2e`.
 */
import net from "node:net";

const APP_PORT = Number.parseInt(process.env.E2E_APP_PORT ?? "3100", 10) || 3100;
const DB_URL = process.env.E2E_DATABASE_URL ?? "";
const DB_PORT = Number.parseInt(DB_URL.split(":").pop()?.split("/")[0] ?? "5434", 10) || 5434;

function probe(host, port, timeoutMs = 2000) {
  return new Promise((resolve) => {
    const socket = new net.Socket();
    const done = (open) => {
      socket.destroy();
      resolve(open);
    };
    socket.setTimeout(timeoutMs);
    socket.once("connect", () => done(true));
    socket.once("timeout", () => done(false));
    socket.once("error", () => done(false));
    socket.connect(port, host);
  });
}

const failures = [];

// 1. Le port de l'app doit être LIBRE (Playwright démarre son propre serveur).
if (await probe("127.0.0.1", APP_PORT)) {
  failures.push(
    `[e2e] Le port ${APP_PORT} est déjà occupé : un \`next dev\` résiduel sert probablement des sessions périmées.\n` +
      `      Vérifiez avec : ss -ltnp | grep ${APP_PORT}\n` +
      `      Puis libérez-le, par exemple : pkill -f "next dev -p ${APP_PORT}"\n` +
      `      Ne lancez jamais votre propre serveur sur ce port : Playwright démarre le sien.`,
  );
}

// 2. Postgres E2E doit répondre.
if (!(await probe("127.0.0.1", DB_PORT, 3000))) {
  failures.push(
    `[e2e] Postgres E2E injoignable sur 127.0.0.1:${DB_PORT} : lancez \`pnpm e2e:setup\` (db + migrate + seed).`,
  );
}

if (failures.length > 0) {
  console.error(failures.join("\n"));
  process.exit(1);
}
console.log(`[e2e] pré-vol OK (port ${APP_PORT} libre, postgres :${DB_PORT} joignable).`);
