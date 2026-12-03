# Branche de relecture — refonte complète FSA

**Branche :** `feat/review-complete` · **Worktree :** `/home/audest/attestations-fsa/.worktrees/review-complete`
**Base :** `main` `f2cfb27` (travail candidat commité). Fusions `feat/wave3-integration` puis `feat/homepage-integration`, **sans conflit**.
**Date :** 3 décembre 2026.

> ⚠️ **Ne pas pousser, ne pas déployer.** Cette branche est uniquement destinée à la relecture. Le travail non commité présent sur `main` pendant la session (`lib/attestations/proof.ts`, scripts de backfill de sceaux) n'a volontairement pas été intégré.

---

## 1. Contenu de la branche

### Page d'accueil publique (branche `feat/homepage-integration`)
- Hero unique image, voile aplat, contraste renforcé, CTA et accès rapides conformes.
- Catalogue alimenté par `getPublicFormations()` (9 formations réelles du seed) — aucune formation inventée.
- Sessions réelles via `lib/home/home-data.ts` (`getHomeSessions`) : formation, date/heure `Africa/Porto-Novo`, durée masquée avant ouverture, statut et type `OFFICIAL`/`MOCK` en texte.
- Présentation factuelle de la ferme, parcours 3 étapes / 6 jalons aligné backend, FAQ véridique, infos pratiques, attestations et CTA final.
- Header mobile (libellé visible « Vérifier », bouton de fermeture dans le panneau, cibles 44 px), footer, SEO (canonical, sitemap, manifest `start_url: "/"`).
- 11 captures : `docs/homepage-refonte/screenshots/` ; 10 viewports de 320×568 à 1920×1080, 0 débordement.

### Valeur probante des attestations (Vague 1 — `feat/proof-integrity`)
- `lib/attestations/proof-mutation.ts` : point unique de rescellement + régénération PDF + `updateMany` conditionnel.
- Correction approuvée et `claim` (y compris STAGE v2) rescellent ; réémission non destructive (`CLAIMED`/`REVOKED`/soft-delete) ; `deletedAt: null` sur la réémission et le PDF public ; PDF avec référence de sceau vérifiable et autorité émettrice.

### Continuité de service et notes (Vague 2 — `feat/wave2-integration`)
- Matrice de statuts `lib/exams/session-status.ts` : `ARCHIVED`/`EXPIRED` terminaux ; brouillon verrouillé.
- Échéance unique `session.expiresAt` ; barème figé avec structure des parties ; édition d'un examen soumis refusée.
- `isGradesVisible(status, showResults)` sur **toutes** les routes candidat, y compris la réponse de soumission ; whitelists explicites (aucun champ probant sur une attestation verrouillée).
- Notification à l'émission effective, e-mail de résultat conditionnel, erreurs techniques remontées, rattrapage d'identité avec curseur et rapport.

### Cohérence candidat et documentation (Vague 3 — `feat/wave3-integration`)
- `lib/candidate/status-labels.ts` : libellés/tons uniques ; `REVOKED`, `locked`, compteurs corrigés ; onglets « relevé » placeholders retirés.
- Textes d'identité alignés (`recevoir`, pas `passer`) ; bandeau résultats étendu ; `/verifier` `min(5)/max(50)` ; `/verifier-qr` honnête.
- Demandes de correction notifiant les admins ; FAQ, pages légales et 9 documents corrigés.

---

## 2. Livrables documentaires

| Fichier | Contenu |
|---|---|
| `docs/homepage-refonte/01-audit.md` · `02-architecture.md` · `03-composants.md` | Audit, architecture, propriété des composants de la home |
| `docs/homepage-refonte/07-rapport-tests.md` · `08-points-restants.md` | Tests responsive et dette |
| `docs/homepage-refonte/screenshots/*.png` | 11 captures desktop/mobile |
| `docs/flux-correction-attestation/01-audit.md` · `02-plan-correctif.md` | Audit du flux correction → attestation → vérification → relevé, plan en 4 vagues |
| `.../03-vague1-contrat.md` · `04-rapport-vague1.md` | Contrat et rapport Vague 1 |
| `.../05-vague2-contrat.md` · `06-rapport-vague2.md` | Contrat et rapport Vague 2 |
| `.../07-vague3-contrat.md` · `08-rapport-vague3.md` | Contrat et rapport Vague 3 |

