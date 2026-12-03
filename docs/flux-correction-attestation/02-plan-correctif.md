# Plan correctif — flux correction → attestation → vérification

**Statut : proposition.** Aucun code n'a été modifié. Ce plan suppose les arbitrages D1–D10 de `01-audit.md` §5 tranchés au préalable pour les points marqués « décision métier ».

---

## 1. Principe directeur

Un seul point de vérité par concept :
- **Preuve scellée** : toute mutation d'un champ de la charge v2 passe par une fonction unique `applyProofMutation()` qui rescelle et régénère le PDF.
- **Statut de session** : une seule matrice `canStart / canSubmit / canGrade / canDraft` partagée par toutes les routes.
- **Visibilité des notes** : `gradesVisible = isCorrected(status) && showResults` appliquée uniformément à toutes les routes candidat.
- **Libellés candidat** : une table de statuts unique partagée par dashboard, résultats, attestations et document officiel.

Aucune nouvelle bibliothèque. Aucune migration destructive. Règles métier inchangées sauf décision explicite.

---

## 2. Vagues d'intervention

### Vague 1 — Valeur probante (bloquante)

| Ordre | Action | Fichiers | Risque / test à ajouter |
|---|---|---|---|
| 1.1 | Créer `lib/attestations/proof-mutation.ts` : `applyProofMutation({ id, patch, reason, actor })` — rescelle via `mutationSealData`, régénère le PDF si `isIssued`, audit, `updateMany` conditionnel sur `(id, status, deletedAt:null)`. | nouveau + `lib/attestations/proof.ts`, `lib/crypto/seal.ts` | Refuser l'écriture si `CERT_SEAL_SECRET` absent (503), comme `issue.ts`. |
| 1.2 | Brancher cette fonction sur `admin/corrections PATCH`, `user/attestations/[id]/claim` (y compris STAGE v2), `PATCH /api/attestations/[id]`, `REVOKE`, `RETROGRADE` et soft-delete. | `app/api/admin/corrections/route.ts`, `app/api/user/attestations/[id]/claim/route.ts`, `app/api/attestations/[id]/route.ts`, `app/api/admin/attestations/[id]/actions/route.ts`, `lib/attestations/lifecycle.ts` | Tests : contrôle HMAC après chaque mutation ; plus de `VALIDATED` muet. |
| 1.3 | Rendre la réémission non destructive : `issue.ts` ne repasse jamais `CLAIMED`/`REVOKED`/`deletedAt` en `VALIDATED`; distinguer « mise à jour de scores » et « réactivation » (audit + motif). | `lib/attestations/issue.ts` | Tests : réémission après claim, après revoke, après soft-delete. |
| 1.4 | Ajouter `deletedAt: null` partout : `issue.ts:177`, `claim`, `PATCH`, `verifier/pdf`. | `lib/attestations/issue.ts`, `app/api/verifier/pdf/route.ts` | Test : PDF 404 sur ligne supprimée. |
| 1.5 | Transactionnaliser `actions/route.ts` (archive + update + audit) et le soft-delete. | `app/api/admin/attestations/[id]/actions/route.ts`, `app/api/attestations/[id]/route.ts` | Test : échec simulé de la 2e écriture → aucune mutation. |
| 1.6 | Corriger le PDF : remplacer le « Sceau v2 » SHA non vérifiable par une valeur dérivée de `sealHash`, ajouter l'autorité émettrice, corriger « Emettu le », étiqueter le filigrane comme identifiant visuel. | `lib/attestations/pdf-generator/index.ts`, `components/documents/AttestationWatermark.tsx` | Test : la valeur imprimée est reproductible depuis la ligne. |

### Vague 2 — Continuité de service et notes

