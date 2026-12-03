# Rapport de tests — page d'accueil FSA (phase 8)

**Date :** 3 décembre 2026 · **Worktree :** `/home/audest/attestations-fsa/.worktrees/home-tests` · **Branche :** `feat/homepage-tests` (créée depuis `feat/homepage-integration`).
**Périmètre :** tests Playwright réels sur la home composée de 6 sections, captures 10 viewports, accessibilité clavier, menu mobile, métadonnées, liens internes, timings locaux.
**Isolement :** aucun fichier du worktree principal lu en écriture, aucun `git add/commit/push`, aucune commande git de modification, aucun `.env` du worktree principal modifié, ports 3100 et 5434 non utilisés.

---

## 1. Environnement réellement utilisé

| Élément | Valeur |
|---|---|
| Worktree / branche | `.worktrees/home-tests` / `feat/homepage-tests` |
| Base isolée | Conteneur Docker `fsa-home-preview`, image `postgres:17-alpine`, `127.0.0.1:5544 -> 5432`, user/password `fsa`/`fsa`, base `attestations_fsa` |
| Port de vérification | Le port 5544 et le port 3210 étaient libres avant création (`ss -ltnp`) |
| Migrations | `npx prisma migrate deploy` : toutes les migrations appliquées, aucune erreur |
| Seed | `npx prisma db seed` : 9 formations créées (`Formation de base`, `Production d’alevins`, `Grossissement`, `Système d’élevage`, `Pisciculture intensive`, `Pisciculture associée`, `Gestion et entrepreneuriat aquacole`, `Pisciculture extensive`, `Polyculture`) ; vérifié par `prisma db execute` puis requête SQL directe |
| Données d'examen | **0 ligne dans `Exam`** (`SELECT count(*) FROM "Exam"` → 0). La section « Prochaines sessions » s'affiche donc en état vide ; aucune carte de session réelle n'a pu être exercée |
| Serveur | `NEXT_DIST_DIR=.next-home-preview npx next dev -p 3210` (Turbopack, Next 16.4.6) ; `curl -s -o /dev/null -w '%{http_code}' http://127.0.0.1:3210/` → **200** |
| `.env.local` | Fichier **non suivi** du worktree : `DATABASE_URL`/`DIRECT_DATABASE_URL` sur 5544, `NEXT_PUBLIC_APP_URL`/`BETTER_AUTH_URL` = `http://127.0.0.1:3210`, secrets factices ≥ 32 chars, `ADMIN_USER_IDS=""`, `EMAIL_FROM=test@fsa.local`, `APP_TIMEZONE=Africa/Porto-Novo`, `STORAGE_DRIVER=local` ; aucun secret réel, aucune clé `UPSTASH_REDIS_*` |
| Navigateurs | **Chromium uniquement** (Playwright 1.65.1, révision 1255 installée et exécutable). WebKit (2388) et Firefox (1572) : répertoires/absents des exécutables → **non testés**. Chrome Android et Safari iOS : **non testés** (aucun vrai moteur mobile ; ce sont des viewports Chromium desktop redimensionnés, sans UA/tactile mobile) |

### Correctifs d'environnement apportés (aucun code applicatif modifié)

