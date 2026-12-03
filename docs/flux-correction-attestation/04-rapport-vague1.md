# Vague 1 — rapport de tests (valeur probante des attestations FSA)

**Date :** 3 décembre 2026.
**Worktree :** `/home/audest/attestations-fsa/.worktrees/proof-tests` (branche `feat/proof-tests`, dérivée de `feat/proof-integrity`).
**Périmètre :** mise à jour des tests existants et rédaction de ce rapport uniquement. Aucun fichier applicatif, aucune commande Git d'écriture, aucune migration, aucun déploiement.

---

## 1. Commandes exécutées

| Commande | Résultat |
|---|---|
| `npx vitest run --reporter=dot` (état initial, avant modifications) | 5 fichiers en échec / 15 tests en échec ; 189 fichiers, 1982 tests |
| `npx vitest run` sur les 4 fichiers de routes admin / PATCH / cycle de vie | 4 fichiers, 52 tests : vert |
| `npx vitest run` sur `attestation-reseal`, `issue`, `verifier-pdf-download` | 3 fichiers, 39 tests : vert |
| `npx tsc --noEmit --pretty false` | 0 erreur |
| `npx eslint` sur les 7 fichiers de test modifiés | 0 erreur |
| `npx vitest run --reporter=dot` (vérification finale) | **189 fichiers / 1995 tests, 0 échec, code de sortie 0** |

Aucun seuil de couverture n'a été modifié ; `vitest.config.ts` et les scripts du `package.json` sont intacts.

---

## 2. Fichiers de test mis à jour

| Fichier | Pourquoi | Nouveaux cas / assertions renforcées |
|---|---|---|
| `tests/api/admin-corrections.test.ts` | La route appelle désormais `applyProofMutation(..., tx)` et écrit le statut de réclamation **dans** `$transaction`. | Client transactionnel complet (`user`, `reclamation`, `attestation.findFirst/updateMany`) ; `ProofMutationError` simulée ; assertion que `applyProofMutation` reçoit `{ attestationId, patch: { fullName } }` et le `tx` ; ordre d'invocation rescellement → `APPROVED` → notification ; 409 (concurrence), 503 (sceau), 404 (attestation absente) sans `APPROVED` ni notification. |
| `tests/api/admin-attestation-actions.test.ts` | Le `RETROGRADE` s'exécute dans `$transaction` ; le mock ne fournissait pas `$transaction`. | `$transaction` avec `tx.examSession.updateMany` et `tx.attestation.update` ; lecture avec `deletedAt: null` ; audit journalisé avec le `tx` ; aucune notification si la transaction échoue ; `REVOKE` reste hors transaction. |
| `tests/api/attestation-by-id.test.ts` | Le `PATCH` final est un `updateMany` conditionnel suivi d'une relecture. | Mock `attestation.updateMany` (`count: 1`) ; `where: { id, deletedAt: null, sealHash: ancien }` ; lecture initiale avec `deletedAt: null` ; rescellement v2 et `pdfUrl: null` ; relecture après écriture ; cas `count: 0` → 409 sans notification ni audit. Le mock `update` reste pour le `DELETE` logique. |
| `tests/api/attestation-lifecycle-301.test.ts` | Même `RETROGRADE` transactionnel que ci-dessus. | Écritures déplacées sur le client transactionnel ; `where` de lecture avec `deletedAt: null` ; archivage + rétrogradation + audit indivisibles ; aucun effet de bord (ni session, ni transaction) sur une ligne supprimée ; absence de notification si la transaction échoue ; maintien de l'assertion « aucun sceau réécrit » (décision D2). |
| `tests/api/attestation-reseal.test.ts` | Le `PATCH` écrit via `updateMany`, et le `claim` passe par `applyProofMutation`. L'ancien test encodait l'absence de rescellement pour un STAGE. | Espions pass-through sur `applyProofMutation` et `sealCertificate` (vraie implémentation exécutée, arguments vérifiés) ; *ancien cas inversé* : « rescelle le STAGE v2 au claim (regeneratePdf: false) » avec `sealCertificate({ status: "CLAIMED", type: "STAGE", sessionId: null })`, vérification HMAC valide et ancien sceau invalide ; `regeneratePdf: false` prouvé par l'absence d'appel au générateur et l'absence de champs PDF réécrits ; garde `sealHash`/`deletedAt: null` ; cas `count: 0` → 409 ; comportement v1 historique conservé dans un test distinct. |
| `tests/lib/attestations/issue.test.ts` | Aucun test ne couvrait la non-réémission (F3/F4). | Attestation `CLAIMED` → `{ created: false, skipped: true }`, aucun `update`, aucun `create` ; idem `REVOKED` ; ligne `deletedAt != null` détectée par le second `findFirst`, aucun `update`, aucun `create` ; `where.deletedAt: null` vérifié sur la lecture principale. |
| `tests/api/verifier-pdf-download.test.ts` | Aucun test ne prouvait le filtre `deletedAt: null` du téléchargement public (F4). | Cas explicite : ligne `deletedAt` non nul avec statut `VALIDATED` et PDF présent → 404, `getSignedUrl` jamais appelé, `where: { code: …, deletedAt: null }` vérifié ; le mock reproduit le filtre Prisma pour que le test porte sur la garde réelle de la route. |

Aucun test existant ne vérifiait les anciennes chaînes PDF (« Sceau v2 », « Emettu le ») ni le libellé « anti-forgery » : aucune mise à jour de ce type n'était nécessaire. La source du générateur porte bien les nouveaux libellés (`Émis le`, `Référence de sceau (à vérifier en ligne)`).

---

## 3. Résultats finaux

```
 Test Files  189 passed (189)
      Tests  1995 passed (1995)
   Duration  154.84 s
```

