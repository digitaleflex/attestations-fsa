# Refonte de `/attestations` — diagnostic et plan

**Date :** 3 décembre 2026 · **Base :** `main` `c59582f` (le travail concurrent sur `app/globals.css`, `lib/candidate/dashboard.ts`, `JourneyStepper.tsx` et la publication de notes n'est pas intégré ni touché).

---

## 1. Diagnostic

### Ce qui est bon et doit rester
- États distincts chargement / erreur / vide (filtres vs aucun document), `role=status/alert`, retry avec `refetch`.
- `isLocked` et `attestationStatusLabel()` : code masqué, champs probants retirés, libellé « Délibération en cours ».
- `REVOKED` compté dans « Rejetées », `CLAIMED` distinct de `VALIDATED`.
- Container queries de `OfficialDocument` (`@container`, `@lg:`, `@3xl:`) protégées par tests — ne pas convertir en `md:`.
- `h1` « Mes attestations » et `aria-label` des boutons QR/téléchargement : contrats E2E.

### Ce qui donne un rendu « générique / IA »
- 4 cartes de statistiques identiques, chiffres `text-3xl`, bordures gauche vert/ambre/rose : template SaaS, pas la charte FSA.
- 14 icônes lucide, icône `Award` identique pour Formation/Stage/Certification.
- `group` inutile, `shadow-none` sur les cartes mais `shadow-sm` sur les boutons, `rounded-xl` sur les cartes et `rounded-2xl` sur les champs (charte : l'inverse).
- Dégradés et ornements dans `OfficialDocument` et le filigrane, capitales espacées, `text-[9px]`.
- Textes marketing non cadrés (« vérifié en temps réel », « protégé contre les falsifications », « sous 48h »).
- Résidus de génération dans la fiche : commentaire placeholder, `v-model` Vue sur un `<Input>` React, double `<span>` « Signaler ».

### Mobile
- `pb-20` (page) + `pb-24` (layout) = vide mort sous la liste.
- `text-xs` (12 px) sur 10+ éléments ; champs à 12 px au lieu de 16 px.
- Placeholder de recherche tronqué dès 390 px.
- Cibles < 44 px : « Réinitialiser », « J'ai perdu mon attestation… », « Signaler », « Copier ».
- `truncate` sur le nom du titulaire, `overflow-hidden` rognant les focus.
- Code FSA `text-2xl` non cassable dans le dialogue QR (débordement à 320 px).
- Aucun test de non-débordement sur `/attestations`.

---

## 2. Direction visuelle retenue

**Registre institutionnel FSA, pas tableau de bord** : aplats blanc/gris neutres, noir graphite, rouge FSA réservé à l'action principale et à la marque ; pas de dégradé, pas d'emoji, pas de capitales forcées, pas d'ombre colorée, aucune statistique décorative en gros chiffres.

Structure mobile-first :
1. **En-tête** : `h1` « Mes attestations » conservé ; sous-titre factuel calculé depuis les stats (« 2 attestations prêtes · 1 en validation ») ; lien « Voir mes résultats » 44 px.
2. **Résumé** : une seule bande `rounded-2xl border border-brand-line bg-white p-4`, chiffres en `text-base font-semibold` (pas de `text-3xl`, pas de bordures colorées).
3. **Filtres repliables** : bouton « Filtrer mes documents » `min-h-11` + `aria-expanded` ; panneau dessous ; recherche `text-base` avec placeholder court « Nom, code FSA ou formation », selects `aria-label="Filtrer par statut"` / `"Filtrer par type"`.
4. **Documents** : une colonne (`space-y-3`) ; carte `rounded-2xl border border-brand-line bg-white p-4` ; nom en `break-words` (plus de `truncate`), badge de statut en texte ; type distinguished par `Award`/`FileText`/`Briefcase` dans un carré `bg-brand/10` ; code FSA `font-mono text-sm` avec bouton « Copier le code » 44×44 ; **action principale pleine largeur en premier** (« Ouvrir l'attestation »), puis QR et PDF en 44×44 ; verrouillage expliqué en texte.
5. **États vides** : titres et descriptions testés conservés ; CTA « Voir mes épreuves » sur l'état sans document.
6. **Fiche** : wrapper simplifié (`border border-brand-line rounded-2xl bg-white`, plus de `shadow-2xl` ni ornements), suppression des résidus Vue/commentaire/duplication, bouton « Télécharger (PDF) » pleine largeur sur mobile, cartes d'info en une colonne, libellés en casse normale ; **OfficialDocument non modifié**.

---

## 3. Contrats à ne pas casser

- `h1` « Mes attestations » (`e2e/candidate-mobile.e2e.ts`).
- `aria-label` exacts QR / téléchargement / retour / signaler / copier (tests source + E2E).
- Chaînes exactes : « Impossible de charger vos attestations », « Nouvelle tentative… », « Vous n'avez pas encore d'attestation », « ne correspond à vos filtres », « Réinitialiser les filtres », « Document introuvable », « Impossible d'ouvrir ce document ».
- Présence de `refetch`, `CandidateErrorState`, `CandidateEmptyState`, `AttestationNotFoundError`, `hasActiveFilters`, `rejectedCount`.
- `attestationStatusLabel` utilisé pour tous les badges ; API `/api/attestations/[id]` 403 = erreur générique avec retry (pas « introuvable »).
- `OfficialDocument` : classes `@container/@lg/@3xl`, `w-[1120px] min-w-[1120px]`, `text-[10px] @3xl:text-[9px]`, `break-words`, `CODE: {data.code}`, `data-fp`, `data-code`, 2 `aria-hidden` dans le filigrane.
- Aucun `text-slate-300/400`, pas de `text-white/40…80` dans `app/(user)/**`.
- Cibles ≥ 44 px, texte ≥ 14 px, champs `text-base` sur mobile, pas de débordement à 320/360/390/768/1024/1440.

---

## 4. Propriété des fichiers

| Worktree | Fichiers exclusifs |
|---|---|
| `attestations-list` / `feat/attestations-list` | `app/(user)/attestations/page.tsx` |
| `attestations-detail` / `feat/attestations-detail` | `app/(user)/attestations/[id]/page.tsx` |
| `attestations-tests` / `feat/attestations-tests` (après intégration) | `e2e/attestations-mobile.e2e.ts` (nouveau), `tests/**` si nécessaire, `docs/attestations-refonte/02-rapport-tests.md` |

Interdit : `git` par les agents, worktree principal, `.env*`, `prisma/**`, `app/api/**`, `lib/**`, `components/documents/OfficialDocument.tsx`, `components/AttestationWatermark.tsx`, `components/CandidateTabBar.tsx`, `app/(user)/layout.tsx`, `app/globals.css`, `lib/candidate/dashboard.ts`, `components/candidate/JourneyStepper.tsx` (travail concurrent).

## 5. Vérification attendue

`tsc --noEmit`, `eslint`, `vitest run` → 0 échec ; captures Playwright 320×568, 390×844, 768×1024, 1440×900 après `loginAsCandidate` ; `scrollWidth <= innerWidth`, cibles ≥ 44 px, dialogues ouvrables, code non débordant. Aucune migration, aucun déploiement automatique sans validation.
