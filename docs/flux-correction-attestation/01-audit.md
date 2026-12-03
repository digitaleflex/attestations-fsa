# Audit — flux correction → attestation → vérification → relevé de notes

**Date :** 3 décembre 2026 · **Snapshot audité :** commit `33d6da2` dans `/home/audest/attestations-fsa/.worktrees/audit-flux`.
**Méthode :** 4 agents en lecture seule, parallèles, sur quatre segments (correction/barème, cycle d'attestation, vérification/résultats, cohérence parcours). Aucun fichier modifié, aucune commande Git d'écriture, aucune base interrogée.

> ⚠️ **Caveat Git :** au moment de l'audit, le worktree principal avait des modifications non commitées sur `app/(user)/dashboard/page.tsx`, `app/api/user/dashboard-data/route.ts`, `lib/candidate/dashboard.ts`, `tests/lib/candidate/dashboard.test.ts` et `e2e/dashboard-responsive.e2e.ts`. Certains constats UI du §4 (dashboard, stepper) peuvent déjà être traités dans ce travail en cours. Le diagnostic porte sur le code **commité** et n'a rien touché au travail concurrent.

---

## 1. Cartographie réelle du flux

```
SOUMISSION (POST /api/exams/[id]/submit)
  ├─ 423 hasOpened() · 403 ExamEnrollment ACTIVE (OFFICIAL)
  ├─ 422 findMissingRequired() · 400 délai startedAt+duration+60s
  ├─ QCM auto → scorePart1 ; parties manuelles → scorePart2/3 = null
  ├─ fullyCorrected ? GRADED : PENDING_REVIEW
  ├─ snapshot barème figé answers._customBareme (v1)
  └─ si GRADED + réussi + OFFICIAL → issueExamAttestation()
                                          └─ ⚠ erreur avalée (console.error), réponse 201

CORRECTION ADMIN (POST /api/admin/submissions/[id]/correct)
  ├─ sentinelle null interdite en 1re correction
  ├─ notes par ExamPart.order, bornées par part.points (parts COURANTES ⚠)
  ├─ totalMax figé au snapshot ; finalScore = min(total/totalMax*100, 100)
  ├─ internshipScore hors finalScore ; passed = finalScore >= passingScore
  ├─ updateMany conditionnel → GRADED
  └─ issueExamAttestation() → upsert / REJECTED si échec

ÉMISSION (lib/attestations/issue.ts :: issueExamAttestation)
  gardes : sessionId → session → !MOCK → GRADED+submittedAt → identité VERIFIED
         → réussi → formation → CERT_SEAL_SECRET ≥16 → identité civile complète
  ├─ existante ? update (status/score/mention/PDF/sceau) : create
  └─ statut VALIDATED, code FSA-AAAA-Mmm-NNNNN-xxxxx, PDF v{n}, sceau HMAC v2

RATRAPAGE (PATCH /api/admin/users/[id]/identity action VERIFY)
  └─ jusqu'à 20 sessions GRADED OFFICIAL → issueExamAttestation() (erreurs avalées)

CYCLE DE VIE : PENDING → VALIDATED → CLAIMED ; → REJECTED / REVOKED ; → PENDING (rétrogradation)
               soft-delete → deletedAt + REVOKED (mais verificateur = 404)

PUBLIC : GET /api/verifier (whitelist stricte) · GET /api/verifier/pdf (307, TTL 60s)
CANDIDAT : /api/user/results, /api/user/results/[id], /api/user/exams, /api/user/attestations
RELEVÉ DE NOTES : ❌ aucune API, aucun PDF, aucun document — onglets placeholders
```

---

## 2. Règles réellement appliquées, par étape

| Étape | Règle effective | Source |
|---|---|---|
| Passer un OFFICIAL | `ExamEnrollment ACTIVE`, attribuée par l'admin. **Identité non vérifiée = autorisé** | `lib/exams/eligibility.ts:13-19,36-74` |
| Passer un MOCK | Tout candidat connecté, **aucune attestation** | `lib/exams/eligibility.ts`, `issue.ts:128-130` |
| Complétude | `isRequired !== false`, chaîne/tableau non vide ; 422 avec liste | `lib/exams/completeness.ts:38-94` |
| Score | `finalScore = min(totalScore/totalMax*100, 100)` ; seuil défaut 65 ; mentions 90/80/70/65 | `lib/exams/scoring.ts:278-347` |
| Statut final | QCM seul → `GRADED` ; toute partie manuelle (même 0 pt) → `PENDING_REVIEW` | `submit/route.ts:322-335` |
| Publication notes | `Exam.showResults` (défaut `false`), lu à la lecture — **aucune date de libération par session** | `schema.prisma:291`, `user/results/route.ts:114-128` |
| Recevoir l'attestation | session `GRADED`, `submittedAt`, identité `VERIFIED`, identité civile complète, formation, clé de scellement, PDF | `issue.ts:116-175` |
| Vérification publique | code exact insensible à la casse, whitelist de 12 champs + `proof`, 10 req/h partagées JSON+PDF | `app/api/verifier/route.ts:19-25,156-208` |
| Relevé de notes | **Inexistant** ; l'export RGPD JSON inclut notes et réponses, hors `showResults` | `app/api/user/export/route.ts:102-174`, `docs/results-transcripts/01:3-9` |

---

## 3. Constats classés

### 🔴 Bloquants — valeur probante des attestations

| ID | Constat | Preuve |
|---|---|---|
| **F1** | **Approbation d'une correction d'identité sans rescellement ni régénération PDF.** `PATCH /api/admin/corrections` modifie `fullName`, `birthDate`, `birthPlace` — tous dans la charge HMAC v2 — sans recalculer `sealHash` ni le PDF. Le vérificateur répond alors « empreinte incohérente : données altérées » et le PDF 409, alors que la notification dit « vos documents ont été mis à jour ». | `app/api/admin/corrections/route.ts:76-126,135` ; `lib/crypto/seal.ts:112-118` ; `app/api/verifier/route.ts:123` |
| **F2** | **Claim d'une attestation de stage v2 non rescellé.** `claim` ne rescelle que si `type === "CERTIFICATION" && sessionId`. Les stages émis en v2 ont `sessionId: null` : passer `VALIDATED → CLAIMED` change la charge scellée sans mettre à jour le sceau. Le test existant encode explicitement ce comportement comme « historique ». | `app/api/user/attestations/[id]/claim/route.ts:51-54` ; `lib/stage-attestation/issue.ts:322-343` ; `tests/api/attestation-reseal.test.ts:255-262` |
| **F3** | **Réémission destructive.** `issue.ts` ne reconnaît que `VALIDATED`/`REJECTED` : une attestation `CLAIMED` ou `REVOKED` est écrasée et repasse `VALIDATED` avec nouveau PDF, sans audit de révocation. Le rattrapage d'identité appelle `issueExamAttestation` sur **toutes** les sessions `GRADED` → vérifier l'identité peut réactiver un document révoqué. | `lib/attestations/issue.ts:183-189,214-242` ; `app/api/admin/users/[id]/identity/route.ts:49-57` |
| **F4** | **Ligne fantôme après soft-delete.** `issue.ts` cherche par `sessionId` sans `deletedAt: null` ; le `@@unique([sessionId])` empêche une nouvelle ligne, donc la ligne supprimée est réécrite tout en gardant `deletedAt`. Résultat : `VALIDATED` côté candidat, 404 au vérificateur, mais **PDF téléchargeable** car `/api/verifier/pdf` ne filtre pas `deletedAt`. | `issue.ts:177-179` ; `schema.prisma:231` ; `app/api/verifier/pdf/route.ts:25-31` ; `app/api/verifier/route.ts:71` |
| **F5** | **Rétrogradation au sceau faux.** `lifecycle.ts` modifie `status`, scores et heures (dans la charge v2) sans resceller, et ne efface pas `revokedAt`. Document « authentique » dont l'empreinte recalculée diverge. | `lib/attestations/lifecycle.ts:161-188` ; `app/api/admin/attestations/[id]/actions/route.ts:141-149` |
| **F6** | **Races read-modify-write.** `claim` et `PATCH /api/attestations/[id]` lisent puis écrivent sans `updateMany` conditionnel : une révocation concurrente peut être écrasée. Le flux stage utilise, lui, une transaction sérialisable. | `claim/route.ts:31-55` ; `attestations/[id]/route.ts:176-328` ; `lib/stage-attestation/issue.ts:204-213` |
| **F7** | **Signature imprimée non vérifiable.** Le PDF affiche un « Sceau v2 » qui est un SHA-256 de `JSON.stringify(input)`, différent du `sealHash` HMAC stocké ; il ne mentionne pas l'autorité émettrice et porte une coquille (« Emettu le »). Le filigrane `AttestationWatermark` est un hash 32 bits non cryptographique présenté comme « anti-forgery ». | `lib/attestations/pdf-generator/index.ts:139-164` ; `components/documents/AttestationWatermark.tsx:23-58` |
| **F8** | **Garde de code immuable jamais utilisée en production** (seule la contrainte SQL protège) ; `PATCH` accepte `CERTIFICATION` sans `sessionId` → rejet base 500 générique ; `/api/ready` ne sonde ni la clé de scellement ni le générateur PDF. | `lib/attestations/code-guard.ts:19-69` ; `attestations/[id]/route.ts:30` ; `app/api/ready/route.ts:6-45` |

### 🟠 Élevés — correction, notes, continuité de service

| ID | Constat | Preuve |
|---|---|---|
| **F9** | **Émission silencieuse.** La soumission avale l'échec d'émission (`console.error`) et répond 201 ; le rattrapage d'identité avale aussi ses erreurs. Aucun cron/outbox de réémission : si la clé, le PDF ou le stockage est indisponible, l'attestation n'existe jamais. La séquence de code est consommée avant la génération PDF → trous numérotés. | `submit/route.ts:394-406` ; `identity/route.ts:58-60` ; `issue.ts:250-265` ; `emit.ts:65-76` |
| **F10** | **Rattrapage plafonné à 20 sessions**, sans ordre stable ni curseur, sans filtre sur le réussi/l'existence, sans rapport d'erreurs. Au-delà, aucune voie automatique. | `app/api/admin/users/[id]/identity/route.ts:49-57` |
| **F11** | **Masquage incohérent des notes.** `/api/user/results` exige `isCorrected && showResults`, mais `/api/user/results/[id]`, `/api/user/exams` et `/dashboard-data` utilisent seulement `showResults` : une session `PENDING_REVIEW` avec `showResults=true` expose `scorePart1`, `score`, `totalScore` (notes QCM déjà calculées). Le détail n'est couvert par aucun test comportemental. | `user/results/route.ts:114-128` vs `user/results/[id]/route.ts:89-132` ; `user/exams/route.ts:189-205` |
| **F12** | **Verrouillage contournable.** Le candidat voit `••••-••••-••••` et « Délibération en cours » quand `showResults=false`, mais `/api/verifier` et `/api/verifier/pdf` n'appliquent aucun filtre `showResults` : un tiers muni du code obtient `VALIDATED`, `proof.valid:true`, score et PDF. | `user/attestations/route.ts:121-130` vs `verifier/route.ts:173-208`, `verifier/pdf/route.ts:25-31` |
| **F13** | **Données probantes renvoyées au candidat même verrouillé.** Les listes font `...att` : `certificationScore`, `certificationMention`, `sealHash`, `pdfKey`, `pdfHash` transitent même quand `isLocked:true` ; le détail résultats renvoie `userId`, `gradedBy`, `archiveReason`, configuration complète de l'examen. | `user/attestations/route.ts:125-130` ; `dashboard-data/route.ts:247-252` ; `user/results/[id]/route.ts:101-143` |
| **F14** | **`ARCHIVED` reprenable.** `/start` bloque `COMPLETED/GRADED/PENDING_REVIEW/EXPIRED` mais pas `ARCHIVED` ; `/submit` et `/correct` le refusent ensuite. L'UI le mappe vers « En cours ». | `start/route.ts:106-147` ; `submit/route.ts:240-245` ; `user/exams/route.ts:17-23` |
| **F15** | **Barème éditable après soumission.** Le snapshot fige `totalMax`, mais `validatePartScores` valide contre les `ExamPart` courantes ; le PATCH admin remplace toutes les parties par `deleteMany`+`create`. Anciennes clés `_partScores` inconnues → correction bloquée ; réponses keyées par d'anciens `question.id` → illisibles. | `correct/route.ts:98-104` ; `admin/exams/[id]/route.ts:275-300` ; `admin/submissions/[id]/page.tsx:574-587` |
| **F16** | **Deux sources d'échéance.** `/start` fige `expiresAt = startedAt + duration`, le cron s'en sert avec la grâce de 60 s, mais `/submit` recalcule depuis `startedAt + exam.duration` **courant**. Modifier `duration` en cours de session fait diverger les deux horizons ; le client auto-soumet à 0 sans connaître la grâce. | `start/route.ts:153-155` ; `cron-expire.ts:104-106` ; `submit/route.ts:312-319` ; `exams/[id]/page.tsx:311-315` |
| **F17** | **`User.examId` vérifié seulement à `/start`** ; ni `GET /api/exams/[id]`, ni `/draft`, ni `/submit`, ni les listes candidat. `/draft` n'a d'ailleurs aucun contrôle de statut de session. | `start/route.ts:82-96` ; `draft/route.ts:37-70` ; `exams/[id]/route.ts:33-124` |
| **F18** | **Conflit avec l'outil d'intégrité :** le flux normal produit des sessions `GRADED` avec `scorePart2: null` pour un examen QCM-seul, qualifiées de `CRITICAL` par `scripts/check-data-integrity.ts:289` (et testées comme telles). | `submit/route.ts:335,357` ; `tests/scripts/data-integrity.test.ts:168-182` |
| **F19** | **Deux interfaces de correction divergentes :** `admin/submissions/[id]/page.tsx` préserve le `null` (sentinelle) alors que `components/exams/user-exam-results.tsx:105-139` initialise les notes absentes à `0` et les envoie → `GRADED` avec des zéros au lieu d'un refus. | `correct/route.ts:132-178` ; `user-exam-results.tsx:105-139` |
| **F20** | **`internshipEnabled` rétroactif.** La note est figée dans la session mais sa valeur dans l'attestation est relue depuis l'examen courant ; désactiver le flag après coup écrase la note stockée à la prochaine correction. | `correct/route.ts:206-211` ; `issue.ts:147` |

### 🟡 Moyens — cohérence, transparence, documentation

| ID | Constat | Preuve |
|---|---|---|
| **F21** | **Identité auto-contradictoire :** la carte dit « obligatoire pour passer une épreuve officielle » puis « vous pouvez passer vos épreuves officielles », et plus bas « requise pour recevoir vos attestations ». Le backend confirme la troisième version. | `IdentityVerificationCard.tsx:219,234,263-265` ; `eligibility.ts:17-19` |
| **F22** | **E-mail de résultat mensonger :** « Votre attestation de réussite a été générée automatiquement… téléchargeable dès maintenant », même si l'identité n'est pas vérifiée ; lien vers `/results` au lieu de `/attestations`. Aucun e-mail/notification n'est envoyé au moment où l'attestation est réellement émise. | `lib/email.ts:247-294` ; `correct/route.ts:309-319` ; `issue.ts:280-312` |
| **F23** | **Dashboard « Disponible » sur document verrouillé :** `buildJourney` marque l'étape terminée sur `VALIDATED/CLAIMED` sans tenir compte de `isLocked`, puis propose un lien qui répond 403. | `lib/candidate/dashboard.ts:97-99,140-155` ; `dashboard/page.tsx:64-69,456-478` ; `attestations/[id]/route.ts:105-111` |
| **F24** | **Bandeau d'identité trop restrictif :** « Pour recevoir votre attestation… » n'apparaît que si `passed && !attestation && identityStatus !== VERIFIED` ; il est muet si l'identité est vérifiée mais l'émission a échoué (sceau, PII, formation). | `results/[id]/page.tsx:259-285` ; `issue.ts:150-175` |
| **F25** | **Trois vocabulaires de progression coexistent** : parcours public 3 étapes, stepper candidat 5 étapes, stepper du document 3 étapes (« Création / Examen / Décision »). Le document colore « Examen » en vert pour `REJECTED`. | `app/(public)/page.tsx:21-49` ; `JourneyStepper.tsx:57-92` ; `OfficialDocument.tsx:119-155` |
| **F26** | **Libellés de statut non canoniques** : `VALIDATED` = « Disponible » / « Validée » / « ADMIS » ; `GRADED` = « Corrigé » / « Réussi » / « Admis ». Compteur « Rejetées » ignore `REVOKED`. | `dashboard/page.tsx:64-69` ; `attestations/page.tsx:117-137` ; `OfficialDocument.tsx:75-82` ; `user/attestations/route.ts:133-145` |
| **F27** | **Relevé de notes : promesse sans livraison.** Onglets « Mes Relevés de Notes » et « Détail de mes Résultats » = placeholders vers `/exams` ; mentions « relevé » dans profil et auth ; la doc annonce tour à tour « 80 % en production » avec `/api/user/transcript` et « n'existe pas ». La décision #94 propose de retirer. | `attestations/page.tsx:200-213,486-518` ; `docs/results-transcripts/01:3-9,13-51` ; `docs/decisions-bloquantes.md:176-201` |
| **F28** | **`/verifier-qr` annonce « scan désactivé »** alors que le QR du PDF ouvre `/verifier?code=…` qui fonctionne ; runbook obsolété. Validation client `min(3)/max(64)` plus large que l'API `min(5)/max(50)` ; le `?code=` de l'URL contourne Zod. | `verifier-qr/page.tsx:23-44` ; `verification-url.ts:12,22-40` ; `verifier/page.tsx:22-24,213-218` |
| **F29** | **Vérification publique : écart de transparence.** La whitelist (bien testée) publie `score`, `type`, `proof.pdf.hash`, `downloadPath`, alors que FAQ/CGU/privacy ne promettent que nom, formation, date. L'UI affiche identité et score même si `proof.valid:false`. | `verifier/route.ts:156-208` ; `faq/page.tsx:39-41` ; `cgu/page.tsx:141-146` ; `verifier/page.tsx:94-129` |
| **F30** | **Deux révocations, deux réponses publiques.** Un `REVOKE` admin → 200 avec `revoked:true` ; un soft-delete pose aussi `REVOKED` + `deletedAt` → 404 générique. La page légale dit « vérifiables tant que non révoquées ». | `lifecycle.ts:108-126` ; `verifier/route.ts:52-59,71,125-154` ; `legal/attestations/page.tsx:134-147` |
| **F31** | **Export/stats faux.** L'export admin mappe `CLAIMED` et `REVOKED` vers « En attente » et exporte les lignes supprimées ; les stats candidat ne comptent ni `CLAIMED` ni `REVOKED` mais incluent les supprimées dans `total`. | `admin/attestations/export/route.ts:22-43` ; `user/attestations/route.ts:133-145` |
| **F32** | **Notifications incomplètes.** `sendPushToUser` n'a aucun appelant en production ; les demandes de correction ne notifient personne (`TODO` explicite) ; aucun canal pour « attestation disponible ». | `lib/push.ts:61-66` ; `user/attestations/[id]/correction/route.ts:55` ; `user/profile/correction/route.ts:87-107` |
| **F33** | **Docs obsolètes / contradictoires** sur les statuts (3 au lieu de 5), la correction (`part2Score`/422 au lieu de `partScores`/400), les types (`INTERNAL`, `CASE` inexistants), le relevé, la whitelist publique (SEC-04 classée « non livrée »), le runbook (404 pour `REJECTED`/`REVOKED`). | `docs/exam-management/01,03` ; `docs/attestation-management/01` ; `docs/functionalities-inventory.md:214-224` ; `docs/ops/runbook-incident.md:371` |

### 🔵 Faibles / dette

- `COMPLETED` est un statut fantôme : accepté par `isCorrected`/`isCorrectableStatus`, jamais écrit en production (`scoring.ts:18-35` vs `submit/route.ts:330-335`).
- `MULTIPLE_CHOICE` existe côté API/admin mais l'UI candidat rend une `RadioGroup` et le brouillon n'accepte que des chaînes (`exams/[id]/page.tsx:660-681`, `lib/exam-draft.ts:3-8`).
- Examen sans parties : accepté, `GRADED` à 0, sans garde explicite (`submit/route.ts:247-341`).
- `observations` du correcteur sont **toujours** masquées au candidat, même avec `showResults=true` ; aucun feedback de question (`QuestionOption.feedback`, `modelAnswer`, `gradingNotes` jamais sélectionnés).
- Rate limit `verify` (10/h, JSON+PDF partagés) retombe en mémoire par instance hors Redis → pénalise les employeurs derrière un NAT.
- `official pdf PDF hash` et `downloadPath` exposés publiquement ; URL signée TTL 60 s non persistée.

---

## 4. État des tests — confiance réelle

**Bien couvert :** soumission (401/403/404/409/422/423, score, concurrence, snapshot, délai, `showResults=false`, `part1AutoGrade=false`), complétude, sentinelle de correction, scoring unitaire, éligibilité/inscriptions, cycle de vie attestation, scellement, vérificateur (whitelist stricte, révoqué, soft-delete, PDF 307), rattrapage (2 sessions), E2E API candidat complet.

**Trous importants :**
1. Aucun test comportemental de `user/results/[id]` avec `PENDING_REVIEW + showResults=true` → F11 invisible.
2. Aucun test de `verifier/pdf` avec `deletedAt` ou `REVOKED` → F4 invisible.
3. Aucun test de réémission sur `CLAIMED`/`REVOKED`/soft-deleted → F3/F4 invisibles.
4. Aucun test du claim STAGE v2 (`attestation-reseal.test.ts:255-262` encode le bug comme normal) → F2 invisible.
5. Aucun test de `admin/corrections PATCH` → F1 invisible.
6. Aucun test de concurrence claim/PATCH vs revoke → F6 invisible.
7. Aucun test de la limite 20 du rattrapage ni des erreurs avalées → F9/F10 invisibles.
8. `verifier.test.ts:8-42` construit des sceaux **v1** alors que la production émet en v2 → régressions v2 possibles malgré le vert CI.
9. Mocks morts (`@/lib/anti-cheat`, `@/lib/pusher`) dans les tests de soumission → fausse impression de couverture.
10. **`e2e/ui-examen.e2e.ts:41-46` cherche `/DÉMARRER MON EXAMEN/i` alors que l'UI rend « Démarrer l'épreuve »** (`ExamInstructions.tsx:243-256`) : le seul parcours 100 % UI échoue à la première étape. Il est exclu du projet `chromium` (`playwright.config.ts:58`), donc son échec n'empêche pas la CI de passer.
11. Le parcours candidat E2E principal appelle l'API directement et seede une identité déjà `VERIFIED` : le chemin « réussi → identité non vérifiée → rattrapage » n'est jamais testé.
12. Aucun artefact d'exécution (`test-results/.last-run.json`, `error-context.md`) dans le snapshot : l'état réel du dernier run n'est pas auditable.

---

## 5. Décisions métier à trancher avant tout correctif

| # | Question | État actuel |
|---|---|---|
| D1 | Une révocation est-elle définitive ou réversible avec motif audité ? | Réversible par réémission (F3) |
| D2 | Que devient un document rétrogradé : invalide public ou authentique mais obsolète ? | `PENDING` → invisible, sceau divergente (F5) |
| D3 | La vérification publique doit-elle publier score, hash PDF et chemin de téléchargement ? | Oui, contrairement aux textes légaux (F29) |
| D4 | `showResults=false` doit-il masquer aussi la vérification publique ? | Non (F12) → attestation valide pour un tiers, verrouillée pour son titulaire |
| D5 | Falloir livrer un relevé de notes PDF scellé ou retirer les onglets/mentions ? | Placeholders + doc contradictoire (F27) |
| D6 | Limiter les tentatives ? | Mention CGU, aucune implémentation, aucun compteur |
| D7 | Le blocage par identité doit-il s'appliquer à *passer* ou seulement à *recevoir* ? | Backend = recevoir ; UI et site public = contradictoires (F21) |
| D8 | Faut-il un statut/publication explicite des notes par session (`resultsReleasedAt`) ? | `showResults` global rétroactif (F7 §correction) |
| D9 | Accepter le plafond de 20 sessions de rattrapage, et qui traite les suivantes ? | Aucune voie automatique (F10) |
| D10 | Adopter Ed25519 / rotation de clé ? | HMAC `CERT_SEAL_SECRET`, non rotationnable sous peine de faux « altéré » |

---

## 6. Conclusion

Le **calcul et la correction** sont globalement solides et très bien testés (barème figé, sentinelle, concurrence de soumission, plafond de score). Les risques se concentrent **après** la correction, sur la **valeur probante** : mutations de champs scellés sans rescellement (F1/F2/F5), réémission destructive (F3/F4), échecs silencieux sans rattrapage (F9/F10), et verrouillage contournable (F12).

Le point le plus trompeur pour un candidat reste l'écart entre ce qu'on lui dit (« attestation générée automatiquement », « identité obligatoire pour passer ») et ce que fait le backend. Le relevé de notes, lui, est **une promesse d'interface sans implémentation**.

Le plan correctif proposé dans `02-plan-correctif.md` traite d'abord la valeur probante, puis la continuité de service, puis la cohérence candidat — sans modifier les règles métier tant que D1–D10 ne sont pas arbitrées.
