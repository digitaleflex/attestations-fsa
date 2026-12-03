# Rapport d'audit — page d'accueil publique FSA

**Date :** 3 décembre 2026 · **Périmètre :** `app/(public)/`, shell public, catalogue formations, sessions d'examen, design system, mobile.
**Méthode :** exploration statique en lecture seule (4 agents en parallèle) + relecture directe des fichiers sources. Aucune base de données de production n'a été interrogée, aucun fichier du worktree principal n'a été modifié.

---

## 0. État Git et règle d'isolement

Au démarrage de l'audit, la branche `main` contenait **~40 fichiers modifiés** (examens, scoring, API candidat/admin). Pendant l'audit, un processus concurrent a commité `97485b3 feat(exams): correction par parties réelles et instructions revues` à 08:17 UTC. Il reste **10 fichiers modifiés/non suivis** dans le worktree principal (profil candidat : `app/(user)/dashboard/page.tsx`, `app/(user)/layout.tsx`, `app/(user)/profile/page.tsx`, `app/api/user/profile{,/correction}/route.ts`, `components/CorrectionModal.tsx`, `components/candidate/JourneyStepper.tsx`, `docs/ux/glossaire-candidat.md`, `tests/api/user-profile.test.ts`, `tests/api/user-profile-correction.test.ts`).

**Conséquence :** toute la refonte est réalisée dans des worktrees séparés, créés sur `97485b3`, avec une propriété exclusive des fichiers par flux. Le travail en cours sur `main` n'est ni lu comme source de vérité pour la home, ni touché, ni commité.

---

## 1. Ce qui existe aujourd'hui

### 1.1 Page d'accueil — `app/(public)/page.tsx` (264 lignes)

Trois sections seulement :

| # | Section | Contenu |
|---|---|---|
| 1 | Hero | Deux images WebP (`hero-aquaculture-mobile.webp`, `hero-aquaculture.webp`) toutes deux `priority`, voile en dégradé blanc, pastille « Ferme Agro-Piscicole Cité St André · Abomey-Calavi, Bénin », `h1` « Se former à la pisciculture, à l'élevage et à l'agriculture à Abomey-Calavi. », chapeau, 2 CTA (`/formations`, `/examens`), réserve juridique, 3 liens d'accès rapide (`/verifier`, `/demande-stage`, `/contact`), coordonnées. |
| 2 | « Un parcours en trois étapes » | 3 cartes : choisir un module → consulter la session → passer l'épreuve dans « mon espace ». Fond `bg-brand-line/30`. |
| 3 | « Avant la préinscription » | 3 cartes sombres : dates/durée/statut publics, compte nominatif, attestation vérifiable. |

**Absent :** catalogue de formations, sessions réelles, présentation de la ferme, FAQ, infos pratiques, CTA final, image de formation. Aucun formulaire.

### 1.2 Shell et navigation

- `app/layout.tsx` : `<html lang="fr">`, `force-dynamic`, skip link `Aller au contenu principal` → `#contenu-principal` (`tabIndex=-1`), police Plus Jakarta Sans, nonce CSP, service worker.
- `app/(public)/layout.tsx` : `PublicHeader`, `<main id="contenu-principal">`, `Footer`, métadonnées public (template `%s | FSA`), OG/Twitter sur `/logo-fsa.png`.
- `components/PublicHeader.tsx` : deux variantes (standard, `/inscription` allégé). Desktop nav `lg:flex` (4 liens, ~32 px de haut). Mobile : bouton d'icône seule `ShieldCheck` vers `/verifier`, `AccountMenu` ou `Connexion`/`Inscription`, `Sheet` `side=bottom` avec 4 liens + compte + bouton Vérifier. `aria-expanded`, `aria-controls`, `aria-label`, fermeture par `onClick`, voile et Échap (Radix).
- `components/Footer.tsx` : marque + 3 colonnes (Navigation, Ressources, Contact) + liens juridiques. Toutes les cibles autonomes sont déjà à `min-h-11` (44 px).
- `components/AccountMenu.tsx` + `lib/nav/account.ts` : état du compte, `accountLinks`, `AccountPanel`.
- `components/CandidateTabBar.tsx` : barre d'onglets candidat en bas, `grid-cols-5`, `min-h-14`, `safe-area-inset-bottom` — pattern de référence.