| Ordre | Action | Fichiers | Test |
|---|---|---|---|
| 2.1 | Une seule source d'échéance : `/submit` lit `session.expiresAt` (et la grâce), le client utilise la même valeur. | `app/api/exams/[id]/submit/route.ts`, `app/(user)/exams/[id]/page.tsx` | Test : modifier `duration` en cours → même échéance. |
| 2.2 | Matrice de statut partagée : bloquer `ARCHIVED` sur `/start` et `/draft`, garder `EXPIRED` terminal. | `lib/exams/session-status.ts` (nouveau), `start/route.ts`, `draft/route.ts`, `submit/route.ts`, `correct/route.ts` | Tests ARCHIVED/EXPIRED sur les 4 routes. |
| 2.3 | Figer la structure des parties dans `_customBareme` ; valider `_partScores` contre le snapshot ; refuser/versionner l'édition d'un examen déjà soumis. | `lib/exams/scoring.ts`, `correct/route.ts`, `app/api/admin/exams/[id]/route.ts` | Test : re-correction après édition des parties. |
| 2.4 | Uniformiser `gradesVisible = isCorrected(status) && showResults` sur `results/[id]`, `user/exams`, `dashboard-data` ; whitelists explicites (plus de `...submission` / `...att`). | `app/api/user/results/[id]/route.ts`, `app/api/user/exams/route.ts`, `app/api/user/dashboard-data/route.ts`, `app/api/user/attestations/route.ts` | Test : `PENDING_REVIEW + showResults=true` ne expose aucun score. |
| 2.5 | Remonter les erreurs d'émission au candidat : remplacer `console.error` par un événement/outbox + notification, et rendre l'e-mail de résultat conditionnel à `attestationGenerated`. | `submit/route.ts`, `lib/attestations/issue.ts`, `lib/email.ts`, `correct/route.ts` | Test : émission en échec → notification explicite, pas de « générée automatiquement ». |
| 2.6 | Rattrapage robuste : filtrer « sans attestation + réussi », ordre stable, curseur au-delà de 20, rapport émis/ignorés/échecs. | `app/api/admin/users/[id]/identity/route.ts`, `lib/attestations/issue.ts` | Test : 25 sessions → 2 appels, aucune réactivation. |
| 2.7 | Harmoniser les deux interfaces de correction sur la sentinelle `null`. | `components/exams/user-exam-results.tsx`, `app/admin/submissions/[id]/page.tsx` | Test : opening + save sans note → 400. |
| 2.8 | Alignement `verifier/pdf` / `verifier` sur `deletedAt`, `REVOKED`, et décider du filtrage `showResults` (D3/D4). | `app/api/verifier/**`, FAQ/CGU/privacy | Tests whitelist étendus. |
| 2.9 | Corriger l'outil d'intégrité pour accepter `GRADED` sans partie `OPEN`. | `scripts/check-data-integrity.ts` | Test : session QCM-seul non `CRITICAL`. |

### Vague 3 — Cohérence candidat (après arbitrage D5–D7)

| Ordre | Action | Fichiers |
|---|---|---|
| 3.1 | Table de statuts unique (label + ton + lien) consommée par dashboard, résultats, attestations, `OfficialDocument`. | `lib/candidate/status-labels.ts` (nouveau) + 4 vues |
| 3.2 | Alignement du texte d'identité partout sur `eligibility.ts` (« requis pour recevoir l'attestation »). | `IdentityVerificationCard.tsx`, `app/(public)/page.tsx`, `lib/email.ts`, `app/api/user/profile/route.ts` |
| 3.3 | `attestationState` dépend de `isLocked` : plus de « Disponible » + lien 403. Étendre le bandeau d'identité à tout échec d'émission. | `lib/candidate/dashboard.ts`, `results/[id]/page.tsx`, `dashboard/page.tsx` |
| 3.4 | Décider du relevé : livrer un PDF scellé respectant `showResults`, **ou** retirer les onglets placeholders, les mentions 'relevé' et corriger la doc. | `app/(user)/attestations/page.tsx`, `app/(user)/profile/page.tsx`, `app/(public)/auth/page.tsx`, `docs/results-transcripts/**` |
| 3.5 | Notification « attestation disponible » au point d'émission unique, avec idempotence ; câbler `sendPushToUser` ou retirer la promesse doc. | `lib/attestations/issue.ts`, `lib/notifications*`, `docs/notifications/**` |
| 3.6 | Notifier les admins des demandes de correction (TODO explicite). | `app/api/user/attestations/[id]/correction/route.ts`, `app/api/user/profile/correction/route.ts` |
| 3.7 | Harmoniser la validation du code (`min(5)/max(50)` partagé), corriger `/verifier-qr`, ajouter `REVOKED` à `OfficialDocument.statusConfig`. | `app/(public)/verifier/page.tsx`, `verifier-qr/page.tsx`, `components/OfficialDocument.tsx` |

