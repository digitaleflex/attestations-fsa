# Vague 2 — rapport de tests (continuité de service et notes)

**Date :** 3 décembre 2026.
**Worktree :** `/home/audest/attestations-fsa/.worktrees/wave2-tests` (branche `feat/wave2-tests`, dérivée de `feat/wave2-integration`).
**Périmètre :** mise à jour des tests existants, ajouts de tests de non-régression et rédaction de ce rapport uniquement. Aucun fichier applicatif modifié, aucune commande Git, aucune migration, aucun déploiement.

---

## 1. Commandes exécutées

| Commande | Résultat |
|---|---|
| `npx vitest run` sur les 7 fichiers annoncés en échec (état initial) | 7 fichiers / 15 tests en échec ; 1983 tests passent, 1998 au total |
| `npx vitest run` sur les 7 fichiers après correction des mocks | 7 fichiers, 89 tests : vert |
| `npx vitest run` sur les nouveaux fichiers et fichiers renforcés (deux exécutions ciblées : `exams-start`, `exams-submit-scheduling`, `exams-submit-attestation-pending`, `wave2-candidate-visibility` puis `admin-identity`, `exams-submit-attestation-pending`, `correct-sentinel`, `email`, `data-integrity`, `session-status`) | 9 fichiers distincts, 44 + 106 tests : vert |
| `npx tsc --noEmit --pretty false` | 0 erreur |
| `npx eslint` sur les 15 fichiers de test modifiés/créés | 0 erreur |
| `npx vitest run --reporter=dot` (vérification finale) | **192 fichiers / 2063 tests, 0 échec, code de sortie 0, 151,45 s** |

Aucun seuil de couverture n'a été modifié : `vitest.config.ts` et les scripts du `package.json` sont intacts. Aucun `it.skip`, aucun mock vide destiné à masquer un test.

---

## 2. Fichiers de test mis à jour