### 1.3 Formations — données réelles

`prisma/schema.prisma` : `Formation { id, name, category, description?, skills[], createdAt }`. **Aucun champ image, durée, disponibilité, slug.**

`prisma/seed.ts:178-233` définit 9 formations (noms exacts) : `Formation de base`, `Production d’alevins`, `Grossissement`, `Système d’élevage`, `Pisciculture intensive`, `Pisciculture associée`, `Gestion et entrepreneuriat aquacole`, `Pisciculture extensive`, `Polyculture`. Une 10e formation réelle, `Production d'aliment`, n'existe que dans les scripts d'examens de production (`scripts/create-exam-production-aliment.ts`, `create-exam-blanc-aliment.ts`) — absente du seed.

`lib/data-public.ts` : `getPublicFormations()` (`unstable_cache`, 1 h, tag `formations`) sélectionne `id/name/category/description/skills`. `app/(public)/formations/page.tsx` (server) → `FormationsClient.tsx` (client : recherche, filtre catégorie, grille 1/2/3, `line-clamp-3`, 3 compétences, CTA « Découvrir la formation »). Fiche `app/(public)/formations/[slug]/page.tsx` : essaie `id` puis `slugify(name)`, affiche catégorie, description, compétences et sessions liées, CTA `/formations/inscription?formationId=…`.

### 1.4 Sessions et examens — données et règles réelles

`Exam` : `status` (`DRAFT|PUBLISHED|SCHEDULED|ARCHIVED`), `type` (`OFFICIAL|MOCK`), `duration` **en secondes**, `scheduledAt`, `opensOn`, `session`, `formationId`, `name`, `title`, `description`. `ExamStatus` visibles publiquement : `SCHEDULED`, `PUBLISHED` (`lib/exams/availability.ts:8`). `opensOn` = minuit `Africa/Porto-Novo` ; `scheduledAt` = heure de démarrage effective.

