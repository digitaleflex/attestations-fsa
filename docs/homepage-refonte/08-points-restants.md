# Points restants — refonte de la page d'accueil FSA

**Date :** 3 décembre 2026 · **Source :** audit `01-audit.md`, arbitrages `02-architecture.md`, liste `03-composants.md`, et exécution réelle des tests consignée dans `07-rapport-tests.md`.
**Règle :** aucun correctif applicatif n'a été appliqué pendant la phase tests (les fichiers des autres flux restent intacts). Chaque point indique s'il relève d'un **correctif proposé** (technique, portée par le flux propriétaire) ou d'une **décision métier** (contenu, données ou choix produit).

---

## Priorité 1 — à trancher avant toute mise en ligne

| # | Point | État constaté | Action |
|---|---|---|---|
| R1 | **Authenticité / licence des WebP du hero** | `hero-aquaculture.webp` et sa variante mobile sont des scènes aquacoles génériques, sans crédit ni licence documentée dans le dépôt ; aucune photo vérifiable de la ferme n'est disponible (`01-audit.md` §1.6, P21). La home n'utilise plus que l'image unique mais conserve ce visuel. | **[décision métier]** Fournir une photographie autorisée de la Ferme Agro-Piscicole Saint André + mention de licence/crédit, ou retirer le visuel. Aucune image inventée ni recadrée abusivement. |
| R2 | **Copie de préinscription trompeuse dans `FormInscription.tsx`** | Le formulaire annonce encore « Inscription envoyée avec succès ! » et promet un recontact « très prochainement », alors que l'API crée une **demande** (`Contact` `FORMATION_INSCRIPTION`), sans compte ni inscription définitive (`01-audit.md` P4). La nouvelle home est alignée, ce flux ne l'est pas. | **[correctif proposé]** Remplacer par « Demande de préinscription envoyée — elle ne vaut pas inscription définitive » et supprimer tout délai promis. Fichier hors périmètre de la phase tests : à porter par le flux propriétaire. |
| R3 | **Reproductibilité des tests interactifs d'hydratation** | Avec `HOME_PREVIEW_URL=http://127.0.0.1:3210`, la WebSocket HMR est bloquée dans Chromium, React ne s'hydrate pas et le menu mobile reste inerte (`aria-expanded` stable à `false`). Le test passe avec `http://localhost:3210` (voir `07-rapport-tests.md` §1 et §7). | **[correctif proposé / décision technique]** Documenter `localhost` dans la configuration E2E isolée, ou étendre `connect-src` de la CSP (`proxy.ts`, hors périmètre) pour autoriser `ws:` en développement. La cause exacte n'a pas été isolée au-delà du contournement. |

---

## Priorité 2 — important, à planifier

| # | Point | État constaté | Action |
|---|---|---|---|
| R4 | **Aucun champ image/durée sur `Formation`** | `prisma/schema.prisma` ne contient ni image ni durée ; les 9 cartes utilisent un pictogramme `GraduationCap` et aucune photo ni durée inventée (`02-architecture.md` §5). | **[décision métier]** Ajouter les champs (migration `prisma/**` hors périmètre) et fournir les visuels/licences, ou accepter durablement des cartes sans image. |
| R5 | **Sections sessions non exercées avec de vraies données** | La base de prévisualisation isolée contient **0 `Exam`** (le seed ne crée que les 9 formations). La section « Prochaines sessions d'examen » s'affiche donc uniquement en état vide ; le rendu des cartes (durée masquée avant `opensOn`, statut/type en texte, `accessLabel`) n'a pas été testé en conditions réelles. | **[correctif proposé]** Prévoir un jeu de données d'examen explicitement identifié comme de test dans un environnement E2E dédié, ou tester ces cartes sur une base de recette. Aucun examen fictif n'a été créé ici. **[décision métier]** si la source des données de recette doit être validée. |
| R6 | **`force-dynamic` global (PPR backlog)** | `app/layout.tsx:14` force le rendu dynamique de toutes les pages, home incluse ; aucun statique/PPR (`BACKLOG.md` PER-01). Non modifié : changer la stratégie de rendu dépasse le périmètre. | **[décision technique]** Arbitrer PPR/ISR après intégration, en vérifiant l'impact sur les sessions d'examen (données temps réel) et le nonce CSP. |
| R7 | **Image OG au mauvais format** | `app/(public)/layout.tsx` référence une image Open Graph de **500×500** au lieu des **1200×630** recommandés (`01-audit.md` §1.7). | **[correctif proposé]** Créer un visuel 1200×630 dérivé de la charte (sous réserve de R1) et mettre à jour `metadata.openGraph.images`. Flux shell, hors périmètre tests. |
| R8 | **`/verifier-qr` annonce le scan désactivé** | La page publique de vérification par QR indique que le scan est désactivé alors que la home renvoie vers `/verifier` (saisie de code). Incohérence d'offre constatée dans l'audit. | **[décision métier]** Réactiver le scanner ou retirer/corriger la page et ses liens. |
| R9 | **FAQ et pages légales historiques non alignées** | `/faq` et `/legal/*` conservent des affirmations anciennes (résultats immédiats, partage LinkedIn « en un clic », limites de tentatives dans les CGU) contraires au backend et aux nouveaux textes de la home (`02-architecture.md` §4). **Hors périmètre** explicite de la refonte. | **[décision métier]** Planifier une passe de refonte rédactionnelle de ces pages avec le service juridique/pédagogique. |
| R10 | **Écart seed ↔ production sur `Production d'aliment`** | 10e formation réelle présente seulement dans les scripts `create-exam-production-aliment.ts` / `create-exam-blanc-aliment.ts`, absente du `prisma/seed.ts` et donc du catalogue de la home (9 cartes). | **[décision métier]** Décider si elle doit être publique ; si oui, l'ajouter au seed et garantir la cohérence avec les scripts de production. |
| R11 | **Cache formations non invalidé** | `getPublicFormations()` (`lib/data-public.ts`) utilise `unstable_cache` avec TTL 1 h et tag `formations` ; aucun chemin d'invalidation observé lors d'une modification par l'admin (`01-audit.md` §1.3). Constat d'audit, **non rejoué** pendant cette phase. | **[correctif proposé]** Déclencher `revalidateTag('formations')` sur les mutations admin concernées ou réduire le TTL. Hors périmètre (`app/api/**`, `lib/data-public.ts`). |
| R12 | **Tests E2E candidat préexistants en échec** | `test-results/.last-run.json` signale des échecs sur les parcours candidat (boucle de redirection `/auth`), indépendants de la home (`01-audit.md` §1.7). Non relancés ici (base E2E publique 5434 volontairement épargnée). | **[correctif proposé]** reprendre dans le flux candidat/E2E ; vérifier la cause avant d'intégrer ces specs en CI. |
| R13 | **Environnement de test : `node_modules` local obligatoire pour Turbopack** | Sans répertoire `node_modules` réel dans la racine du worktree, Turbopack échoue (« Could not find the Next.js package ») et le serveur répond 500 ; un symlink vers le worktree parent ne suffit pas. Une copie par hardlinks a été utilisée (gitignorée). | **[correctif proposé]** `pnpm install --frozen-lockfile` dédié au worktree de tests, ou documenter la copie locale dans la procédure de rejeu (`07-rapport-tests.md` §8). |

