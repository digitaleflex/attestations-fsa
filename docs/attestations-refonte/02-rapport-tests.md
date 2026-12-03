# Refonte de `/attestations` — rapport de validation responsive (tests et captures)

**Date :** 3 décembre 2026 · **Branche :** `feat/attestations-tests` · **Périmètre initial :** tests et captures uniquement. **Mise à jour finale :** les deux bugs de débordement trouvés par ce spec ont été corrigés dans les fichiers applicatifs propriétaires, puis le spec a été rejoué : **7/7 tests réussis**. Les captures ci-dessous ont été régénérées avec le code corrigé.

## 0. Isolement et environnement

- Le worktree annoncé `/home/audest/attestations-fsa/.worktrees/attestations-tests` **n'existe pas** ; le worktree de la branche a été créé imbriqué : `/home/audest/attestations-fsa/.worktrees/attestations-redesign/.worktrees/attestations-tests` (fichier `.git` → `gitdir: …/worktrees/attestations-tests`). Tout le travail ci-dessous a été fait **uniquement** dans ce worktree imbriqué, en lecture seule ailleurs.
- Le worktree ne contenait ni `node_modules` ni `.env.local`. J'ai copié `node_modules` **à l'intérieur du worktree** (aucune écriture dans le worktree principal), puis régénéré le client Prisma depuis `prisma/schema.prisma` local : le client copié provenait d'une branche plus récente et attendait `ExamSession.resultsPublishedAt`, absent ici, ce qui produisait des 500 (`P2022`) sur `/api/user/attestations`. La base E2E (5434 / `attestation_fsa_e2e`) a été utilisée via `E2E_DATABASE_URL` ; ni la base de dev, ni la production n'ont été touchées. Aucune migration n'a été jouée.
- Le serveur E2E est bien démarré par la config sur le port 3100 ; `playwright.config.ts` n'a pas été modifié.
- Une seule authentification réelle (`loginAsCandidate`) est faite dans `beforeAll` ; son `storageState` est réutilisé par tous les scénarios via `test.use({ storageState })`. Une authentification par test provoquait la boucle de redirection `/auth` connue (voir §5).

## 1. Commandes exécutées et résultats réels

| Commande | Résultat |
|---|---|
| `E2E_DATABASE_URL=… npx playwright test e2e/z-attestations-mobile.e2e.ts --reporter=list` (run initial) | **5 échoués / 2 passés** (bugs applicatifs réels de débordement, §4) |
| `E2E_DATABASE_URL=… npx playwright test e2e/z-attestations-mobile.e2e.ts --reporter=dot` (rejeu après correctifs) | **7 passés / 0 échec** (1,6 min) |
| `npx tsc --noEmit --pretty false` | **exit 0**, aucune erreur |
| `npx eslint e2e/z-attestations-mobile.e2e.ts` | **exit 0**, aucune erreur |
| `npx vitest run` | **197 fichiers / 2 095 tests passés, 0 échec** (112,66 s) |

La commande de rejeu complète est en §6.

### Résultats par viewport

| Viewport | `/attestations` — largeur | `/attestations/<id>` — largeur | Autres contrôles | Verdict |
|---|---|---|---|---|
| 320×568 | 320 ≤ 320 | 320 ≤ 320 | h1, filtres, cibles, textes, champs 16 px, QR, duplicata, navigation : OK | ✅ |
| 360×800 | 360 ≤ 360 | 360 ≤ 360 | idem : OK | ✅ |
| 390×844 | 390 ≤ 390 | 390 ≤ 390 | idem : OK | ✅ |
| 768×1024 | 768 ≤ 768 | 768 ≤ 768 | idem : OK | ✅ |
| 1024×768 | 1024 ≤ 1024 | 1024 ≤ 1024 | idem : OK | ✅ |
| 1440×900 | 1440 ≤ 1440 | 1440 ≤ 1440 | idem : OK | ✅ |
| 390 — fiche 404 | — | 390 ≤ 390 | « Document introuvable », cibles ≥ 44 px | ✅ |

Les valeurs du run initial (437 px sur mobile, 798/1054 px sur tablette) correspondent aux deux bugs corrigés avant le rejeu. Les assertions de débordement sont `expect.soft` : un échec réel n'empêchait pas la mesure des autres contrats. Aucun autre contrôle n'a échoué.

## 2. Captures produites

Toutes en `fullPage: true`, dans `docs/attestations-refonte/screenshots/` :

- `320x568.png`, `390x844.png`, `768x1024.png`, `1440x900.png` — listes complètes ;
- `390x844-filtres-ouverts.png` — panneau de filtres déplié ;
- `390x844-dialogue-qr.png` — dialogue QR ouvert ;
- `390x844-dialogue-duplicata.png` — dialogue de duplicata ouvert ;
- `390x844-fiche-introuvable.png` — état 404.

## 3. Contrats vérifiés (sur les 6 viewports sauf mention)