Règles backend vérifiées :
- `isExamVisible()` (`lib/exams/availability.ts:50-59`) : **rien n'est exposé avant le jour J** (`opensOn`). `hasOpened()` (`lib/exams/time.ts`) commande le démarrage.
- `checkExamEligibility()` (`lib/exams/eligibility.ts:13-34`) : OFFICIAL exige `ExamEnrollment ACTIVE` (attribuée par l'admin) ; MOCK est ouvert à tout candidat connecté. Aucune vérification d'identité dans l'accès à l'épreuve.
- `lib/attestations/issue.ts:128-143` : `identityStatus === "VERIFIED"` est requis **pour émettre l'attestation**, pas pour passer. MOCK ne donne jamais d'attestation.
- `showResults` par défaut `false` ; notes et `passed` masqués dans les routes results. Une épreuve avec correction manuelle reste `PENDING_REVIEW`.
- Une seule `ExamSession` par `(userId, examId)` ; pas de compteur de tentatives.
- `/api/formations/inscription` crée un `Contact` (`FORMATION_INSCRIPTION`) + e-mail admin — **ni `User`, ni `ExamEnrollment`**. Rapprochement ultérieur dans `/api/user/after-signup`.

Source publique actuelle : `getPublicUpcomingExams()` (3 premières, forme réduite avant ouverture — conforme) et `getPublicAllExams()` (toutes, **sans filtre `opensOn`** — non conforme) consommées par `components/upcoming-exams-client.tsx` qui calcule l'ouverture côté navigateur avec `toLocaleDateString` sans `timeZone`. Résultat : durée/description parfois exposées avant l'ouverture, et heure affichée dans le fuseau du visiteur.

### 1.5 Design system

Tailwind v4 (`@import "tailwindcss"`), aucun `tailwind.config.*` (`components.json` pointe encore vers un fichier inexistant). Jetons (`app/globals.css:55-75`) : `brand #d2100f`, `brand-dark #ac0d0c`, `brand-light #f02b2a`, `brand-ink #1f2125`, `brand-muted #5f655b`, `brand-accent #72786e`, `brand-line #e6e7e4`. Charte `Design.md` : aplats, **pas de dégradé**, pas d'ombre colorée, cibles ≥ 44 px, texte ≥ 14 px, arrondis `rounded-xl`/`rounded-2xl`, mobile d'abord, `min-h-dvh`. `prefers-reduced-motion` respecté globalement. Focus global `:focus-visible` + test `tests/design-system-a11y.test.ts`.

Primitives réutilisables : `components/ui/{button,badge,card,input,textarea,select,sheet,dialog,alert,tabs,separator,progress,skeleton}.tsx`, `components/{EmptyState,ErrorState,SkeletonLoader,ConsentBanner,OfficialDocument}.tsx`, `lib/utils.ts::cn`.

### 1.6 Images disponibles

| Fichier | Usage | Statut |
|---|---|---|
| `public/images/hero-aquaculture.webp` | Hero desktop | Scène aquacole générique, **aucune preuve d'authenticité ni crédit/licence** dans le dépôt |
| `public/images/hero-aquaculture-mobile.webp` | Hero mobile | Simple recadrage portrait de la même scène |
| `public/images/hero-bg.png` | Inutilisé | Maquette d'un portail inexistant (interface anglaise) — à archiver |
| `public/logo-fsa.png` | Header, footer, OG, documents | Seul visuel officiel, source de la palette |
| `public/icon-192.png`, `icon-512.png`, `app/icon.png`, favicons | PWA | Présents |
| `public/signature-responsable.png`, `next.svg`, `globe.svg`, `file.svg` | Inutilisés | Vestiges |

**Aucune photo vérifiable de la ferme, aucune image par formation.** `Design.md:52` affirme à tort que la photo de l'accueil est « la seule photo du site ».

### 1.7 Routes et SEO

Publiques : `/`, `/formations`, `/formations/[slug]`, `/formations/inscription`, `/examens`, `/demande-stage`, `/contact`, `/signalement`, `/faq`, `/verifier`, `/verifier-qr`, `/auth`, `/inscription`, `/forgot-password`, `/reset-password`, `/verification-{success,error}`, `/unauthorized`, `/legal/*`. Candidat : `/dashboard`, `/exams`, `/exams/[id]`, `/results`, `/results/[id]`, `/attestations`, `/attestations/[id]`, `/internships`, `/profile`, `/notifications` (protégées par `proxy.ts`).

`app/sitemap.ts` : 12 routes, sans `/inscription`, `/formations/inscription`, `/signalement`, ni fiches formations. `app/manifest.ts` : `start_url: "/dashboard"` (privé) alors que le portail est public. `app/(public)/layout.tsx:22` : OG image 500×500 au lieu de 1200×630. Titre de la home `… — FSA` + template `| FSA` → doublon.

`e2e/` : 6 specs, aucun test de la page d'accueil. `test-results/.last-run.json` indique `failed` sur les parcours candidat (boucle de redirection `/auth`), indépendant de notre périmètre.

---

## 2. Problèmes identifiés (diagnostic)

### Bloquants / incorrects

| # | Problème | Preuve | Impact |
|---|---|---|---|
| P1 | **Discours public faux sur l'identité** : « Les examens officiels exigent une identité vérifiée » alors que `checkExamEligibility` ne la lit pas | `app/(public)/page.tsx:45,62` vs `lib/exams/eligibility.ts:17-19` | Induit le candidat en erreur |
| P2 | **Fuite du contenu avant ouverture** : `getPublicAllExams` renvoie `description`/`duration` pour toute session `SCHEDULED`/`PUBLISHED` ; le composant calcule l'ouverture côté navigateur sans `opensOn`/fuseau | `lib/data-public.ts:122-147`, `upcoming-exams-client.tsx:55-66` vs `lib/exams/availability.ts:50` | Contrevient à la règle « jour J » |
| P3 | **Double préchargement du hero** : les deux `<Image>` portent `priority` alors que l'une est masquée par `md:hidden`/`hidden md:block` | `page.tsx:80-95` | Deux téléchargements inutiles, LCP dégradé |
| P4 | **Copie de préinscription trompeuse** ailleurs dans le site : « Inscription envoyée avec succès ! », « Nous vous recontacterons très prochainement… » | `FormInscription.tsx:92,113-115` vs `docs/ux/glossaire.md:13,28` | Promesse non tenable |
| P5 | **Statistiques fictives** : `getPublicStats` ajoute `+540` et `+12` artefactuellement | `lib/data-public.ts:156-165` | Interdit par la consigne ; helper non branché aujourd'hui, à ne jamais utiliser |
| P6 | **`start_url` PWA privé** `/dashboard` | `app/manifest.ts:10` | Un visiteur non connecté atterrit sur une page protégée |

### Manques fonctionnels (objectif de la refonte)

| # | Problème |
|---|---|
| P7 | Aucun catalogue de formations sur la home : le visiteur ne voit pas les 9 formations réelles |
| P8 | Aucune session d'examen sur la home : date, heure, durée, statut et type (OFFICIAL/MOCK) sont invisibles |
| P9 | Aucune présentation de la ferme au-delà d'une phrase du hero ; aucun contenu sur les activités réelles |
| P10 | Parcours « 3 étapes » ambigu : la création de compte, la vérification d'identité et l'obtention de l'attestation ne sont pas clarifiées ; coexistence avec un stepper candidat en 5 étapes (`components/candidate/JourneyStepper.tsx`, fichier modifié par le travail concurrent — **non touché**) |
| P11 | FAQ et infos pratiques uniquement sur `/faq` et `/contact` ; FAQ actuelle contient des affirmations fausses (résultats immédiats, partage LinkedIn en un clic non implémenté) |
| P12 | CTA final de conversion absent ; home ne mène pas directement à `/formations/inscription` |

### Qualité / accessibilité / performance

| # | Problème | Preuve |
|---|---|---|
| P13 | Titre SEO dupliqué (`— FSA` + `| FSA`) et dénomination incohérente (`Cité St André` vs `Saint André`) | `page.tsx:16,18,103,112` |
| P14 | Dégradés contraires à `Design.md:30` (3 sur la home + 1 dans le layout) | `page.tsx:96,97,205`, `layout.tsx:45` |
| P15 | Classe utilitaire morte `bg-grid-slate-100` + double import de `globals.css` + `min-h-screen` au lieu de `min-h-dvh` | `app/(public)/layout.tsx:1,34,46` |
| P16 | Liens nav desktop ~32 px (< standard maison 44 px) ; `tel:`/`mailto:` du hero en 12 px sans cible tactile | `PublicHeader.tsx:102,117-121`, `page.tsx:165,169` |
| P17 | CTA mobile « Vérifier » en icône seule ; bouton d'ouverture du sheet hors piège de focus Radix (le libellé « Fermer le menu » n'est pas atteignable au Tab une fois le panneau ouvert) | `PublicHeader.tsx:125,129-141` |
| P18 | `overflow-hidden` sur la home et le `<main>` peut masquer un débordement ou couper un anneau de focus | `page.tsx:74`, `layout.tsx:45` |
| P19 | `force-dynamic` global empêche toute génération statique de la home (`BACKLOG.md` PER-01) — non modifié sans justification |
| P20 | Aucune image de formation n'existe ; `Formation` n'a pas de champ image/durée — impossible d'afficher « image » et « durée » sur une carte formation sans inventer |
| P21 | Aucune photo authentique de la ferme disponible ; les WebP du hero sont génériques et sans licence documentée |
| P22 | Aucun test E2E de la home, du menu public mobile, ni des métadonnées |