---

## 3. Vérifications exécutées sur cette branche

| Commande | Résultat |
|---|---|
| `npx tsc --noEmit --pretty false` | ✅ 0 erreur |
| `npx eslint .` | ✅ 0 erreur, 4 avertissements préexistants (`react-hooks/exhaustive-deps`) |
| `npx vitest run` | ✅ **196 fichiers / 2 090 tests, 0 échec** |
| `node scripts/check-destructive-migrations.mjs` | ✅ 38 migrations, aucune nouvelle migration destructive |
| `NEXT_PUBLIC_APP_URL=https://… APP_URL=https://… BETTER_AUTH_URL=https://… NEXT_DIST_DIR=.next-review npx next build --webpack` | ✅ build de production réussi |

Note build : le premier essai avec le `.env` local a échoué à la collection des pages (`[AUTH] Origine(s) de confiance en HTTP REFUSÉE(S) en production`) — **problème de configuration d'environnement uniquement**, pas de code. Avec des origines HTTPS, le build passe. Le `.env` copié, le `.next-review` généré et les modifications de `tsconfig.json` induites par Next ont été nettoyés ; l'arbre de travail est propre.

### Tests E2E (preuves par branche, non rejoués intégralement ici)
- Home : 6/6 tests, 10/10 viewports, 11 captures (`docs/homepage-refonte/07-rapport-tests.md`).
- `e2e/ui-examen.e2e.ts` et `e2e/identity-rattrapage.e2e.ts` : réussis isolément en Vague 3.
- La suite E2E complète n'est pas verte : boucles de navigation en `next dev` à froid sur `/auth` et `/verifier` ; une assertion périmée sur `verification-publique.e2e.ts` a été corrigée (`5 caractères`).

---

## 4. Points restant à arbitrer avant toute mise en ligne

| # | Point | Nature |
|---|---|---|
| D3/D4 (F12) | `/api/verifier` et `/api/verifier/pdf` ignorent `showResults` : un tiers vérifie un document que son titulaire voit verrouillé | **décision métier** |
| D2 (F5) | Rétrogradation sans rescellement : empreinte d'un document « authentique mais obsolète » divergente | **décision métier** |
| R1 | Authenticité/licence des WebP du hero (aucune photo vérifiable de la ferme) | **décision métier** |
| D5 | Relevé de notes retiré (choix retenu) ; réversible si la FSA veut un vrai relevé scellé | **décision réversible** |
| F15 | Verrou conservateur des parties d'examen soumis (tout PATCH avec `parts` refusé) | correctif ultérieur |
| F17 | `User.examId` vérifié seulement à `/start` | correctif ultérieur |
| Harnais | E2E complet non vert, artefacts non versionnés, sceaux v1 dans certains tests | correctif CI |

Aucune règle métier de score, d'éligibilité ou d'émission n'a été modifiée sans décision explicite. Aucun témoignage, statistique ou certification fictive n'a été ajouté.

---

## 5. Commandes de relecture

```bash
cd /home/audest/attestations-fsa/.worktrees/review-complete
npx tsc --noEmit --pretty false
npx eslint .
npx vitest run
# E2E home (serveur isolé port 3210 + base dédiée) : voir 07-rapport-tests.md
# E2E parcours : pnpm test:e2e (base E2E 5434, port 3100)
```

**Interdit pendant la relecture :** `git push`, déploiement, modification de `main`, modification de `.env*`, `prisma/migrations/**`, `.github/workflows/**`.
