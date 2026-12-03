# Vague 2 — contrat d'implémentation (continuité de service et notes)

**Base :** `feat/wave2-integration` = `main` (`f2cfb27`, travail candidat commité) + fusion de la Vague 1 (`812ecaf`). Aucun fichier en cours de modification sur `main`.

---

## 1. Périmètre

### Inclus
- **2.1** une seule source d'échéance pour la soumission (`ExamSession.expiresAt`) ;
- **2.2** matrice de statuts partagée (`canStart/canSubmit/canGrade/canDraft`), `ARCHIVED` et `EXPIRED` terminaux, garde de statut sur `/draft` ;
- **2.3** structure des parties figée dans le snapshot de barème ; édition d'un examen déjà soumis refusée si elle modifie les parties ; outil d'intégrité aligné ;
- **2.4** visibilité des notes uniforme (`isCorrected(status) && showResults`) + whitelists explicites côté candidat ;
- **2.5** erreur d'émission remontée au candidat et e-mail de résultat conditionnel ;
- **2.6** rattrapage d'identité robuste (sans attestation existante, ordre stable, curseur au-delà de 20, rapport) ;
- **2.7** deux interfaces de correction alignées sur la sentinelle `null`.

### Exclus (décisions métier non arbitrées)
- **D3/D4/F12** : `/api/verifier` et `/api/verifier/pdf` ne changent PAS leur règle `showResults` — un tiers peut vérifier un document verrouillé pour son titulaire. À trancher explicitement avant modification.
- **F17** (`User.examId` vérifié seulement à `/start`) : hors de cette vague, à planifier.
- **D5** (relevé de notes), **D1/D2** (révocation, rétrogradation), **F21** (texte identité), steppers et libellés : Vague 3.

Aucune règle métier de score, d'éligibilité ou d'émission n'est modifiée.

---

## 2. Contrats partagés

### `lib/exams/session-status.ts` (flux exam)
```ts
export function canStart(status: string | null | undefined): boolean;   // IN_PROGRESS, PENDING
export function canSubmit(status: string | null | undefined): boolean;  // IN_PROGRESS, PENDING
export function canGrade(status: string | null | undefined): boolean;   // PENDING_REVIEW, COMPLETED, GRADED
export function canDraft(status: string | null | undefined): boolean;   // IN_PROGRESS, PENDING
export function isSessionTerminal(status: string | null | undefined): boolean; // EXPIRED, ARCHIVED
```
Utilisé par `/start`, `/submit`, `/draft`, `/correct`. Codes HTTP existants conservés (423 avant ouverture, 403 éligibilité, 409 conflit de statut, 400 expiration).

### `lib/exams/grades-visibility.ts` (flux exam)
```ts
export function isGradesVisible(
  status: string | null | undefined,
  showResults: boolean | null | undefined,
): boolean; // showResults === true && isCorrected(status)
```
Utilisé par toutes les routes candidat (flux visibilité). `observations` reste toujours `null`.

### `lib/exams/scoring.ts` (flux exam)
```ts
export interface FrozenPart { order: number; type: string; points: number; questionIds: string[] }
export interface ScoringSnapshot {
  version: 1; maxPart1: number; maxPart2: number; maxPart3: number; totalMax: number;
  parts?: FrozenPart[]; // optionnel pour compatibilité des snapshots historiques
}
export function isPartStructureCompatible(
  snapshot: ScoringSnapshot | null | undefined,
  parts: Array<{ order: number; type: string; points: number; questions: Array<{ id: string }> }>,
): boolean;
```
`createScoringSnapshot` remplit `parts`. `validatePartScores` valide les clés d'ordre contre `snapshot.parts` **quand présentes**, sinon contre les parties courantes (comportement historique). Les snapshots sans `parts` restent valides : aucun test existant ne doit casser.

