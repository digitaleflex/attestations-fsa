# Vague 3 — rapport de tests (cohérence candidat, UI et E2E)

**Date :** 3 décembre 2026.
**Worktree :** `/home/audest/attestations-fsa/.worktrees/wave3-tests` (branche `feat/wave3-tests`, dérivée de `feat/wave3-integration`).
**Périmètre :** tests uniquement (E2E et unitaires) + ce rapport. **Aucun fichier applicatif modifié**, aucune commande Git (pas même en lecture), aucune migration, aucun déploiement. La base E2E (conteneur Docker, port 5434) a été utilisée via `E2E_DATABASE_URL` ; ni la base de dev (5432), ni la base de production, ni le port 3210 n'ont été touchés.

---

## 1. Commandes exécutées et résultats réels

| Commande | Résultat |
|---|---|
| `npx vitest run --reporter=dot tests/lib/candidate/status-labels.test.ts tests/wave3-verifier-validation.test.ts tests/wave3-candidate-ui.test.ts tests/api/wave3-correction-notifications.test.ts tests/api/verifier.test.ts tests/api/exams-submit.test.ts` | **6 fichiers / 55 tests, 0 échec** |
| `npx vitest run --reporter=dot` — 1er run (concurrent avec l'installation des dépendances) | 196 fichiers / 2090 tests : **8 échecs**, tous dans `lib/storage/s3-driver.test.ts` (les mocks `@aws-sdk/client-s3` n'ont pas été appliqués : tentative de résolution DNS de `fsa-private.s3.auto.amazonaws.com`). |
| `npx vitest run --reporter=dot` — 2e run, environnement stabilisé | **196 fichiers / 2090 tests, 0 échec, code 0, 261,23 s** |
| `npx vitest run --reporter=dot lib/storage/s3-driver.test.ts` (vérification isolée du flake) | 1 fichier / 10 tests, 0 échec |
| `npx tsc --noEmit --pretty false` | 0 erreur |
| `npx eslint e2e/ui-examen.e2e.ts e2e/identity-rattrapage.e2e.ts tests/lib/candidate/status-labels.test.ts tests/wave3-verifier-validation.test.ts tests/wave3-candidate-ui.test.ts tests/api/wave3-correction-notifications.test.ts tests/api/verifier.test.ts tests/api/exams-submit.test.ts` | 0 erreur |
| `pnpm test:e2e --list` (état initial) | **Échec** : `sh: 1: playwright: not found` — le worktree n'avait pas de `node_modules` complet (seul le cache Vite de `npx vitest`). |
| `pnpm install --frozen-lockfile --prefer-offline` | OK (33 s) — aucun changement de lockfile, `prisma generate` exécuté. |
| `pnpm exec playwright test e2e/identity-rattrapage.e2e.ts --project=chromium --reporter=list` | Tentative 1 : échec (timeout 30 s sur `POST /api/auth/sign-up/email`, première compilation à 29,9 s). Tentative 2 : échec (timeout 60 s sur `page.goto('/admin/login')`, compilation lente). **Tentative 3 : 1 test réussi en 2,4 min.** |
| `pnpm exec playwright test e2e/ui-examen.e2e.ts --project=chromium-ui-examen --reporter=list` | Tentative 1 : échec (boucle d'authentification sur `/auth`, 30 navigations, aucun `POST /api/auth/sign-in/email`). **Tentative 2 : 1 test réussi en 53,9 s.** |
| `pnpm exec playwright test e2e/verification-publique.e2e.ts --project=chromium --reporter=list` (fichier hors propriété, diagnostic uniquement) | 4 tests en échec : boucle de navigation sur `/verifier` et `/auth` (environnement `next dev` à froid). |
| `... --grep "trop court"` (diagnostic, serveur chaud) | Échec sur l'assertion périmée du test existant (« 3 caractères »). L'assertion a été corrigée en `5 caractères` dans ce worktree (alignement avec `/verifier`), sans modifier le comportement applicatif. |

**État final :** `tsc` 0 erreur, `eslint` 0 erreur sur les 8 fichiers possédés, `vitest run` **196 fichiers / 2090 tests, 0 échec**. Par rapport à l'état d'entrée annoncé (192 fichiers / 2063 tests) : **+4 fichiers, +27 tests**, tous verts. Aucun `it.skip`, aucun `test.fixme`, aucun seuil de couverture ni script modifié.

Le premier run unitaire en échec n'a pas été « corrigé » en modifiant un test : le fichier `lib/storage/s3-driver.test.ts` est un test existant, non possédé ici, et il repasse vert isolément comme au run suivant. Il est consigné comme instabilité d'environnement (§6).

---

## 2. Fichiers ajoutés / modifiés

| Fichier | Statut | Ce que le test prouve |
|---|---|---|
| `e2e/ui-examen.e2e.ts` | Modifié | Le bouton réel est **« Démarrer l'épreuve »** (plus `/DÉMARRER MON EXAMEN/i`) ; les consignes (« Comment l'épreuve se déroule », « Avant de commencer ») sont rendues ; le bouton est désactivé tant que la case n'est pas cochée ; le `POST /start` aboutit en 201 ; le QCM est répondu, le résumé et la confirmation sont affichés, puis `/results` montre « Réussi » sur la carte du bon examen. Aucune modification de `playwright.config.ts` ni du projet `chromium-ui-examen`. |
| `e2e/identity-rattrapage.e2e.ts` | **Nouveau** | Candidat créé par `POST /api/auth/sign-up/email` (`identityStatus: PENDING` par défaut), PII et affectation posées via `PATCH /api/users/[id]`, puis : examen réussi sans attestation → bandeau « Faites vérifier votre identité… » → vérification admin par `PATCH /api/admin/users/[id]/identity` → attestation `VALIDATED` liée à la session + notification `ATTESTATION_VALIDATED` → `/attestations`, bouton PDF, redirection 307 → vérification publique **sans session**. |
| `tests/lib/candidate/status-labels.test.ts` | **Nouveau** | Table complète : `REVOKED` → « Révoquée »/negative ; `locked` → « Délibération en cours »/warning **sans `link`**, quel que soit le statut ; inconnu → « Statut inconnu »/neutral ; alias de sessions et d'identité. |
| `tests/wave3-verifier-validation.test.ts` | **Nouveau** | `/verifier` et `/api/verifier` déclarent exactement `min(5)/max(50)` ; messages alignés ; le `?code=` passe par `schema.safeParse` **avant** `setValue`/`onSubmit` ; rejeu comportemental des bornes avec Zod (4 refusé, 5 et 50 acceptés, 51 refusé). |
| `tests/wave3-candidate-ui.test.ts` | **Nouveau** | Plus d'onglet « Mes Relevés de Notes » / « Détail de mes Résultats » ni de mention « relevé » ; lien « Voir mes résultats » → `/results` ; compteur « Rejetées » inclut `REVOKED` ; dashboard : `attestationStatusLabel(..., { locked })` et lien conditionné à `!isLocked` ; `OfficialDocument` connaît `REVOKED` ; textes d'identité et bandeau des deux cas d'échec d'émission. |
| `tests/api/wave3-correction-notifications.test.ts` | **Nouveau** | `notifyAllAdmins` appelé **exactement une fois** par demande créée (attestation et profil), avec `type/titre/message/lien` factuels et sans cuid ni valeur corrigée ; **aucun appel** sur 401/400/404. |
| `tests/api/verifier.test.ts` | Modifié | La fixture scelle désormais en **v2** via `attestationSealPayload` ; `proof.sealVersion === 2` est exigé ; une altération d'un champ couvert **uniquement en v2** (`sessionId`) invalide la preuve ; nouveau cas `code` de 51 caractères → 400 sans lecture base. |
| `tests/api/exams-submit.test.ts` | Modifié | Suppression des mocks morts `@/lib/anti-cheat` et `@/lib/pusher` (3 entrées `deps`, 2 `vi.mock`, 3 initialisations). Les 19 tests du fichier passent sans eux : la route de soumission n'importe ni l'un ni l'autre. |

