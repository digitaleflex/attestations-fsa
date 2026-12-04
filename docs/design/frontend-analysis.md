# Analyse frontend — refonte Minimal Academic Design (phase 1)

État examiné le 2026-12-04 sur la branche `design/minimal-academic` (commit
`1046f9a`), avant toute modification complémentaire.

## Stack et styles

- Next.js 16 (App Router, React 19), TypeScript strict, Tailwind CSS v4 avec
  `@theme` dans `app/globals.css`, PostCSS `@tailwindcss/postcss`.
- Composants UI partagés Radix/shadcn dans `components/ui/` (button, card,
  badge, dialog, select, table, tabs, skeleton…).
- Données serveur via `@tanstack/react-query` (`useQuery`, `useQueryClient`) et
  `apiFetch` (`lib/api-client.ts`) ; l'origine est vérifiée côté client comme
  indication, jamais comme contrôle de sécurité.
- Animations : `framer-motion/client` pour les primitives DOM,
  `lib/framer-motion-client.ts` pour `AnimatePresence` / `useReducedMotion`.
- Icônes : `lucide-react` (trait 2, une seule bibliothèque).
- Police actuelle : `Plus_Jakarta_Sans` via `next/font/google` ; la direction
  demande Inter/Geist, adoptée pour l'instant comme pile CSS avec repli.

## Pages de l'espace candidat

`app/(user)/` : `dashboard`, `exams`, `exams/[id]`, `results`,
`results/[id]`, `attestations`, `internships`, `notifications`, `profile`,
plus `layout.tsx` (navigation basse `CandidateTabBar`, bandeau de consentement).

## Composants spécifiques aux examens

- `app/(user)/exams/page.tsx` : liste, onglets officiels/blancs, filtre,
  statistiques, sessions annoncées, actions et prefetch au survol.
- `app/(user)/exams/[id]/_components/` : instructions, trois parties, types.
- Partagés : `components/CountdownTimer.tsx` (carte d'annonce, contrôles
  d'origine et d'a11y), `components/SecondCountdown.tsx`,
  `components/CandidateStates.tsx` (chargement/erreur),
  `components/CandidateTabBar.tsx`, `components/candidate/exams/ExamParts.tsx`
  (nouveaux primitives de la refonte), `components/exams/user-exam-results.tsx`.

## Responsive existant

Mobile First : `grid-cols-1` puis `sm:`/`md:`/`lg:`. La barre d'onglets basse
est présente sur mobile. Les points de rupture réellement utilisés dans
l'espace candidat : 360, 640 (`sm`), 768 (`md`), 1024 (`lg`), 1280 (`xl`).
Aucun scroll horizontal intentionnel dans la page `/exams` après refonte.

## Contrats à préserver (non négociable)

- `/api/user/exams?type=OFFICIAL|MOCK` renvoie `exams` + `stats`.
- `/api/exams/scheduled?type=OFFICIAL` renvoie les sessions annoncées ; le
  contenu d'une épreuve est filtré côté serveur avant ouverture.
- `getScheduleView()` et `lib/exams/eligibility.ts` décident de l'accès ; le
  frontend ne fait que refléter `canStart` / `isAvailable`.
- Le score masqué (`score === null`) ne doit jamais devenir 0 %.
- Les actions dépendent du statut réel : `AVAILABLE` → Commencer,
  `IN_PROGRESS` → Reprendre, `SUBMITTED`/`COMPLETED` → résultats.
- Rôle admin, horaires, soumission, réponses, correction, publication et
  attestation restent intégralement côté serveur.

## Risques de régression identifiés

1. **Double compte à rebours** : la carte d'annonce (`CountdownTimer`) et la
   ligne verrouillée affichaient deux fois l'ouverture. Corrigé dans la
   refonte : un seul `aria-describedby` porte l'explication.
2. **Doublon annoncé/liste** : une épreuve `SCHEDULED` apparaît dans les deux
   sources ; la déduplication par `scheduledIds` doit rester.
3. **Fuite avant ouverture** : durée, description, nombre de questions et lien
   d'accès ne doivent pas être rendus avant `canStart`.
4. **Compteur « 0 candidats »** : il compte les sessions démarrées, pas les
   inscriptions (`ExamEnrollment`) ; ce n'est pas un bug d'affichage.
5. **Tests existants** : `tests/exams-ui-a11y.test.tsx` vérifie le HTML produit
   par `CountdownTimer` (role=timer, aria-livepolite, pas d'animation en
   boucle, pas de lien avant ouverture). Ne pas modifier ce composant sans
   refaire ces tests.
6. **E2E** : `e2e/candidate-mobile.e2e.ts` et `e2e/verification-publique.e2e.ts`
   exigent le titre « Épreuves programmées » ; conservé dans la refonte.
7. **Charge de la machine** : plusieurs processus TypeScript/Next concurrents
   rendent le `tsc` complet lent ; un contrôle ciblé (`tsc -p` sur les fichiers
   modifiés) est utilisé en attendant.

## Décision de portée

Première tranche livrée : tokens `app-*`, page `/exams`, composants
`components/candidate/exams/ExamParts.tsx`. Le rouge institutionnel reste
`#D2100F` (teinte du logo), le reste de la palette demandée est adopté. Les
autres pages et primitives (`Card`, `Button`, `Badge`, tables, dialogues)
seront alignées progressivement sans changer leurs contrats d'API.
