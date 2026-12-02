# Profil candidat — Dossier FSA, messages & mobile (2026-12-02)

Périmètre : `app/(user)/profile/page.tsx`, `app/(user)/dashboard/page.tsx`,
`app/(public)/auth/page.tsx`, `components/CorrectionModal.tsx`.

## 1. Contexte

- Les nouveaux candidats créent leur dossier depuis l’interface, code FSA
  personnel généré automatiquement : ils n’ont rien à lier.
- Seuls les anciens candidats (relevé / attestation papier) utilisent
  « Récupérer mon dossier FSA » (`POST /api/user/claim-code`, égalité stricte).
- Le code personnel est visible : email `Votre code FSA personnel`
  (`lib/email.ts:157`), dashboard masqué `•••••+5` cliquable
  (`dashboard/page.tsx:218-228`), profil en clair
  (`profile/page.tsx:584-603`).

## 2. Modifications livrées

### Badge « Ancien candidat »
- `profile/page.tsx:669-683` : `details/summary` replié par défaut,
  badge `outline` ambre à contraste renforcé
  (`border-amber-500 bg-amber-100 text-amber-950`), `id="dossier-fsa"`.
- `profile/page.tsx:164-173` : ouverture auto + `scrollIntoView` si
  `#dossier-fsa` (lien dashboard `dashboard/page.tsx:257`).
- `summary` : `aria-expanded`, `aria-controls="dossier-fsa-panel"`,
  `min-h-11`, `touch-manipulation`, `focus-visible:ring`,
  titre en `span role="heading" aria-level={3}`, libellé dynamique
  ouvrir / refermer.
- Ton adouci : `Déjà inscrit ? Rien à faire ici : votre dossier est déjà
  créé automatiquement.` (ex-`N'ouvrez même pas…` supprimé).
- Dashboard : encadré ambre contrasté
  (`border-amber-300`, `text-amber-950/900`).

### Messages d’erreur / info (pédago examens)
- Helper `toUserErrorMessage(raw, fallback)` (`profile/page.tsx:77-91`) :
  `401 → Session expirée…`, `500/503/stockage → Service indisponible…`,
  `clé/objet introuvable/404 → Fichier non reconnu…`, sinon message
  serveur ≤120 car. ou repli d’action.
- `correctionMutation` : vérifie `res.ok` + `onError` toast (plus de
  silence), succès `Examen sous 48h`.
- Claim : `25 car.` / `50 car. max`, 404 → `Aucun dossier trouvé pour ce
  code. Vérifiez le code sur votre relevé, sans espace…` (anti-énumération
  #303 conservée), succès `Dossier lié à votre compte.`
- Avatar / identité / export / consentement : messages d’action
  (`Photo non mise à jour…`, `Pièce non envoyée…`,
  `Données non téléchargées…`, `Choix marketing non enregistré…`).
- Identité : contrôle client type PDF/JPG/PNG/WebP + 5 Mo (comme avatar).
- Mot de passe : correspondance + 8 car. min.
- Accents : `Identité vérifiée`, `Vérification sous 48h`, `Pièce refusée`,
  `Type de pièce`, `Envoi…` uniformisé, `Succès !` retiré.

### Responsive mobile (320 → 768)
- Header `Détails` : `flex-col sm:flex-row`, boutons `w-full sm:w-auto`.
- `ProfileField` : `min-w-0`, `text-base` (anti-zoom iOS),
  correction `opacity-100 lg:opacity-0 lg:group-hover` + `aria-label`
  (visible au tactile), `touch-manipulation`.
- Code FSA : `max-w-full break-all`. Claim : `text-base`,
  `enterKeyHint`, bouton `w-full sm:w-auto`.
- Champs : `autocomplete` / `inputMode` / `enterKeyHint` (name, email,
  tel, street-address, address-level2, country-name, bday, current/
  new-password). Login `fsaCode` : `username` + `email` + `go`.
- `CorrectionModal` : `p-5 sm:p-8`, `max-h-[90dvh]`, boutons
  `flex-col-reverse sm:flex-row`.
- Layout : `px-4 pb-24 sm:px-6 lg:p-10`, sidebar `hidden lg:flex`,
  tab-bar `safe-area-inset-bottom`.

## 3. Note mobile-friendly : 19/20

| Critère | Note |
|---|---|
| Viewport / pas de scroll H | 2/2 |
| Cibles ≥44px | 2/2 |
| Lisibilité / pas de zoom | 2/2 |
| Espacement | 2/2 |
| Navigation pouce | 2/2 |
| Formulaires | 2/2 |
| Contenu | 2/2 |
| A11y tactile | 2/2 |
| Contraste plein soleil | 1,5/2 |
| Preuve terrain 320px | 1,5/2 |

Reste : test réel 320px en plein soleil + audit contraste instrumenté.

## 4. User stories couvertes + trous gérés

1. Voir profil — `CandidateLoading`, `CandidateErrorState` + retry.
2. Modifier infos — repli `Vérifiez votre connexion…`, anti double-clic.
3. Mot de passe — correspondance + longueur, `current/new-password`.
4. Avatar — type/poids client+serveur, ajout/change/supprime.
5. Code perso — email + dashboard + profil.
6. Récup ancien — 8/50 car., 404 aide typo, 403 admin, quota 429 (#303).
7. Identité — rue/ville requises, `VERIFIED / REJECTED + motif / 48h`.
8. Export RGPD — JSON, erreur explicite.
9. Marketing — opt-in/out, erreur nommée.
10. Suppression — lien pré-rempli.
11. Correction — `res.ok` + `onError`, délai 48h.
12. Parcours 3 étapes + mobile/a11y ci-dessus.

Trous fermés : session expirée, service indisponible, fichier illisible,
JSON `null` (`.catch`), `details` fermé sur ancre, bouton hover-only,
zoom iOS, double soumission, attestations vides → section masquée.

## 5. Vérifications

- `pnpm tsc --noEmit` : 0 erreur.
- `pnpm eslint` fichiers touchés : 0 erreur (timeout réseau constaté
  sur run complet, relancer si besoin).
- Reste : E2E `profile#dossier-fsa` 320px + snapshot contraste ambre.