---

## 3. Ce qui est désormais prouvé (critères §6 du contrat)

- [x] **Un même statut porte le même libellé partout.** La table unique est testée exhaustivement (`REVOKED` = « Révoquée ») ; dashboard, attestations, stepper et document officiel sont vérifiés comme consommateurs de cette table.
- [x] **Aucune attestation verrouillée n'est affichée « Disponible » avec un lien 403.** `locked` prime sur le statut stocké, produit « Délibération en cours » sans `link`, et le lien du dashboard est conditionné à `!att.isLocked`.
- [x] **Les onglets placeholders du relevé ont disparu.** Aucune mention « relevé » dans la page ; lien « Voir mes résultats » → `/results` ; le compteur « Rejetées » inclut `REVOKED` (arbitrage D5 : aucun PDF de relevé inventé).
- [x] **Le texte d'identité est cohérent.** La carte dit « requis pour recevoir vos attestations. Vous pouvez passer vos épreuves sans attendre » ; le bandeau de résultat couvre l'identité non vérifiée **et** l'échec d'émission hors identité.
- [x] **`/verifier` accepte les mêmes longueurs que l'API.** `min(5)/max(50)` des deux côtés, y compris pour un `?code=` d'URL ; l'API refuse 51 caractères avant toute requête base.
- [x] **Les sceaux de test sont en v2.** Les tests du vérificateur ne peuvent plus rester verts sur une régression v2.
- [x] **Les demandes de correction notifient les administrateurs**, une seule fois, vers `/admin/corrections` ou `/admin/attestations`, sans fuite de données.
- [x] **Le parcours 100 % interface est réparé et exécutable** (projet `chromium-ui-examen`, à lancer explicitement en CI).
- [x] **Le chemin « identité non vérifiée → rattrapage » est couvert de bout en bout** : l'attestation n'existe pas avant la vérification admin, apparaît après, notifie le candidat, produit un PDF vérifiable par un tiers sans session.

