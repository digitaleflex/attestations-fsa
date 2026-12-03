# Vague 3 — contrat d'implémentation (cohérence candidat, UI, E2E, docs)

**Base :** `feat/wave3-integration` = Vague 2 intégrée (`2983d5c`). Le travail concurrent sur `main` porte uniquement sur `lib/attestations/proof.ts` et trois scripts de backfill : **ces fichiers ne sont pas touchés ici**.

---

## 1. Périmètre et décisions

### Inclus
- **3.1** table de statuts unique (libellé + ton + lien) consommée par dashboard, résultats, attestations, document officiel et stepper ;
- **3.2** texte d'identité aligné sur `lib/exams/eligibility.ts` : vérifiée **pour recevoir l'attestation**, pas pour passer ;
- **3.3** `attestationState` dépend de `isLocked` ; bandeau d'identité étendu à tout échec d'émission ;
- **3.4** **arbitrage D5 retenu : retirer les onglets « relevé de notes » placeholders, les mentions « relevé » des écrans et corriger la documentation.** Aucun PDF de relevé n'est créé — il n'existe aucune voie d'émission conforme et la consigne interdit d'inventer un document. Décision réversible si la FSA décide ensuite de livrer un vrai relevé scellé ;
- **3.5** déjà livré en Vague 2 (notification à l'émission) : rien à refaire, seulement le vérifier ;
- **3.6** notifier les administrateurs des demandes de correction ;
- **3.7** validation du code d'attestation alignée client/API, page `/verifier-qr` honnête, statut `REVOKED` dans `OfficialDocument`, suppression du libellé trompeur « ANTI-FORGERY » ;
- **4** E2E UI réparé, scénario « identité non vérifiée → rattrapage », documentation mise à jour.

### Exclus (restent ouverts)
- **D3/D4** — `showResults` et vérification publique : un tiers peut vérifier un document verrouillé pour son titulaire. Décision métier non arbitrée.
- **F17** — `User.examId` vérifié seulement à `/start`.
- **F15** — verrou conservateur des parties d'examen soumis.
- **`app/(public)/page.tsx`** — la refonte de la home vit sur `feat/homepage-integration`, branche séparée : ne pas toucher ici.

---

## 2. Contrat partagé — `lib/candidate/status-labels.ts` (flux status)

```ts
export type StatusTone = "positive" | "neutral" | "info" | "warning" | "negative";
export type StatusLabel = { label: string; tone: StatusTone; link?: string };

export function attestationStatusLabel(
  status: string | null | undefined,
  options?: { locked?: boolean },
): StatusLabel;
export function examSessionStatusLabel(status: string | null | undefined): StatusLabel;
export function identityStatusLabel(status: string | null | undefined): StatusLabel;
```

Mappage exact :
- Attestation : `VALIDATED` → « Validée »/positive ; `CLAIMED` → « Récupérée »/positive ; `PENDING` → « En validation »/warning ; `REJECTED` → « Refusée »/negative ; `REVOKED` → « Révoquée »/negative. Si `locked` est vrai, **« Délibération en cours »/warning** remplace le libellé et le lien. Inconnu → « Statut inconnu »/neutral.
- Session : `IN_PROGRESS`/`PENDING` → « En cours »/info ; `PENDING_REVIEW` → « En correction »/warning ; `GRADED`/`COMPLETED` → « Corrigée »/positive ; `EXPIRED` → « Expirée »/negative ; `ARCHIVED` → « Archivée »/neutral. Inconnu → « Statut inconnu »/neutral.
- Identité : `VERIFIED` → « Vérifiée »/positive ; `PENDING` → « En attente »/warning ; `REJECTED` → « Refusée »/negative.

Règle : le **texte porte toujours l'information**, la couleur/ton ne fait que l'accompagner. Pas d'emoji, pas de `font-black` (charte `Design.md`).

---

## 3. Propriété des fichiers

| Worktree | Fichiers exclusifs |
|---|---|
| `wave3-status` / `feat/wave3-status` | `lib/candidate/status-labels.ts` (créé), `app/(user)/dashboard/page.tsx`, `app/(user)/results/page.tsx`, `app/(user)/attestations/page.tsx`, `components/OfficialDocument.tsx`, `components/candidate/JourneyStepper.tsx` |
| `wave3-text` / `feat/wave3-text` | `components/profile/IdentityVerificationCard.tsx`, `app/(user)/results/[id]/page.tsx`, `app/(public)/verifier/page.tsx`, `app/(public)/verifier-qr/page.tsx`, `app/api/user/profile/route.ts` |
| `wave3-cleanup` / `feat/wave3-cleanup` | `app/api/user/attestations/[id]/correction/route.ts`, `app/api/user/profile/correction/route.ts`, `app/(public)/faq/page.tsx`, `app/(public)/legal/cgu/page.tsx`, `app/(public)/legal/attestations/page.tsx`, `app/(public)/legal/confidentialite/page.tsx`, `docs/**` (hors `docs/flux-correction-attestation/**`) |
| `wave3-tests` / `feat/wave3-tests` (après intégration) | `e2e/ui-examen.e2e.ts`, `e2e/identity-rattrapage.e2e.ts` (nouveau), `tests/**`, `docs/flux-correction-attestation/08-rapport-vague3.md` |

Interdit : git (add/commit/push), worktree principal, `.env*`, `prisma/**`, `lib/attestations/proof.ts`, scripts de backfill concurrents, `app/(public)/page.tsx`, `components/home/**`, `app/api/exams/**`, `lib/exams/**`, `app/api/user/dashboard-data/route.ts`, `lib/candidate/dashboard.ts`, `playwright.config.ts`.

---

## 4. Détails par flux

### Flux status
- Créer la table §2 et l'utiliser pour **tous** les badges de statut dans les 5 fichiers possédés : plus de « Disponible » pour une attestation verrouillée, plus de « Validée » alors que le document est `CLAIMED`, plus de libellé divergent entre dashboard et liste.
- `dashboard/page.tsx` : `attestationState` dépend de `isLocked` — pas de « Disponible » + lien qui répond 403 ; lien remplacé par un état « Délibération en cours » sans lien dangereux.
- `attestations/page.tsx` : **retirer les onglets placeholders** « Mes Relevés de Notes » et « Détail de mes Résultats » (ce dernier renvoyait vers `/exams` alors que `/results` existe). Ajouter un lien « Voir mes résultats » → `/results`. Compteur « Rejetées » inclut `REVOKED`. Les mentions « relevé » restantes sont supprimées.
- `JourneyStepper.tsx` : conserver 5 étapes, harmoniser les libellés avec le glossaire (`Examen`, `Résultat`, `Attestation`) et utiliser la table pour les états. Ne pas changer le nombre d'étapes.
- `OfficialDocument.tsx` : ajouter `REVOKED` à `statusConfig` ; l'étape « Examen » ne doit pas être verte/cochée pour `REJECTED` ; corriger le commentaire `✅ ANTI-FORGERY` en « identifiant visuel, vérification en ligne » ; aucun emoji ajouté.

### Flux text
- `IdentityVerificationCard.tsx` : remplacer les textes auto-contradictoires par une formulation unique — « La vérification d'identité est requise pour recevoir vos attestations. Vous pouvez passer vos épreuves sans attendre. » ; retirer « Obligatoire pour passer une épreuve officielle ». Conserver les actions et le parcours de dépôt.
- `results/[id]/page.tsx` : étendre le bandeau actuel (`passed && !attestation && identityStatus !== VERIFIED`) à **tout cas où une attestation est attendue mais absente**, avec un message adapté : identité non vérifiée → « faites vérifier votre identité » ; sinon → « l'attestation n'est pas encore disponible, contactez l'équipe FSA si le problème persiste ». Ne jamais promettre de délai. Utiliser `identityStatusLabel` pour le badge.
- `verifier/page.tsx` : validation client alignée sur l'API (`min(5)/max(50)`), y compris le `?code=` de l'URL validé avant auto-soumission. Partager le schéma si simple, sans nouvelle dépendance.
- `verifier-qr/page.tsx` : remplacer « scan désactivé » par une information exacte : « Le QR code imprimé sur votre attestation ouvre directement la page de vérification avec le code pré-rempli. » + lien `/verifier`. Conserver la route.
- `app/api/user/profile/route.ts` : corriger le message/e-mail qui parle de « retrouver l'accès aux épreuves officielles » en « recevoir vos attestations » (lignes ~314). Ne pas changer la logique de profil.

### Flux cleanup
- `attestations/[id]/correction/route.ts` et `profile/correction/route.ts` : appeler `notifyAllAdmins` lors d'une nouvelle demande, avec titre/message factuels et lien vers `/admin/corrections` ou `/admin/attestations` selon le cas ; conserver la réponse au candidat et ne pas exposer d'identifiant interne.
- Corriger uniquement les affirmations fausses des pages publiques : FAQ « résultats immédiats », « partage LinkedIn en un clic », limites de tentatives dans les CGU, attestation « générée après validation de votre dossier », confidentialité divergeant de la whitelist réelle. Remplacer par des énoncés conformes au code (correction selon les règles de l'établissement ; vérification publique par code ; une session par épreuve ; identité requise pour recevoir). Ne pas supprimer de page ni de section.
- Documentation : `docs/results-transcripts/01-consultation-resultats.md` (aligner sur le retrait du relevé), `docs/README.md`, `docs/functionalities-inventory.md`, `docs/exam-management/01-creation-examens.md` et `03-corriges-types-blancs.md`, `docs/attestation-management/01-creation-attestations.md`, `docs/ops/runbook-incident.md`, `docs/notifications/01-notifications.md`. Remplacer les affirmations obsolètes par l'état réel ; ne pas annoncer de fonctionnalité absente.

### Flux tests (après intégration)
- Réparer `e2e/ui-examen.e2e.ts:41-46` : `/DÉMARRER MON EXAMEN/i` → recherche du libellé réel « Démarrer l'épreuve ». Ne pas modifier `playwright.config.ts` : documenter que le projet `chromium-ui-examen` doit être exécuté explicitement en CI.
- Ajouter `e2e/identity-rattrapage.e2e.ts` : candidat seedé **sans** identité vérifiée → réussite → pas d'attestation → vérification admin → rattrapage → notification → PDF → vérification publique. Utiliser le port/base E2E standard ; ne pas créer de données fictives en production.
- Mettre à jour les tests de UI/statuts qui encodent les anciens libellés ; corriger `tests/api/verifier.test.ts:8-42` (sceaux v1 → v2) ; supprimer les mocks morts `@/lib/anti-cheat`/`@/lib/pusher` de `tests/api/exams-submit.test.ts`.
- Rédiger `docs/flux-correction-attestation/08-rapport-vague3.md`.

---

## 5. Vérification attendue

`tsc --noEmit`, `eslint`, `vitest run` → 0 échec. Aucune migration, aucun changement de règle métier, aucun déploiement, aucun commit sur `main`.

## 6. Critères d'acceptation

- [ ] Un même statut porte le même libellé partout (dashboard, résultats, attestations, document).
- [ ] Aucune attestation verrouillée n'est affichée « Disponible » avec un lien 403.
- [ ] Les onglets placeholders du relevé de notes ont disparu ; la doc ne l'annonce plus comme livré.
- [ ] Le texte d'identité est cohérent sur toutes les surfaces concernées.
- [ ] `/verifier` accepte les mêmes longueurs de code que l'API ; `/verifier-qr` ne prétend plus que le scan est désactivé.
- [ ] Les demandes de correction notifient les administrateurs.
- [ ] `e2e/ui-examen.e2e.ts` utilise le bon libellé et un E2E couvre le chemin identité non vérifiée → rattrapage.