---

## 3. Composants réutilisables identifiés

| Composant / module | Chemin | Emploi prévu |
|---|---|---|
| `PublicHeader`, `AccountMenu`/`AccountPanel` | `components/PublicHeader.tsx`, `components/AccountMenu.tsx` | Shell (à améliorer, pas à réécrire) |
| `Footer` | `components/Footer.tsx` | Shell (liens déjà conformes) |
| `Button`, `Badge`, `Card*`, `Sheet*`, `Separator`, `Skeleton` | `components/ui/*` | Cartes, badges de statut, panneau mobile |
| `cn` | `lib/utils.ts` | Classes conditionnelles |
| `getPublicFormations`, `getPublicUpcomingExams` | `lib/data-public.ts` | Source de données réelles (à réutiliser, pas à dupliquer) |
| `VISIBLE_EXAM_STATUSES`, `isExamVisible` | `lib/exams/availability.ts` | Filtre de visibilité « jour J » |
| `getScheduleView`, `formatAppDate`, `formatInAppTimezone`, `formatDurationMinutes`, `APP_TIMEZONE_LABEL` | `lib/exams/schedule-ui.ts` | Heure/durée cohérentes avec le backend, sans fuseau navigateur |
| `hasOpened`, `opensOn` | `lib/exams/time.ts` | Ouverture effective |
| `slugify`, `getFormationBySlug` (internes) | `app/(public)/formations/[slug]/page.tsx` | Liens vers les fiches (via `id`, fallback slug) |
| `EmptyState`, `ErrorState`, `SkeletonLoader` | `components/*` | États vides/erreur/chargement |
| `CandidateTabBar` | `components/CandidateTabBar.tsx` | Référence de navigation mobile (non modifié) |