---

## 4. Points restants, hors périmètre de cette vague

| Point | État / raison du report |
|---|---|
| **D3 / D4 — `showResults` et vérification publique** | `/api/verifier` et `/api/verifier/pdf` ne filtrent pas `showResults` : un tiers muni du code obtient un document valide (score, PDF, `proof.valid`) alors que son titulaire le voit verrouillé. Décision métier non arbitrée. |
| **F17 — `User.examId`** | Restriction vérifiée seulement à `/start`, pas sur `GET /api/exams/[id]`, `/draft`, `/submit` ni les listes candidat. |
| **F15 — barème éditable / verrou conservateur** | Le garde-fou refuse tout PATCH avec `parts` dès qu'une copie soumise contient des questions, y compris une réécriture à l'identique. Aucun changement de règle métier ici. |
| **D5 — relevé de notes** | Décision retenue et appliquée : retrait des onglets et des mentions. Aucun PDF de relevé livré ; réversible si la FSA décide ensuite d'émettre un vrai document scellé. |
| **F32 — push non câblé** | `sendPushToUser` n'a toujours aucun appelant en production ; la Vague 3 a ajouté les notifications in-app, pas le push. |
| **Artefacts E2E** | Les traces/screenshots de cette session existent dans `test-results/` (ignoré par Git) et les logs dans `/tmp/opencode/`, mais aucun artefact n'est versionné : l'état du dernier run reste non auditable depuis le dépôt, comme signalé dans l'audit initial. |
| **`e2e/verification-publique.e2e.ts:42-46`** | Assertion périmée corrigée en « au moins 5 caractères » pendant la passe finale (cohérente avec la validation client/API). Le reste des échecs diagnostiqués sur ce fichier est lié à des boucles de navigation en `next dev` à froid, non rejoué intégralement ici. |
| **Valeur probante résiduelle (F5/D2, F12/D3-D4)** | F1–F4 (rescellement aux corrections/claim, réémission non destructive, `deletedAt`) ont été corrigés en Vague 1. Restent ouverts : la rétrogradation sans rescellement (D2) et le vérificateur public qui ignore `showResults` (F12/D3-D4), tous deux soumis à décision métier. |

---

## 5. Bugs applicatifs / observations relevés et non corrigés

1. **Boucle de navigation sur `/auth` et `/verifier` en `next dev` à froid.** Lors des premières exécutions, les pages se rechargeaient en boucle (30 navigations sur `/auth` sans aucun `POST /api/auth/sign-in/email` ; boutons « Se connecter » / « Vérifier » détachés du DOM). Les mêmes specs passent sur un serveur chaud. Ce n'est pas reproductible de façon déterministe : à instruire comme un défaut d'environnement/de rendu, pas à masquer par un `retry` aveugle.
2. **Nettoyage de brouillon après soumission.** Le log du parcours UI montre `DELETE /api/exams/[id]/draft` puis `POST /api/exams/[id]/draft` répondant **409** juste après une soumission réussie (session devenue terminale). Le comportement est sans effet pour le candidat mais l'appel côté client est inutile : à rapprocher du garde-fou F15.
3. **Flake du test S3 existant.** Au premier run complet, 8 tests de `lib/storage/s3-driver.test.ts` ont chargé le vrai SDK AWS au lieu des mocks (tentative de résolution DNS externe) ; le fichier passe isolément (10/10) et au run complet suivant. À surveiller côté harnais Vitest/module mocking, sans modifier ce test ici.
4. **Compte candidat créé par le scénario E2E.** Le spec `identity-rattrapage` utilise un email horodaté dans la base E2E ; les lignes restent après le run (aucune suppression en production, aucune collision avec les autres specs). Un nettoyage idempotent pourrait être ajouté au harnais E2E, mais il toucherait `e2e/setup/seed.ts` (hors propriété).
5. **Écart de seed documenté dans le spec** : `e2e/setup/seed.ts:111-117` force `identityStatus: "VERIFIED"` sur `candidat@example.com`. Le candidat semé ne peut donc pas servir au scénario de rattrapage ; le spec crée son propre candidat via les routes applicatives, sans insertion directe d'attestation ni contournement d'éligibilité.

Aucun correctif applicatif n'a été apporté : tous les constats ci-dessus sont consignés pour le pilote.