| Fichier | Pourquoi | Mises à jour / assertions renforcées |
|---|---|---|
| `tests/admin-submission-part1-manual.test.ts` | La mini-correction n'envoie plus `gradingData.parts` (qui transformait les notes absentes en `null` puis en `0`). | **Ancienne attente inversée** : absence de `partScores: gradingData.parts` ; exigence de `enteredParts`, du filtre `value !== null` et de l'envoi conditionnel des notes legacy (`p1/p2/p3 !== null`). |
| `tests/api/admin-exam-detail.test.ts` | Le PATCH avec `parts` appelle désormais `prisma.examSession.findFirst` (garde F15) puis `prisma.examPart.findMany` en repli. | Mocks ajoutés ; cas introduits : 409 `EXAM_PARTS_LOCKED` avec le message exact et **aucun `exam.update`**, aucun audit ni `revalidateTag` ; PATCH accepté quand la structure est identique au snapshot ; PATCH sans `parts` ne consulte pas la garde. |
| `tests/api/admin-identity.test.ts` | Le rattrapage lit `prisma.attestation.findMany` pour exclure les `sessionId` déjà rattachés, puis lotit les sessions. | Mock `attestation.findMany` ; assertions sur `where: { sessionId: { not: null } }`, `id: { notIn: [] }`, `exam: { type: "OFFICIAL" }`, `orderBy` stable, `take: 20` et le rapport `{ issued, skipped, failed, batches }` ; **25 sessions en 2 lots** avec `cursor`/`skip: 1` ; plafond de 5 lots (100 sessions) ; `CLAIMED`/`REVOKED`/supprimées exclues ; `skipped`/`revoked`/`IDENTITY_NOT_VERIFIED` non comptés comme émis et erreur technique journalisée. |
| `tests/api/exams-draft-eligibility.test.ts` | Nouvelle lecture `prisma.examSession.findFirst` dans la garde de statut du brouillon. | Mock `null` par défaut ; les scénarios d'éligibilité restent strictement inchangés (403, contournement admin, MOCK accepté). |
| `tests/api/exams-draft-scheduling.test.ts` | Idem. | Mock `null` par défaut ; nouveau cas : examen ouvert mais session `ARCHIVED`/`EXPIRED` → 409 `EXAM_SESSION_LOCKED` sur GET/POST/DELETE, sans aucun appel à `saveDraft`/`loadDraft`/`deleteDraft`. |
| `tests/api/exams/draft.test.ts` | Idem. | Mocks ajoutés aux trois verbes ; cas paramétrés `ARCHIVED`/`EXPIRED` → 409 + code, aucune lecture/écriture de brouillon ; non-régression `IN_PROGRESS` avec assertion sur le `where` de la garde. |
| `tests/lib/attestations/issue.test.ts` | `issue.ts` appelle `createNotification` (via `prisma.notification.create`), absent du mock Prisma. | Mock dédié de `@/lib/notifications` ; notification `ATTESTATION_VALIDATED` vérifiée à la création (`userId`, `type`, `link: /attestations/{id}`, `metadata.code`) et sur passage effectif `REJECTED → VALIDATED` ; **aucune notification** sur no-op, changement de score d'une ligne déjà `VALIDATED` ou révocation ; `notified: false` si la notification échoue sans invalider l'attestation scellée. |
| `tests/api/exams-start.test.ts` | Matrice partagée : `ARCHIVED` est terminal. | Nouveau cas : session `ARCHIVED` → 409 « Session terminée », aucun `upsert` ni audit ; le cas `EXPIRED` (400 historique) est conservé. |
| `tests/api/exams-submit-scheduling.test.ts` | Échéance lue depuis `session.expiresAt` et garde `canSubmit`. | Cas : modification de `duration` après `/start` (3600 s → 1 s) → soumission acceptée car `expiresAt` figé ; `expiresAt` dépassé malgré une `duration` rallongée → 400 ; grâce de 60 s respectée ; `PENDING_REVIEW`/`GRADED`/`COMPLETED`/`ARCHIVED`/`EXPIRED` → 409 sans écriture ni émission. |
| `tests/api/correct-sentinel.test.ts` | `canGrade` et 7e argument de `sendExamResults`. | `ARCHIVED`/`EXPIRED`/`IN_PROGRESS`/`PENDING` → 409 sans écriture ni e-mail ; appel à `sendExamResults(..., true)` uniquement si l'attestation a été **créée**, `false` sur simple `updated:true`, avec les bons titre/score/passed ; notification in-app conditionnée en conséquence. |
| `tests/lib/email.test.ts` | `sendExamResults` accepte `attestationGenerated` (défaut `false`). | **Ancienne promesse inversée** : sans 7e argument, ni « générée automatiquement », ni « télécharger dès maintenant », ni CTA « Télécharger mon attestation » ; texte neutre + « Voir mes résultats » ; avec `true`, promesse et CTA présents, sujet et score inchangés ; aucun CTA sur un échec d'examen. |
| `tests/scripts/data-integrity.test.ts` | F18 : `scorePart2: null` n'est plus `CRITICAL` sans partie OPEN. | Nouveaux cas : session `GRADED` QCM-seul (examen `part2Enabled: false`) → 0 critique ; alerte `FSA.session.graded` maintenue quand la partie OPEN existe. |
| `tests/api/exams-submit-attestation-pending.test.ts` **(nouveau)** | Aucun test ne couvrait la remontée d'échec d'émission de la Vague 2. | Erreur technique → 201 + `attestationPending: true`, notification GENERAL au candidat et `notifyAllAdmins`, sans message brut (chemin de clé, `PDF_GENERATION`) dans la réponse ; exception d'émission → même comportement ; codes de motif `PDF_GENERATION`/`SEAL`/`FORMATION`/`IDENTITY_INCOMPLETE` ; `IDENTITY_NOT_VERIFIED` et `skipped` → aucune notification ni drapeau ; émission réussie → silence. |
| `tests/api/wave2-candidate-visibility.test.ts` **(nouveau)** | Aucun test comportemental ne couvrait `PENDING_REVIEW + showResults=true` ni l'attestation verrouillée sur les listes. | Sur `results/[id]`, `user/exams` et `dashboard-data` : tous les champs de notes et `passed` nuls, `partScores` vide, `answers` réduit au barème, whitelist sans `userId`/`gradedBy`/`expiresAt`/`archiveReason` ; sur `user/attestations` et `dashboard-data` : code masqué, aucun champ probant (scores, mentions, observations, `sealHash`, `pdfKey`, `pdfHash`, `pdfVersion`), stats « non délivrable » ; non-régression du document déverrouillé. |
| `tests/lib/exams/session-status.test.ts` **(nouveau)** | Les helpers partagés n'étaient pas testés directement. | Matrice complète `canStart`/`canSubmit`/`canGrade`/`canDraft`/`isSessionTerminal` (statuts ouverts, corrigés, terminaux, valeurs absentes) et `isGradesVisible` (strictement `showResults === true` et statut corrigé). |