---

## 4. Décisions prises avant implémentation

1. **Aucune formation, durée de formation, image de formation, statistique ou témoignage inventé.** Là où une information n'existe pas dans les données (image/durée d'une formation), la carte l'omet et le manque est consigné dans `08-points-restants.md`.
2. **Aucune modification des règles métier** (éligibilité, identité, émission d'attestation, scoring). Seuls les textes publics sont alignés sur le backend.
3. **Durée d'une session masquée avant `opensOn`** : arbitrage entre la consigne « afficher la durée » et la règle de non-divulgation du contenu. La durée réellement enregistrée est affichée dès que `getScheduleView().revealDetails` est vrai ; avant, mention explicite « Durée communiquée à l'ouverture ». L'identité de la session (formation, intitulé, date, heure, statut, type) reste publique, comme sur `/examens` via `getPublicUpcomingExams()` ; `isExamVisible()` n'est utilisé nulle part en production.
4. **Présentation de la ferme** : uniquement des faits vérifiables (dénomination, localisation, coordonnées officielles, domaines de formation issus des catégories réelles du catalogue). Aucune affirmation sur des installations non documentées, aucune nouvelle photo non validée.
5. **Le hero conserve l'image existante** (seule disponible) avec un traitement amélioré (aplats, contraste, cadrage unique) ; son absence de licence/provenance est un point restant explicite.
6. **Aucune modification** de `prisma/**`, `app/api/**`, `lib/exams/**`, `app/(user)/**`, des fichiers modifiés sur `main`, ni de `.env*`, `.github/workflows/**`. Aucun déploiement.

---

## 5. Synthèse

La home actuelle est propre et accessible dans ses fondations (skip link, focus, cibles 44 px sur mobile, sémantique) mais **ne remplit pas sa fonction de plateforme d'information et de conversion** : elle ne montre ni formation, ni session, ni la ferme, et elle énonce deux règles fausses (identité requise pour passer, résultats immédiats ailleurs). Le travail consiste donc moins à « refaire le design » qu'à **brancher les données réelles, aligner les textes et rendre chaque action évidente sur 320 px**, en respectant la charte sobre existante.