### Émission — `lib/attestations/issue.ts` (flux flow)
- Après création ou passage effectif à `VALIDATED` (et uniquement dans ce cas), appeler `createNotification({ userId, type: "ATTESTATION_VALIDATED", title, message, link: "/attestations/{id}", metadata: { code } })`.
- Ne pas notifier sur un no-op (`unchanged`) ni sur un simple changement de score d'une attestation déjà `VALIDATED`.
- `createNotification` attrape déjà ses propres erreurs : l'émission ne doit jamais échouer à cause d'une notification.
- Ajouter un champ `notified?: boolean` au retour si utile aux appelants.

---

## 3. Propriété des fichiers

| Worktree | Fichiers exclusifs |
|---|---|
| `wave2-exam` / `feat/wave2-exam` | `lib/exams/session-status.ts` (créé), `lib/exams/grades-visibility.ts` (créé), `app/api/exams/[id]/start/route.ts`, `app/api/exams/[id]/draft/route.ts`, `lib/exams/scoring.ts`, `app/api/admin/exams/[id]/route.ts`, `scripts/check-data-integrity.ts` |
| `wave2-flow` / `feat/wave2-flow` | `app/api/exams/[id]/submit/route.ts`, `app/api/admin/submissions/[id]/correct/route.ts`, `lib/attestations/issue.ts`, `app/api/admin/users/[id]/identity/route.ts`, `lib/email.ts` |
| `wave2-visibility` / `feat/wave2-visibility` | `app/api/user/results/[id]/route.ts`, `app/api/user/exams/route.ts`, `app/api/user/dashboard-data/route.ts`, `app/api/user/attestations/route.ts`, `components/exams/user-exam-results.tsx`, `app/admin/submissions/[id]/page.tsx` |
| `wave2-tests` / `feat/wave2-tests` (après intégration) | `tests/**` à mettre à jour, `docs/flux-correction-attestation/06-rapport-vague2.md` |

Interdit : git (add/commit/push), worktree principal, `.env*`, `prisma/**`, `app/(public)/page.tsx`, `components/home/**`, `lib/candidate/dashboard.ts`, `app/(user)/dashboard/page.tsx` (travail concurrent déjà commité mais hors périmètre), `app/api/verifier/**` (D3/D4).

---

## 4. Détails par flux

### Flux exam
- `/start` : remplacer la liste explicite des statuts bloqués par `canStart(status)` ; `ARCHIVED` devient bloqué (409). Conserver `examId` restriction, 423 `hasOpened`, 401/403/404, audit et `expiresAt = startedAt + duration`.
- `/draft` : appliquer `canDraft(status)` via une lecture de la session (`404`/`409` selon le cas) sur GET/POST/DELETE ; garder auth, rate-limit et `ensureEligible`.
- `/submit` : **appartenant au flux flow** — ne pas le modifier ici.
- `scoring.ts` : snapshot avec `parts`, helper de compatibilité, `validatePartScores` contre snapshot figé quand disponible.
- `admin/exams/[id]` : si un `parts` est fourni et qu'il existe au moins une session soumise, comparer à la structure figée/persistée ; si différente → 409 `EXAM_PARTS_LOCKED` avec message « Les parties d'un examen déjà soumis ne peuvent pas être modifiées. » ; aucun `deleteMany`/`create` dans ce cas. Les PATCH sans `parts` restent inchangés.
- `check-data-integrity.ts` : `GRADED` avec `scorePart2: null` n'est plus `CRITICAL` si l'examen n'a aucune partie `OPEN` (ou `part2Enabled:false`) ; conserver l'alerte si une partie OPEN existe et n'est pas notée.