---

## 3. Résultats finaux

```
 Test Files  192 passed (192)
      Tests  2063 passed (2063)
   Duration  151.45 s
```

**0 fichier en échec, 0 test en échec.** `npx tsc --noEmit --pretty false` : 0 erreur. `npx eslint` sur les 15 fichiers de test modifiés/créés : 0 erreur.

Comparaison avec l'état initial (7 fichiers / 15 tests en échec, 1998 tests au total) : **65 tests supplémentaires**, tous verts. Aucun test supprimé ni contourné. Deux attentes ont été **inversées** conformément au contrat : la sentinelle `null` de la mini-correction et la promesse d'attestation dans l'e-mail. L'absence de notification sur no-op a été ajoutée aux assertions existantes de `issue.ts` (renforcement, sans changement de critère métier).

---

## 4. Ce qui est désormais prouvé (critères §6)

- [x] **Une session `ARCHIVED`/`EXPIRED` ne peut plus être démarrée ni avoir de brouillon écrit.** `/start` : `ARCHIVED` → 409, `EXPIRED` → 400, aucun `upsert` ; `/draft` : 409 `EXAM_SESSION_LOCKED` sur GET/POST/DELETE, aucun appel à `saveDraft`/`loadDraft`/`deleteDraft` ; `/submit` et `/correct` : 409 sans écriture ; matrice unitaire complète.
- [x] **Une session `PENDING_REVIEW` avec `showResults=true` n'expose aucun score sur aucune route candidat.** `results/[id]`, `user/exams` et `dashboard-data` : scores, pourcentage, réussite et observations nuls ; `partScores` vide et `answers` limité au barème ; whitelist sans champs internes. `/api/user/results` conserve sa garde historique `isCorrected && showResults` (test de non-régression existant).
- [x] **Une attestation verrouillée n'expose aucun champ probant dans les listes candidat.** `user/attestations` et `dashboard-data` : code masqué, `isLocked: true`, zéro champ probant, stats comptées comme non délivrables ; le document déverrouillé garde ses champs d'affichage (aucun sceau/clé PDF jamais exposé).
- [x] **Modifier les parties d'un examen déjà soumis est refusé (409) sans écriture.** `EXAM_PARTS_LOCKED` avec le message contractuel, aucun `exam.update` (donc aucun `deleteMany`/`create` imbriqué), aucun audit ni revalidation ; structure identique au snapshot toujours acceptée ; PATCH sans `parts` non concerné.
- [x] **Une écheance modifiée en cours de session ne change pas la date limite de soumission.** `/submit` lit `expiresAt` posé par `/start` ; réduire `duration` de 3600 s à 1 s n'interdit pas la soumission ; une `expiresAt` dépassée reste refusée malgré une `duration` rallongée ; grâce de 60 s respectée.
- [x] **Le candidat est notifié quand l'attestation est réellement émise ; l'e-mail de résultat ne promet pas un document inexistant.** `ATTESTATION_VALIDATED` à la création et au passage effectif `REJECTED → VALIDATED`, jamais sur no-op/score/révocation, sans faire échouer l'émission ; `sendExamResults(..., attestationGenerated)` conditionne texte et CTA ; `/correct` transmet `created` et non `updated`.
- [x] **Le rattrapage d'identité traite au-delà de 20 sessions, sans réactiver une attestation récupérée/révoquée.** 25 sessions en 2 lots avec curseur et `skip: 1`, ordre stable, plafond explicite de 5 lots (100), exclusion de tous les `sessionId` déjà rattachés (y compris `CLAIMED`/`REVOKED`/supprimés), rapport `{ issued, skipped, failed, batches }`, erreurs techniques journalisées sans annuler la vérification.

