# Liste des composants à modifier ou créer

Légende : **Créer** / **Modifier** / **Réutiliser tel quel** / **Ne pas toucher**.
« Flux » = worktree propriétaire (voir `02-architecture.md` §6).

## 1. Composants créés

| Fichier | Flux | Rôle | Contrat |
|---|---|---|---|
| `lib/home/home-data.ts` | data | Accès aux données réelles pour la home | `getHomeFormations()`, `getHomeSessions(limit = 3)` ; types dans `components/home/types.ts` |
| `components/home/types.ts` | data | Types partagés `HomeFormation`, `HomeSession` | Voir `02-architecture.md` §3 |
| `components/home/FormationsShowcase.tsx` | data | Catalogue réel (9 formations max, sans image inventée) | `({ formations }: { formations: HomeFormation[] })` |
| `components/home/SessionsList.tsx` | data | Prochaines sessions avec statut/type/durée réels | `({ sessions }: { sessions: HomeSession[] })` |
| `components/home/Hero.tsx` | sections | Hero retravaillé (image unique, aplat sombre, hiérarchie, CTA) | `()` |
| `components/home/FarmPresentation.tsx` | sections | Présentation de l'établissement et de ses domaines réels | `({ domains }: { domains: string[] })` |
| `components/home/Journey.tsx` | sections | Parcours 3 étapes / 6 jalons alignés backend | `()` |
| `components/home/TrustFaq.tsx` | sections | FAQ véridique, infos pratiques, attestations, CTA final | `()` |
| `e2e/homepage-responsive.e2e.ts` | tests | Tests 10 viewports, menu, cibles tactiles, débordement, captures | — |

## 2. Composants / fichiers modifiés

| Fichier | Flux | Modification |
|---|---|---|
| `app/(public)/page.tsx` | page | Remplacement des 3 sections existantes par la composition des 6 sections ; metadata sans doublon `FSA` |
| `components/PublicHeader.tsx` | shell | Nav desktop cibles 44 px ; libellé visible « Vérifier » sur mobile ; bouton de fermeture du sheet **dans** le panneau ; CTA « Préinscription » explicite ; conservation `aria-*`, fermeture après navigation/Échap |
| `components/Footer.tsx` | shell | Ajout du lien « Préinscription » ; cohérence des libellés ; cibles 44 px conservées |
| `app/(public)/layout.tsx` | shell | Suppression double import CSS, classe morte `bg-grid-slate-100`, dégradé radial ; `min-h-dvh` ; description factuelle ; `alternates.canonical` |
| `app/layout.tsx` | shell | Métadonnées racine sans doublon ; `force-dynamic` conservé |
| `app/sitemap.ts` | shell | Ajout `/inscription`, `/formations/inscription`, `/signalement` |
| `app/manifest.ts` | shell | `start_url: "/"` ; nom/description institutionnels |
| `app/robots.ts` | shell | Alignement `BASE_URL` avec `NEXT_PUBLIC_APP_URL?.trim()` (si absent, inchangé) |

## 3. Composants réutilisés sans modification

| Composant | Chemin | Emploi |
|---|---|---|
| `Button` (variantes `default`/`outline`) | `components/ui/button.tsx` | CTA (ou classes équivalentes si `asChild` avec `Link`) |
| `Badge` | `components/ui/badge.tsx` | Catégories, statuts, types |
| `Card`, `CardHeader`, `CardTitle`, `CardContent`, `CardFooter` | `components/ui/card.tsx` | Cartes formations/sessions (au choix selon densité) |
| `Sheet*` | `components/ui/sheet.tsx` | Menu mobile existant |
| `Separator` | `components/ui/separator.tsx` | Séparateurs du panneau mobile |
| `EmptyState`, `ErrorState`, `SkeletonLoader` | `components/{EmptyState,ErrorState,SkeletonLoader}.tsx` | États vides/erreur |
| `AccountMenu`, `AccountPanel` | `components/AccountMenu.tsx` | État du compte dans le header |
| `CandidateTabBar` | `components/CandidateTabBar.tsx` | Référence mobile (non modifié) |
| `cn` | `lib/utils.ts` | Classes conditionnelles |
| `Award`, `ArrowRight`, `CalendarDays`, `GraduationCap`, `ClipboardCheck`, `Lock`, `SearchCheck`, `ShieldCheck`, `MapPin`, `Phone`, `Mail` | `lucide-react` | Icônes décoratives (`aria-hidden`) |
| `Image` | `next/image` | Unique image du hero |
| `Link` | `next/link` | Tous les liens internes |

## 4. Modules backend réutilisés en lecture seule

| Module | Chemin | Usage |
|---|---|---|
| `getPublicFormations` | `lib/data-public.ts` | Source des formations (déjà cachée 1 h) |
| `VISIBLE_EXAM_STATUSES`, `isExamVisible` | `lib/exams/availability.ts` | Filtre et visibilité « jour J » |
| `getScheduleView`, `formatAppDate`, `formatInAppTimezone`, `formatDurationMinutes`, `APP_TIMEZONE_LABEL` | `lib/exams/schedule-ui.ts` | Phase, date, heure, durée, fuseau |
| `hasOpened`, `opensOn` | `lib/exams/time.ts` | Ouverture effective |
| `prisma` | `lib/prisma.ts` | Lecture directe des sessions (champs `formation`, `type`, `status`) |
| `getFormationBySlug`, `slugify` | `app/(public)/formations/[slug]/page.tsx` | Référence de résolution de la fiche (non exportés → lien par `id`) |

## 5. Fichiers explicitement non modifiés

- `prisma/schema.prisma`, `prisma/migrations/**` — aucun changement de modèle (pas d'image/durée sur `Formation`).
- `lib/exams/**`, `lib/attestations/**`, `app/api/**` — règles métier inchangées.
- `app/(user)/**`, `app/admin/**`, `components/candidate/JourneyStepper.tsx` — work concurrent en cours sur `main`.
- `app/(public)/formations/**`, `app/(public)/examens/**`, `app/(public)/faq/**`, `app/(public)/legal/**` — pages dédiées conservées ; seulement leurs liens depuis la home.
- `public/images/**` — aucune nouvelle image, aucune image supprimée (décision de provenance à prendre par l'établissement).
- `.env*`, `.github/workflows/**`, `package.json`, `pnpm-lock.yaml`, `tsconfig.json`, `next.config.mjs`, `playwright.config.ts`, `vitest.config.ts`.
- Worktree principal `/home/audest/attestations-fsa` (hors `.worktrees/`) — laissé intact.

## 6. Dépendances inter-flux

```
home-data (types + données + cartes formations/sessions)
        ├──► home-page (importe getHomeFormations/getHomeSessions + les 2 cartes)
        └──► home-sections (importe les types pour d'éventuelles props ; ici aucun import requis)

home-shell (header/footer/layout/SEO) ──► autonome, aucun import croisé
home-tests ──► après intégration des 4 flux
```

Les quatre flux n'ont **aucun fichier en commun** : l'intégration se fait par `git merge` sans conflit attendu. Les imports sont validés par `tsc --noEmit` dans le worktree d'intégration.