### Flux flow
- `/submit` : échéance lue depuis `session.expiresAt` (pose `expiresAt` à `/start`) avec la grâce `SUBMIT_GRACE_MS` ; ne plus recalculer depuis `exam.duration` courant. Appliquer `canSubmit(status)`. Remplacer le `console.error` d'échec d'émission par : notification `GENERAL` au candidat + `notifyAllAdmins` **uniquement pour les erreurs techniques** (PDF, sceau, formation, PII) ; ne pas notifier pour `IDENTITY_NOT_VERIFIED` (le rattrapage préviendra) ni pour `skipped`. Réponse : ajouter `attestationPending: true` quand l'émission a échoué sans notification possible ; ne pas exposer le message d'erreur brut au candidat.
- `/correct` : appliquer `canGrade(status)`, appeler `sendExamResults` avec `attestationGenerated: done.attestationGenerated ?? false` et ne pas promettre d'attestation quand elle n'existe pas. Conserver les notifications in-app et les codes d'erreur.
- `lib/email.ts` : `sendExamResults` accepte `attestationGenerated?: boolean` (défaut `false`) ; le paragraphe « générée automatiquement… téléchargeable dès maintenant » et le CTA « Télécharger mon attestation » ne s'affichent **que** si vrai ; sinon texte neutre + lien `/results`. Conserver le sujet, le score et le reste du template.
- `identity/route.ts` : rattrapage avec `where: { userId, status: "GRADED", exam: { type: "OFFICIAL" }, attestation: { none: {} } }` (adapter au nom réel de la relation dans `schema.prisma`), `orderBy: { submittedAt: "asc" }`, `take: 20`, boucle avec curseur/`skip` tant que le lot est plein (plafond de sécurité explicite, ex. 5 lots = 100 sessions), rapport `{ issued, skipped, failed }` renvoyé dans la réponse au lieu d'erreurs avalées. Ne pas réactiver ce que `issue.ts` refuse désormais.

### Flux visibilité
- `results/[id]` : `gradesVisible = isGradesVisible(sub.status, exam?.showResults)` ; remplacer `...submission` par une whitelist explicite (`id`, `examId`, `status`, `startedAt`, `submittedAt`, `gradedAt` si utile, `type`) ; conserver tous les champs de notes existants et `observations: null` ; ne pas exposer `userId`, `gradedBy`, `archivedById`, `archiveReason`, `expiresAt`.
- `user/exams` et `dashboard-data` : `gradesVisible = isGradesVisible(sub.status, exam.showResults)` ; score/finalScore/passed nuls quand non pertinent ; garder `status`, `locked`, `opensAt`.
- `user/attestations` : whitelist explicite ; quand `isLocked`, ne renvoyer **aucun** champ probant (`certificationScore`, `certificationMention`, `certificationObservations`, `stageScore`, `sealHash`, `pdfKey`, `pdfHash`, `pdfVersion`) ; conserver `id`, `code` masqué, `status`, `type`, `formation`, dates, `isLocked`.
- `user-exam-results.tsx` : supprimer les `?? 0` qui transforment une note absente en zéro ; propager `null` pour respecter la sentinelle.
- `app/admin/submissions/[id]/page.tsx` : s'assurer que le composant de correction n'envoie que les notes réellement saisies (pas de `0` implicite) ; garder l'UI et les libellés.

---

## 5. Vérification attendue

- `tsc --noEmit`, `eslint` sur les fichiers modifiés, `vitest run` complet → 0 échec. Les tests codant l'ancien comportement (notes partielles en `PENDING_REVIEW`, `ARCHIVED` reprenable, e-mail promettant l'attestation, `sendExamResults` sans nouveau paramètre, rattrapage 20) seront mis à jour par le flux tests — ne pas les contourner ni modifier soi-même.
- Aucune migration, aucun changement de schéma, aucun déploiement, aucun commit sur `main`.

## 6. Critères d'acceptation

- [ ] Une session `ARCHIVED`/`EXPIRED` ne peut plus être démarrée ni avoir de brouillon écrit.
- [ ] Une session `PENDING_REVIEW` avec `showResults=true` n'expose aucun score sur aucune route candidat.
- [ ] Une attestation verrouillée n'expose aucun champ probant dans les listes candidat.
- [ ] Modifier les parties d'un examen déjà soumis est refusé (409) sans écriture.
- [ ] Une écheance modifiée en cours de session ne change pas la date limite de soumission.
- [ ] Le candidat est notifié quand l'attestation est réellement émise ; l'e-mail de résultat ne promet pas un document inexistant.
- [ ] Le rattrapage d'identité traite au-delà de 20 sessions, sans réactiver une attestation récupérée/révoquée.