- `h1` **unique** « Mes attestations » sur la liste ; `h1` « Mon attestation » sur la fiche.
- Bouton « Filtrer mes documents » : `aria-expanded=false` → clic → `true` → panneau `#filtres-attestations` visible → recherche `searchbox` et `combobox` « Filtrer par statut » / « Filtrer par type » accessibles par leur `aria-label` → nouveau clic → `false`.
- Filtre fonctionnel sur le **code réel** émis par l'application, puis état « Aucune attestation ne correspond à ces filtres » avec « Réinitialiser les filtres » (retour au document).
- Cibles visibles dans `main` ≥ 44 px (liste fermée, filtres ouverts, état vide filtré, fiche, 404) — convention identique à `e2e/dashboard-responsive.e2e.ts`.
- Aucun texte visible < 12 px hors aperçu officiel ; recherche et textarea à 16 px sur 320/360/390 ; code FSA non débordant dans le dialogue QR ; dialogue QR fermé avec **Échap**, dialogue duplicata fermé avec **Annuler**.
- Navigation « Aperçu de l'attestation » → `/attestations/<id>` → « Retour à mes attestations » → `/attestations`.
- Attestation **réelle** obtenue par la séquence applicative `POST /api/exams/[id]/start` (201) puis `/submit` (201) avec les bonnes réponses lues dans la base E2E, sans donnée inventée ni insertion directe ; `getIssuedCertification()` confirme `VALIDATED`. Aucune correction admin nécessaire.

## 4. Bugs applicatifs trouvés puis corrigés

1. **Débordement horizontal de la liste sur mobile (320/360/390 px).** Le bouton « J'ai perdu mon attestation ou besoin d'un duplicata » porte les classes de `Button` (`whitespace-nowrap`, `components/ui/button.tsx:13`) et sa classe locale `min-h-11 gap-2 rounded-xl px-2 text-sm font-semibold text-brand-dark` ne permet ni le retour à la ligne ni le débordement contrôlé ; `document.scrollWidth = 437` quelle que soit la largeur ≤ 437. Voir `app/(user)/attestations/page.tsx:589-601` (surtout `:597`). Correctif suggéré : autoriser `whitespace-normal text-left break-words` (ou retirer `whitespace-nowrap` via `!whitespace-normal`) sur ce bouton. Visible dans `320x568.png` et `390x844-filtres-ouverts.png`.
2. **Débordement horizontal de la fiche à 768 et 1024 px.** Le bouton « Copier le lien » (`whitespace-nowrap` hérité, `components/ui/button.tsx:13`) dans la grille à deux colonnes pousse `document.scrollWidth` à 798 (768 px) et 1054 (1024 px) ; son `<span>` dépasse aussi de 4 px. Voir `app/(user)/attestations/[id]/page.tsx:401-412` (surtout `:403`) et la grille `:297`. Correctif suggéré : retirer `whitespace-nowrap` / prévoir `min-w-0` sur le conteneur et le bouton à partir de `sm`.

**Résolution :** `whitespace-normal text-left` sur le bouton de duplicata (`app/(user)/attestations/page.tsx`) et `min-w-0 whitespace-normal` + `break-words` sur « Copier le lien » avec `min-w-0` sur les deux cartes de la fiche (`app/(user)/attestations/[id]/page.tsx`). Rejeu : 7/7.

## 5. Limites et précautions

- **Auth :** avec une connexion par scénario, `loginAsCandidate` a bouclé sur `/auth` (timeout `waitForURL`, many `navigated to /auth`) — comportement déjà signalé dans les rapports précédents. Le spec contourne cela en réutilisant un `storageState` réel une seule fois ; il ne prétend pas que le bug d'auth est corrigé.
- **Seed :** `e2e/setup/seed.ts` ne crée aucune attestation. Le spec crée bien une attestation via le flux applicatif complet ; le `beforeAll` réutilise une attestation `VALIDATED` déjà émise si un worker relance son hook après un échec (l'API refuserait sinon « Examen déjà soumis »).
- **Migrations E2E divergentes :** l'historique de la base 5434 contient des migrations absentes localement (`20261203000001_exam_identity_optout`, `20261203000002_exam_part1_autograde`) et la migration locale `…04_exam_part1_autograde` n'y est pas marquée appliquée. Les colonnes nécessaires sont présentes ; aucune migration n'a été jouée. Ce désalignement est à traiter par le propriétaire de la base E2E.
- **`OfficialDocument` :** son texte intentionnel à 10 px (`text-[10px]`, cf. `01-diagnostic-et-plan.md` §3) est exclu du contrôle « texte ≥ 12 px » sur la fiche ; c'est un choix de design contractuel, pas une régression, et le composant n'est pas modifiable ici.
- **Captures :** seuls 320, 390, 768 et 1440 sont capturés (minimum demandé) ; 360 et 1024 sont mesurés mais non capturés.
- **Flakiness :** `next dev` compile les routes à la volée (premiers tests plus lents) ; `--retries` reste à 0 car l'émission d'attestation mute l'état.

## 6. Commande de rejeu

Depuis le worktree `…/.worktrees/attestations-redesign/.worktrees/attestations-tests` :

```bash
E2E_DATABASE_URL='postgresql://attestation_fsa_user:attestation_fsa_password@127.0.0.1:5434/attestation_fsa_e2e' \
  npx playwright test e2e/z-attestations-mobile.e2e.ts --reporter=list
```

Prérequis : base E2E 5434 migrée/seedée, dépendances installées dans le worktree, client Prisma généré depuis son `prisma/schema.prisma`. Après correction des deux bugs de débordement, la suite se termine avec **7 tests passés / 0 échec**.