**0 fichier en échec, 0 test en échec.** `npx tsc --noEmit --pretty false` : 0 erreur. `npx eslint` sur les sept fichiers de test modifiés : 0 erreur.

Comparaison avec l'état initial (189 fichiers / 1982 tests, 15 échecs) : 13 tests supplémentaires, tous verts, aucun test supprimé ni contourné (`it.skip` / `vi.fn()` vide). Le seul test dont l'attente a été **inversée** est le cas STAGE du `claim`, conformément au contrat : il exige désormais le rescellement au lieu de l'absence de rescellement.

---

## 4. Ce qui est désormais prouvé

- **F1 — Correction approuvée sans rescellement :** l'approbation passe par `applyProofMutation` dans la transaction ; la mutation probante et le statut `APPROVED` sont dans le même client ; la notification et l'audit de succès ne partent qu'après succès ; les erreurs de mutation sont mappées vers 400/404/409/503 sans laisser de réclamation approuvée.
- **F2 — Claim d'une attestation v2 :** le claim d'une certification liée **et d'un STAGE sans session** appelle `applyProofMutation` avec `patch: { status: "CLAIMED" }` et `regeneratePdf: false` ; `sealCertificate` reçoit le statut `CLAIMED` ; le HMAC recalculé est valide et l'ancien ne l'est plus ; aucun PDF n'est régénéré ni réécrit. Le comportement historique v1 sans session reste inchangé.
- **F3 — Réémission destructive :** `issueExamAttestation` refuse toute réécriture d'une attestation `CLAIMED` ou `REVOKED` (`skipped: true`, aucun `update`, aucun `create`).
- **F4 — Ligne fantôme après soft-delete :** la réémission ne réanime pas une ligne supprimée (ni `update`, ni `create`) ; `/api/verifier/pdf` demande explicitement `deletedAt: null` et refuse une ligne supprimée même avec un statut publiable et un PDF présent ; le `PATCH` admin lit avec `deletedAt: null`.
- **F6 — Races read-modify-write :** `PATCH /api/attestations/[id]` et le claim écrivent via `updateMany` gardé par `(id, deletedAt: null, sealHash)` ; un `count: 0` donne 409 sans effet de bord ; la rétrogradation est transactionnelle (session + attestation + audit) et n'émet aucune notification en cas d'échec.
- **F7 — Signature imprimée :** le générateur affiche une référence dérivée du vrai `sealHash` et l'autorité émettrice, avec les libellés corrigés ; le filigrane est présenté comme identifiant visuel. Aucun test préexistant n'encode l'ancien libellé, donc aucun test n'a eu besoin d'être corrigé sur ce point.

---

## 5. Points non traités, reportés

| Point | État / raison du report |
|---|---|
| **D2 / F5 — rétrogradation et sceau** | `lifecycle.ts` et `actions/route.ts` ne rescellent pas volontairement un document rétrogradé (choix de préserver la vérification d'un document authentique). Seules la transactionnalité et la garde `deletedAt` ont été ajoutées ; les tests continuent d'exiger l'absence de réécriture du sceau. Décision métier à arbitrer. |
| **D3 / D4 — `showResults` et vérification publique** | `/api/verifier` et `/api/verifier/pdf` ne filtrent pas `showResults` (F12) : un tiers muni du code obtient un document valide alors que son titulaire le voit verrouillé. Hors périmètre Vague 1. |
| **F8 — `withImmutableCode`** | La garde reste testée comme module ; en production la protection est assurée par le filtrage de `PROOF_IMMUTABLE_FIELDS` dans `applyProofMutation`. Aucun test ne prouve l'usage de `withImmutableCode` sur une route réelle. |
| **Libellé `✅ ANTI-FORGERY` dans `components/OfficialDocument.tsx:187`** | Fichier hors périmètre, non modifié. Il s'agit d'un **commentaire source**, pas d'un texte visible ; le composant visible `AttestationWatermark.tsx` affiche déjà « Identifiant visuel ». À nettoyer dans un flux UI. |
| **Mocks morts `@/lib/anti-cheat` et `@/lib/pusher`** | Toujours présents dans `tests/api/exams-submit.test.ts` (F-audit §4.9) : fausse impression de couverture, non traité ici. |
| **E2E UI périmé** | `e2e/ui-examen.e2e.ts:41-46` cherche `/DÉMARRER MON EXAMEN/i` alors que l'UI rend « Démarrer l'épreuve » ; le scénario est exclu du projet `chromium`, donc son échec ne bloque pas la CI. |
| **Sceaux v1 dans `tests/api/verifier.test.ts:8-42`** | Les fixtures construisent encore des sceaux v1 alors que la production émet en v2 ; non modifié (hors liste de fichiers). |

---

## 6. Bugs applicatifs découverts et non corrigés

Aucun bug applicatif nouveau n'a été mis en évidence pendant cette passe de tests. Deux points d'attention restent ouverts, sans lien de cause à effet avec les tests ci-dessus et hors périmètre de modification :

- `PATCH /api/attestations/[id]` relit la ligne avec `findUnique({ where: { id } })` après l'`updateMany` conditionnel, sans `deletedAt: null` : une suppression logique concurrente survenant entre les deux écritures pourrait renvoyer dans la réponse une ligne déjà supprimée.
- Le `claim` lit l'attestation avec `findUnique({ where: { id } })` sans filtre `deletedAt` ; le rescellement passe ensuite par `applyProofMutation`, qui refuse une ligne supprimée (`NOT_FOUND` → 404), mais le message d'erreur n'est pas explicite pour l'utilisateur.

Ces deux points n'ont pas été corrigés : seul le comportement attesté par les tests a été aligné sur l'implémentation livrée.