1. Le lancement initial `npx next dev -p 3210` renvoyait **500** : Turbopack refusait de résoudre `next/package.json` hors de la racine du worktree (les dépendances n'existaient que dans le worktree parent). Un simple symlink `node_modules` vers le parent ne suffit pas (Turbopack ne traverse pas les liens hors racine). Une **copie locale par hardlinks** (`cp -al` depuis le `node_modules` parent, répertoire gitignoré) a permis le démarrage normal.
2. Avec `HOME_PREVIEW_URL=http://127.0.0.1:3210`, le HTML était servi mais **React ne s'hydratait pas** : la WebSocket HMR `/_next/hmr` échouait (`ERR_INVALID_HTTP_RESPONSE`, puis `ERR_BLOCKED_BY_LOCAL_NETWORK_ACCESS_CHECKS` quand la CSP était retirée), aucun effet React ne s'exécutait et le clic sur le hamburger laissait `aria-expanded="false"`. En ciblant `http://localhost:3210` via `HOME_PREVIEW_URL`, l'hydratation fonctionne et tous les tests passent. **La cause précise n'a pas été isolée au-delà de ce contournement** ; la valeur par défaut de la config reste bien `http://127.0.0.1:3210`, conformément à la consigne. Le canonical reste celui du serveur (`http://127.0.0.1:3210`) et est vérifié contre cette origine, pas contre l'URL du navigateur.
3. `next dev` a réécrit `tsconfig.json` (ajout des chemins `.next-home-preview/**`) ; le fichier a été restauré à sa version initiale après les tests.

---

## 2. Commandes exécutées et résultats

```bash
# 1) Base isolée
docker run -d --name fsa-home-preview \
  -e POSTGRES_USER=fsa -e POSTGRES_PASSWORD=fsa -e POSTGRES_DB=attestations_fsa \
  -p 127.0.0.1:5544:5432 postgres:17-alpine
docker exec fsa-home-preview pg_isready -U fsa -d attestations_fsa      # ready

DATABASE_URL='postgresql://fsa:fsa@127.0.0.1:5544/attestations_fsa?schema=public' npx prisma migrate deploy
DATABASE_URL='postgresql://fsa:fsa@127.0.0.1:5544/attestations_fsa?schema=public' npx prisma db seed
printf 'SELECT count(*) AS formations FROM "Formation";' | \
  DATABASE_URL='postgresql://fsa:fsa@127.0.0.1:5544/attestations_fsa?schema=public' \
  npx prisma db execute --stdin --schema prisma/schema.prisma          # OK (9 noms vérifiés en psql)

# 2) Serveur de prévisualisation
NEXT_DIST_DIR=.next-home-preview npx next dev -p 3210                   # HTTP 200

# 3) Suite de tests
HOME_PREVIEW_URL=http://localhost:3210 \
  npx playwright test -c e2e/homepage.playwright.config.ts             # 6 passed

# 4) Vérifications statiques
npx tsc --noEmit                                                        # exit 0
npx eslint e2e/homepage-responsive.e2e.ts e2e/homepage.playwright.config.ts   # exit 0
```

- **Premier run** (avec l'URL `127.0.0.1`) : 5 passés / 1 échec (`menu mobile`, `aria-expanded` restant `false`) — échec d'environnement/hydratation décrit ci-dessus, **pas** un défaut du composant.
- **Run final** (URL `localhost`, base et serveur identiques) : **6 tests passés en 54,4 s**, 1 worker, Chromium, 0 retry.
- `npx vitest run` **n'a pas été relancé** ici : les chiffres validés dans le worktree d'intégration sont **187 fichiers / 1 947 tests**, tsc et eslint OK ; ils sont conservés tels quels, sans réexécution.
- Les tests E2E candidat préexistants n'ont pas été lancés (hors périmètre, base dédiée différente).

---

## 3. Résultat par viewport

Pour les 10 lignes : `scrollWidth === innerWidth` (aucun débordement horizontal), un seul `h1` non vide, **7/7** titres de sections présents et visibles (`hero-title`, `formations-title`, `sessions-title`, `farm-title`, `journey-title`, `faq-title`, `cta-title`), **5/5** liens principaux présents (`/formations`, `/examens`, `/verifier`, `/formations/inscription`, `/auth`) et **3/3** CTA textuels présents. Aucune cible visible < 44 px, aucun texte visible < 12 px.

| Viewport | `scrollWidth`/`innerWidth` | Cibles ≥ 44 px vérifiées | Textes vérifiés | Cartes formation / session | Capture |
|---|---:|---:|---:|---:|---|
| 320×568 | 320 / 320 ✅ | 26/26 ✅ | 217 ✅ | 9 / 0 | `320x568.png` |
| 360×800 | 360 / 360 ✅ | 26/26 ✅ | 217 ✅ | 9 / 0 | `360x800.png` |
| 375×812 | 375 / 375 ✅ | 26/26 ✅ | 217 ✅ | 9 / 0 | `375x812.png` |
| 390×844 | 390 / 390 ✅ | 26/26 ✅ | 217 ✅ | 9 / 0 | `390x844.png` |
| 430×932 | 430 / 430 ✅ | 26/26 ✅ | 217 ✅ | 9 / 0 | `430x932.png` |
| 768×1024 | 768 / 768 ✅ | 26/26 ✅ | 217 ✅ | 9 / 0 | `768x1024.png` |
| 1024×768 | 1024 / 1024 ✅ | 30/30 ✅ | 222 ✅ | 9 / 0 | `1024x768.png` |
| 1366×768 | 1366 / 1366 ✅ | 30/30 ✅ | 222 ✅ | 9 / 0 | `1366x768.png` |
| 1440×900 | 1440 / 1440 ✅ | 30/30 ✅ | 222 ✅ | 9 / 0 | `1440x900.png` |
| 1920×1080 | 1920 / 1920 ✅ | 30/30 ✅ | 222 ✅ | 9 / 0 | `1920x1080.png` |

**Total : 10/10 viewports conformes, 0 échec.** Les cibles comptées sont les liens/boutons visibles du header, du hero et du footer ; les éléments masqués (nav desktop sous 1024 px, panneau mobile fermé) sont exclus. Le contrôle typographique porte sur les éléments de texte visibles hors `aria-hidden`/`sr-only` et vérifie un `font-size` calculé ≥ 12 px.

---

## 4. Tests d'accessibilité, menu, métadonnées et liens

### Clavier et focus (390×844)
- Le **premier Tab** place le focus sur `a[href="#contenu-principal"]` « Aller au contenu principal » ; `matches(':focus-visible') === true`, `outline-width = 2px`.
- **Entrée** déplace le focus vers `<main id="contenu-principal">` (`tagName = MAIN`, `id = contenu-principal`). ✅

### Menu mobile (390×844)
- `aria-expanded` : `false` → clic → `true` → **Échap** → `false`. ✅
- Panneau `#public-mobile-menu` visible à l'ouverture, masqué après Échap.
- 7 liens présents dans le panneau : `/formations`, `/examens`, `/demande-stage`, `/formations/inscription`, `/auth`, `/inscription`, `/verifier`. ✅
- Bouton « Fermer le menu » visible **dans** le panneau. ✅
- Après Échap, le focus revient sur le bouton hamburger (`aria-controls="public-mobile-menu"`). ✅
- Capture du panneau ouvert : `docs/homepage-refonte/screenshots/390x844-menu-ouvert.png`.

### Métadonnées
| Contrôle | Valeur observée | Résultat |
|---|---|---|
| `<html lang>` | `fr` | ✅ |
| `<title>` | `Formations et sessions d'examen — Ferme Agro-piscicole Saint André` | ✅ (0 occurrence de « FSA », pas de doublon) |
| `<meta name="description">` | « Découvrez les formations en pisciculture, agriculture et élevage de la FSA à Abomey-Calavi, consultez les sessions d'examen et envoyez une demande de préinscription. » | ✅ |
| `<link rel="canonical">` | `http://127.0.0.1:3210` | ✅ (origines cohérentes avec `NEXT_PUBLIC_APP_URL`) |
| Nombre de `h1` | 1 | ✅ |

### Liens internes (statut HTTP final, redirections suivies)
| Lien | Statut |
|---|---:|
| `/formations` | 200 |
| `/examens` | 200 |
| `/verifier` | 200 |
| `/formations/inscription` | 200 |
| `/auth` | 200 |
| `/formations/5e5f1464-ccba-414d-8c85-8963607b2641` (1re fiche réelle) | 200 |

Aucun 404 ni 500.

---

## 5. Timings — observations locales, **pas** des Core Web Vitals certifiés

Serveur `next dev` (Turbopack, compilation à la volée), réseau local, sans throttling ni terrain : ces valeurs ne peuvent pas être comparées à des seuils CWV ni à une production.

| Viewport | Navigation mur-à-mur | `responseEnd` | DOMContentLoaded | `loadEventEnd` | LCP observé (`PerformanceObserver`, `buffered`) |
|---|---:|---:|---:|---:|---:|
| 390×844 | 2 457 ms | 1 365 ms | 1 682 ms | 2 389 ms | 1 804 ms — élément `IMG` (hero) |
| 1440×900 | 1 123 ms | 444 ms | 489 ms | 1 100 ms | 736 ms — élément `IMG` (hero) |

Variabilité importante entre les deux runs (par exemple 1 378 ms puis 2 457 ms en mobile) : compilation Next, HMR et cache navigateur. Le LCP mesuré est celui de l'image du hero, avec `priority`.

---

## 6. Captures produites

Toutes dans `docs/homepage-refonte/screenshots/`. `fullPage: true` sauf la capture du menu.

`320x568.png` (320×11224) · `360x800.png` (360×10828) · `375x812.png` (375×10385) · `390x844.png` (390×10238) · `430x932.png` (430×9760) · `768x1024.png` (768×7114) · `1024x768.png` (1024×6238) · `1366x768.png` (1366×6062) · `1440x900.png` (1440×6062) · `1920x1080.png` (1920×6062) · `390x844-menu-ouvert.png` (390×844, `fullPage: false`).

Soit **11 captures PNG valides** (10 viewports + menu ouvert).

---

## 7. Échecs, limites et non-testé

- **0 carte de session réelle** : le seed isolé ne crée aucun `Exam`. La section sessions est rendue en état vide (« Aucune session publiée pour le moment. ») ; son rendu avec des données réelles n'a pas pu être vérifié (aucune donnée d'examen inventée).
- **Interactivité dépend de l'URL de prévisualisation** dans cet environnement : avec `127.0.0.1:3210`, l'hydratation React ne se produit pas (WebSocket HMR bloquée) et le test du menu échoue ; avec `localhost:3210`, tout passe. À rejouer avec `HOME_PREVIEW_URL=http://localhost:3210`.
- **Navigateurs** : ni WebKit/Safari iOS, ni Firefox, ni Chrome Android réel ; aucun test de lecteur d'écran, ni de simulation de daltonisme. Les contrôles d'accessibilité se limitent au focus visible, aux cibles ≥ 44 px et à la taille de police ≥ 12 px — **aucun calcul automatisé de ratio de contraste WCAG** n'a été effectué.
- **Production non testée** : serveur de développement uniquement, pas de `next build`/`next start`, pas de mesure réseau throttlée ; les timings ne sont pas des CWV.
- **Avertissement console** observé : police `636a5ac981f94f8b-s.p.woff2` préchargée puis non utilisée dans les quelques secondes suivant `load` (avertissement navigateur, non bloquant).
- Suite E2E candidat préexistante et `npx vitest run` non relancés ; leurs états sont reportés dans `08-points-restants.md`.

---

## 8. Commande exacte pour rejouer

Depuis `/home/audest/attestations-fsa/.worktrees/home-tests` (le port 5544 doit être libre) :

```bash
# Environnement isolé (une seule fois)
docker run -d --name fsa-home-preview \
  -e POSTGRES_USER=fsa -e POSTGRES_PASSWORD=fsa -e POSTGRES_DB=attestations_fsa \
  -p 127.0.0.1:5544:5432 postgres:17-alpine
cp -al /home/audest/attestations-fsa/node_modules ./node_modules   # gitignoré, nécessaire à Turbopack
# .env.local attendu : DATABASE_URL 5544, NEXT_PUBLIC_APP_URL/BETTER_AUTH_URL 3210, secrets factices

DATABASE_URL='postgresql://fsa:fsa@127.0.0.1:5544/attestations_fsa?schema=public' npx prisma migrate deploy
DATABASE_URL='postgresql://fsa:fsa@127.0.0.1:5544/attestations_fsa?schema=public' npx prisma db seed

# Serveur (laisser tourner dans un autre terminal)
NEXT_DIST_DIR=.next-home-preview npx next dev -p 3210
curl -s -o /dev/null -w '%{http_code}\n' http://127.0.0.1:3210/   # 200

# Tests (URL localhost impérative pour l'hydratation ici)
HOME_PREVIEW_URL=http://localhost:3210 \
  npx playwright test -c e2e/homepage.playwright.config.ts

# Nettoyage
docker rm -f fsa-home-preview
```

Les observations détaillées sont écrites par la spec dans `/tmp/opencode/home-preview-observations.json` (hors du dépôt) et le résultat lisible par machine dans `/tmp/opencode/home-preview-results.json`.