---

## Priorité 3 — améliorations / couverture à élargir

| # | Point | État constaté | Action |
|---|---|---|---|
| R14 | **Aucun vrai moteur mobile ni second navigateur testé** | Chromium desktop 1255 uniquement. WebKit 2388 et Firefox 1572 ne sont pas installés sur la machine ; Chrome Android et Safari iOS n'ont pas été émulés autrement que par des viewports Chromium. | **[décision technique]** Installer les navigateurs (`npx playwright install webkit firefox`) et ajouter des projets `devices['iPhone …']` / `devices['Pixel …']` si la matrice mobile doit être certifiée. Ne pas présenter les captures actuelles comme des tests iOS/Android réels. |
| R15 | **Contraste WCAG non calculé automatiquement** | Les tests couvrent la taille de police (≥ 12 px), les cibles (≥ 44 px), le focus visible (outline ≥ 2 px) et la présence des libellés de statut ; ils ne calculent pas de ratio de contraste, ne testent pas de lecteur d'écran ni de daltonisme. | **[correctif proposé]** Ajouter un contrôle de contraste programmatique (ex. axe-core) et un passage manuel lecteur d'écran si une certification d'accessibilité est visée. |
| R16 | **Timings non représentatifs de la production** | Mesures faites sur `next dev` (LCP 1 804 ms à 390 px, 736 ms à 1440 px au dernier run), sans throttling, avec variation importante entre runs ; elles sont consignées comme observations locales, pas comme Core Web Vitals. | **[décision technique]** Mesurer sur build de production avec Lighthouse/Web Vitals + réseau throttlé avant toute communication chiffrée. |
| R17 | **Avertissement console sur police préchargée** | Le navigateur signale une police `woff2` préchargée puis non utilisée dans les secondes suivant `load` (observé pendant les tests, non bloquant). | **[correctif proposé]** Vérifier le `preload` généré par `next/font` et le retirer/ajuster si le message persiste en production. |
| R18 | **`vitest run` non relancé pendant la phase tests** | La phase d'intégration a validé 187 fichiers / 1 947 tests, `tsc` et `eslint` OK. Ici, seuls `tsc --noEmit` et `eslint` sur les deux nouveaux fichiers Playwright ont été relancés (exit 0). | **[correctif proposé]** Si une revalidation est souhaitée, relancer `npx vitest run` dans le worktree d'intégration avant fusion. |

---

## Synthèse des 3 points les plus importants

1. **R1 — provenance/licence de l'image du hero** : bloque toute validation éditoriale/juridique de la home ; décision métier.
2. **R2 — copie de préinscription encore fausse dans `FormInscription.tsx`** : risque d'induire le candidat en erreur malgré une home alignée ; correctif simple mais hors périmètre de ce flux.
3. **R3/R5 — fiabilité de la vérification interactive et couverture des sessions** : l'hydratation dépend de `localhost` dans l'environnement de test et aucune carte de session réelle n'a pu être exercée (0 `Exam` dans la base isolée) ; correctifs d'environnement et de jeu de données à planifier.