### Vague 4 — Tests et documentation

| Action | Détail |
|---|---|
| Réparer `e2e/ui-examen.e2e.ts` | Remplacer `/DÉMARRER MON EXAMEN/i` par « Démarrer l'épreuve » ; exécuter le projet `chromium-ui-examen` en CI (aujourd'hui exclu du projet `chromium`). |
| Ajouter le scénario E2E manquant | Candidat non vérifié : réussite → pas d'attestation → vérification admin → rattrapage → notification → PDF → vérification publique. Seed dédié sans `identityVerifiedAt`. |
| Combler les trous unitaires | F1–F13 listés dans `01-audit.md` §4, en priorité claim STAGE, correction approuvée, réémission post-révocation, `showResults` public, `PENDING_REVIEW` détail résultats. |
| Remplacer les sceaux v1 des tests | `tests/api/verifier.test.ts:8-42` doit construire des v2. |
| Supprimer les mocks morts | `@/lib/anti-cheat`, `@/lib/pusher` dans `tests/api/exams-submit.test.ts`. |
| Publier les artefacts Playwright | `.last-run.json` / rapport HTML en artefact CI auditable. |
| Mettre à jour la documentation | `docs/exam-management/01,03`, `docs/attestation-management/01`, `docs/results-transcripts/**`, `docs/functionalities-inventory.md`, `docs/ops/runbook-incident.md`, `docs/notifications/**`. |

---

## 3. Organisation en worktrees (si implémentation demandée)

Même méthode que la refonte de la home : worktrees créés sur un commit stable, un propriétaire exclusif par fichier, aucune commande Git d'écriture par les sous-agents, intégration par `git merge --no-ff`, puis `tsc`/`eslint`/`vitest`/E2E.

| Flux | Fichiers (exclusivité) |
|---|---|
| `flux-proof` | `lib/attestations/proof-mutation.ts`, `issue.ts`, `lifecycle.ts`, `claim/**`, `admin/corrections/**`, `attestations/[id]/**`, `admin/attestations/[id]/actions/**`, `verifier/pdf/**`, PDF generator |
| `flux-exam` | `lib/exams/session-status.ts`, `submit/**`, `start/**`, `draft/**`, `correct/**`, `scoring.ts`, `admin/exams/[id]/**`, `check-data-integrity.ts`, `user-exam-results.tsx` |
| `flux-visibility` | `user/results/**`, `user/exams/**`, `user/dashboard-data/**`, `user/attestations/**`, `verifier/**`, `email.ts` |
| `flux-candidate-ui` | `lib/candidate/**`, `dashboard/**`, `results/[id]/page.tsx`, `attestations/page.tsx`, `IdentityVerificationCard.tsx`, `OfficialDocument.tsx`, `app/(public)/page.tsx` |
| `flux-tests` | `tests/**` nouveaux, `e2e/**` nouveaux, documentation |

⚠️ Plusieurs fichiers de `flux-candidate-ui` et `flux-visibility` sont **modifiés en ce moment sur `main`** (`app/(user)/dashboard/page.tsx`, `app/api/user/dashboard-data/route.ts`, `lib/candidate/dashboard.ts`). Ils devront être gelés ou rebasés avant toute implémentation.

---

## 4. Critères d'acceptation proposés

- [ ] Toute mutation d'un champ scellé est suivie d'un rescellement vérifié par `/api/verifier` (`proof.valid:true`) et d'un PDF régénéré.
- [ ] Aucune réémission ne réactive une attestation `CLAIMED`, `REVOKED` ou supprimée sans action admin auditée.
- [ ] Aucune session `ARCHIVED`/`EXPIRED` n'est reprenable, corrigeable ou soumettable.
- [ ] `PENDING_REVIEW + showResults=true` n'expose aucun score sur aucune route candidat.
- [ ] Un tiers avec un code ne peut pas contourner une délibération en cours (si D4 = masquer).
- [ ] Le candidat est notifié au moment où l'attestation existe réellement ; l'e-mail de résultat ne promet pas un document inexistant.
- [ ] `e2e/ui-examen.e2e.ts` passe réellement (libellé corrigé) et un E2E couvre le chemin identité non vérifiée → rattrapage.
- [ ] Les documents `docs/**` cités dans F33 reflètent le code, sans affirmation de fonctionnalité absente.