---

## 5. Points non traités, reportés

| Point | État / raison du report |
|---|---|
| **D3 / D4 — `showResults` et vérification publique** | `/api/verifier` et `/api/verifier/pdf` ne filtrent pas `showResults` (F12) : un tiers muni du code obtient un document valide (score, PDF, `proof.valid`) alors que son titulaire le voit verrouillé. Décision métier explicitement hors Vague 2. |
| **F17 — `User.examId`** | La restriction à un examen spécifique reste vérifiée seulement à `/start` ; ni `/api/exams/[id]`, ni `/draft`, ni `/submit`, ni les listes candidat. À planifier. |
| **D5 — relevé de notes** | Aucune API, aucun PDF, aucun document : les onglets « Mes Relevés de Notes » restent des placeholders vers `/exams`, et la documentation reste contradictoire. |
| **Steppers et libellés (F25/F26)** | Trois vocabulaires de progression coexistent ; `VALIDATED`/`GRADED` ont plusieurs libellés et le compteur « Rejetées » ignore `REVOKED`. Vague 3 (UI). |
| **E2E UI périmé** | `e2e/ui-examen.e2e.ts:41-46` cherche `/DÉMARRER MON EXAMEN/i` alors que l'UI rend « Démarrer l'épreuve » (`ExamInstructions.tsx`) ; le scénario est exclu du projet `chromium`, donc son échec ne bloque pas la CI. |
| **Sceaux v1 dans `tests/api/verifier.test.ts:8-42`** | Les fixtures construisent encore des sceaux v1 alors que la production émet en v2 : des régressions v2 peuvent passer malgré le vert CI. Fichier hors liste de propriété de cette vague. |
| **F21 / F23 / F24 — textes et bandeaux candidat** | Identité « obligatoire pour passer » vs « pour recevoir », dashboard « Disponible » sur document verrouillé, bandeau d'identité muet après échec technique :UI/copy non traités. |

---

## 6. Bugs applicatifs relevés et points restants

Un bug applicatif a été découvert pendant la passe de tests puis **corrigé dans ce worktree** (hors du périmètre initial du flux tests, avec l'accord du pilote) : `/submit` appliquait encore `exam.showResults !== false` seul. La réponse d'une session `PENDING_REVIEW` exposait donc `scorePart1`/`totalScore`/`finalScore` avant la correction définitive. La route utilise désormais `isGradesVisible(finalStatus, exam.showResults)` ; les trois tests qui encodaient l'ancien comportement ont été inversés, et les mocks d'examen ont reçu `showResults: true` (valeur réelle d'un examen publiant ses notes). Le critère §6 « aucune note sur aucune route candidat » est désormais respecté, y compris sur la réponse de soumission.

Points encore ouverts :
1. **Les `?? 0` subsistent dans les deux interfaces de correction.** `components/exams/user-exam-results.tsx:151,208-213,376,380` et `app/admin/submissions/[id]/page.tsx:420` transforment une note absente en `0` *à l'affichage* (total live, pourcentage, toast, note de stage). Le payload envoyé à l'API respecte bien la sentinelle (tests vérifiés), mais un correcteur peut croire qu'une partie non notée vaut zéro.
2. **Verrou F15 trop conservateur sur les examens à questions.** `app/api/admin/exams/[id]/route.ts:114-123` fabrique des IDs de questions synthétiques (`__a_creer_...`) au lieu d'utiliser ceux du payload, puis `:156` les compare aux IDs réels figés dans le snapshot. Dès qu'une copie soumise existe et que les parties contiennent des questions, **tout** PATCH avec `parts` est refusé en 409, même pour une réécriture à l'identique ou une simple modification de durée de partie. Le refus est sûr (aucun ID de question n'est réécrit), mais bloque aussi les éditions légitimes : un flux dédié (conservation des IDs) est à prévoir.
3. **Repli historique à deux sources d'échéance.** `app/api/exams/[id]/submit/route.ts:353-356` retombe sur `startedAt + exam.duration` pour les sessions sans `expiresAt`. Le comportement est documenté pour les copies historiques, mais une telle session reste sensible à une modification de `duration` ; une migration des `expiresAt` manquants serait nécessaire pour une source unique absolue.
