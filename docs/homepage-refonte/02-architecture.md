# Architecture de la nouvelle page d'accueil

## 1. Principe directeur

Page **serveur** unique qui compose six sections **mobile-first**, chacune dans son propre composant. Aucune logique métier n'est recopiée : les règles de visibilité, de fuseau, de durée et d'éligibilité restent dans `lib/exams/**` et `lib/attestations/**`. Les sections ne font qu'afficher des données réelles et des textes alignés sur le backend.

Ordre (mobile d'abord, une colonne) :

| # | Section | Composant | Intention du visiteur |
|---|---|---|---|
| 1 | Hero | `components/home/Hero.tsx` | Comprendre où est la FSA, ce qu'elle fait, accéder formations/sessions |
| 2 | Formations | `components/home/FormationsShowcase.tsx` | Découvrir le catalogue réel et ouvrir une fiche |
| 3 | Sessions | `components/home/SessionsList.tsx` | Voir les prochaines sessions réelles et leurs conditions d'accès |
| 4 | La ferme | `components/home/FarmPresentation.tsx` | Comprendre l'établissement et ses domaines d'activité |
| 5 | Parcours | `components/home/Journey.tsx` | Comprendre les 3 étapes et les 6 jalons |
| 6 | Confiance & conversion | `components/home/TrustFaq.tsx` | FAQ véridique, infos pratiques, coordonnées, CTA final |

Le shell (header/footer/navigation) et le SEO sont traités dans un flux séparé.

---

## 2. Flux de données

```
prisma.formation ──getPublicFormations()──► HomeFormation[] ──► FormationsShowcase
                                              │
                                              └──► domains (categories uniques) ──► FarmPresentation

prisma.exam (+ formation) ──getHomeSessions()──► HomeSession[] ──► SessionsList
        │
        ├── VISIBLE_EXAM_STATUSES (lib/exams/availability.ts)
        ├── getScheduleView, APP_TIMEZONE_LABEL, formatAppDate,
        │   formatInAppTimezone, formatDurationMinutes (lib/exams/schedule-ui.ts)
        └── hasOpened / opensOn (lib/exams/time.ts)
```

`app/(public)/page.tsx` est un **Server Component async** : `Promise.all([getHomeFormations(), getHomeSessions(3)])`. Aucun client component pour les données ; uniquement des liens et du CSS.

**Interdit :** `getPublicStats()` (chiffres fictifs `+540`/`+12`), `getPublicAllExams()` (expose la durée avant ouverture), toute valeur codée en dur tenant lieu de donnée.

---

## 3. Contrats de données (à implémenter dans `lib/home/home-data.ts`)

```ts
export type HomeFormation = {
  id: string;
  name: string;
  category: string;
  description: string | null;
  skills: string[];
  href: string; // `/formations/${id}` — la fiche essaie id puis slug
};

export type HomeSession = {
  id: string;
  formationName: string | null;      // Exam.formation?.name ; null = non renseigné
  examName: string;                  // Exam.name (obligatoire)
  title: string | null;              // Exam.title
  sessionLabel: string | null;       // Exam.session (ex. « Décembre 2026 »)
  scheduledAt: string | null;        // ISO UTC
  opensOn: string | null;            // ISO UTC, valeur effective (resolveOpensOn)
  dateLabel: string;                 // formatAppDate(scheduledAt ?? opensOn)
  timeLabel: string;                 // heure Africa/Porto-Novo « 15:30 »
  timeZoneLabel: string;             // APP_TIMEZONE_LABEL
  durationLabel: string | null;      // formatDurationMinutes(duration) ; null si !revealDetails
  status: "SCHEDULED" | "PUBLISHED"; // statut réel enregistré
  statusLabel: "Programmée" | "Publiée";
  availabilityLabel: "À venir" | "Session ouverte"; // hasOpened()
  type: "OFFICIAL" | "MOCK";
  typeLabel: "Examen officiel" | "Examen d'entraînement";
  accessLabel: string;               // voir §4
  revealDetails: boolean;            // getScheduleView().revealDetails
};

export async function getHomeFormations(): Promise<HomeFormation[]>;
export async function getHomeSessions(limit?: number): Promise<HomeSession[]>; // défaut 3
```

`accessLabel` (texte exact, dérivé des règles backend) :
- `OFFICIAL` : `« Accès : compte candidat et inscription active à l'épreuve, attribuée par l'équipe FSA. »`
- `MOCK` : `« Accès : compte candidat. Examen d'entraînement, sans attestation. »`

Note commune affichée sous la liste : `« La vérification d'identité est demandée pour recevoir une attestation, pas pour passer l'épreuve. »`

Règle de masquage : si `revealDetails === false`, `durationLabel` est `null` et la carte affiche `« Durée communiquée à l'ouverture »`. Aucune description d'épreuve n'est exposée dans la home.

**Arbitrage de visibilité :** `isExamVisible()` (`lib/exams/availability.ts`) est strict (« rien avant le jour J ») mais n'est appelé nulle part en production — seuls ses tests l'exercent. La règle **réellement appliquée** au public est celle de `getPublicUpcomingExams()` (`lib/data-public.ts:88-120`) : identité de la session (formation, intitulé, date, heure, statut) exposée à l'avance, **contenu et durée absents** avant `opensOn`. La home suit cette règle effective : elle affiche les prochaines sessions (sinon la section demandée serait vide) sans jamais exposer le contenu ni la durée avant ouverture. Le filtre porte uniquement sur `VISIBLE_EXAM_STATUSES`, comme sur `/examens`.

---

## 4. Harmonisation public ↔ backend (à respecter dans tous les textes)

| Sujet | Ancien discours | Nouveau discours (aligné) | Source |
|---|---|---|---|
| Identité | « Les examens officiels exigent une identité vérifiée » | Vérification requise **pour l'attestation**, pas pour passer | `lib/attestations/issue.ts:138` |
| Préinscription | « Inscription envoyée avec succès » | « Demande de préinscription envoyée — elle ne vaut pas inscription définitive » | `/api/formations/inscription`, glossaire |
| Accès OFFICIAL | Non précisé | `ExamEnrollment ACTIVE` attribuée par l'équipe FSA | `lib/exams/eligibility.ts` |
| Accès MOCK | Non précisé | Compte candidat ; **aucune attestation** | `submit/route.ts:394`, `issue.ts:128` |
| Résultats | « immédiatement après la soumission » (FAQ) | Correction et publication selon les règles de l'établissement ; notes masquées si `showResults=false` | `showResults`, routes results |
| Tentatives | « la FSA peut limiter les tentatives » (CGU) | Une session par épreuve et par candidat ; pas de nouveau départ après soumission | `@@unique([userId, examId])` |
| Attestation | « générée immédiatement » | Après réussite d'un **examen officiel** et identité vérifiée ; code vérifiable publiquement | `issue.ts`, `/verifier` |
| Heure | Fuseau du navigateur | Heure `Africa/Porto-Novo`, libellée explicitement | `schedule-ui.ts` |

**Non modifié :** `lib/exams/**`, `lib/attestations/**`, `app/api/**`, `prisma/**`, les pages `/faq` et `/legal/*`, et le stepper candidat (fichier modifié par le travail concurrent).

---

## 5. Contrats des composants de section

Tous sont des **Server Components** sans `"use client"`, exportés sous forme de fonction nommée. Aucun ne définit de `h1` (réservé au Hero). Chaque `<section>` porte `aria-labelledby` pointant vers son `h2`.

```ts
// components/home/Hero.tsx
export function Hero(): JSX.Element;
```
- Une seule image `next/image` (`/images/hero-aquaculture.webp`, `fill`, `priority`, `sizes="100vw"`, `alt=""`, `aria-hidden`) — supprimer la variante mobile dupliquée.
- Voile **aplat** sombre `bg-brand-ink/75` (pas de dégradé), texte blanc, accent rouge (`bg-brand` pour le CTA principal, filet/barre rouge).
- `h1` court : « Se former à la pisciculture, à l'élevage et à l'agriculture à Abomey-Calavi. » avec le dernier segment en rouge sur fond sombre **interdit** (contraste insuffisant) → dernier segment en blanc gras, accent rouge porté par un filet et le bouton.
- Sous-titre : ferme, localisation, formations, sessions.
- CTA : « Explorer les formations » (`/formations`) et « Voir les sessions d'examen » (`/examens`), `min-h-12`, empilés sous 640 px.
- Accès rapides : `/verifier`, `/demande-stage`, `/contact`, `min-h-11`, `text-sm` minimum.
- Coordonnées : `Abomey-Calavi, Bénin`, `tel:+2290191076093`, `mailto:contact@fermestandre.com`, cibles `min-h-11` et `text-sm`.
- Réserve Juridique : la préinscription est une demande, pas une inscription définitive.

```ts
// components/home/FormationsShowcase.tsx
export function FormationsShowcase({ formations }: { formations: HomeFormation[] }): JSX.Element;
```
- Grille `grid-cols-1 sm:grid-cols-2 lg:grid-cols-3`.
- Carte : catégorie (`Badge` texte), nom (`h3`), description (`line-clamp-3`), compétences (texte clair, pas de durée inventée), lien « Voir la fiche » (`min-h-11`).
- **Pas d'image** : aucun champ image n'existe dans `Formation` et aucune photo validée n'est disponible. Un pictogramme `GraduationCap` dans un carré `bg-brand/10` remplace la photo sans prétendre en être une. Point consigné dans `08-points-restants.md`.
- État vide : message explicite + lien `/contact` ; jamais de formation factice.

```ts
// components/home/SessionsList.tsx
export function SessionsList({ sessions }: { sessions: HomeSession[] }): JSX.Element;
```
- Cartes `grid-cols-1 lg:grid-cols-3` ; chaque carte affiche : formation (`formationName ?? « Formation non précisée »`), intitulé (`examName`/`title`), session (`sessionLabel`), date + heure avec `timeZoneLabel`, durée (ou « Durée communiquée à l'ouverture »), statut **texte** (`statusLabel` + `availabilityLabel`), type **texte** (`typeLabel`), `accessLabel`.
- Ne jamais communiquer un statut par la couleur seule : chaque badge a un libellé. Vert réservé à « Session ouverte », gris/ambre à « À venir ».
- Note sur l'identité/attestation sous la liste. Lien `/examens` `min-h-11`.
- État vide : « Aucune session publiée pour le moment. » + lien `/contact`.

```ts
// components/home/FarmPresentation.tsx
export function FarmPresentation({ domains }: { domains: string[] }): JSX.Element;
```
- Faits vérifiables uniquement : dénomination officielle, `Abomey-Calavi, Bénin`, coordonnées, `domains` (catégories uniques réellement présentes dans le catalogue).
- Formulation : « La FSA propose des formations dans les domaines suivants » — **pas** d'affirmation sur des infrastructures non documentées.
- Aucune image ajoutée (point restant P21).

```ts
// components/home/Journey.tsx
export function Journey(): JSX.Element;
```
- `<ol>` de 3 cartes, `grid-cols-1 md:grid-cols-3`, numéros `01/02/03` en `text-brand-muted`.
- 1 — « Découvrir et demander une formation » : catalogue + préinscription (demande non définitive) → `/formations`, `/formations/inscription`.
- 2 — « Consulter les sessions et créer un compte » : sessions publiques + compte OTP → `/examens`, `/inscription`.
- 3 — « Passer l'épreuve et obtenir l'attestation » : connexion, inscription active (officiel) ou entraînement, identité vérifiée **pour l'attestation**, code vérifiable → `/auth`, `/verifier`.
- Chaque carte liste ses jalons explicitement pour couvrir les 6 items demandés.

```ts
// components/home/TrustFaq.tsx
export function TrustFaq(): JSX.Element;
```
- `<dl>` ou détails résumés pour 6–8 questions, réponses alignées sur §4. Pas de témoignage, pas de statistique, pas de certification inventée.
- Bloc « Informations pratiques » : localisation, horaires non inventés (donc absents), téléphone, e-mail, lien Google Maps déjà utilisé dans le footer, lien `/contact`, `/signalement`.
- Bloc « Modalités de formation » : préinscription → demande → réponse de l'équipe + lien `/formations/inscription` ; aucun délai promis.
- Bloc « Attestations » : examen officiel réussi + identité vérifiée, code vérifiable sur `/verifier`, lien `/legal/attestations`.
- CTA final : « Demander une préinscription » → `/formations/inscription` + « Voir les formations » → `/formations`.

---

## 6. Propriété des fichiers (worktrees)

| Worktree / branche | Fichiers dont il a l'exclusivité |
|---|---|
| `home-integration` / `feat/homepage-integration` | `docs/homepage-refonte/**` (livrables) — intégration et commits |
| `home-data` / `feat/homepage-data` | `lib/home/home-data.ts`, `components/home/FormationsShowcase.tsx`, `components/home/SessionsList.tsx`, `components/home/types.ts` si besoin |
| `home-sections` / `feat/homepage-sections` | `components/home/Hero.tsx`, `components/home/FarmPresentation.tsx`, `components/home/Journey.tsx`, `components/home/TrustFaq.tsx` |
| `home-shell` / `feat/homepage-shell` | `components/PublicHeader.tsx`, `components/Footer.tsx`, `app/layout.tsx`, `app/(public)/layout.tsx`, `app/sitemap.ts`, `app/manifest.ts`, `app/robots.ts` |
| `home-page` / `feat/homepage-page` | `app/(public)/page.tsx` uniquement |
| `home-tests` / `feat/homepage-tests` (créé après intégration) | `e2e/homepage-responsive.e2e.ts`, `docs/homepage-refonte/07-rapport-tests.md`, `docs/homepage-refonte/08-points-restants.md`, `docs/homepage-refonte/screenshots/**` |

Règle : aucun agent ne modifie un fichier hors de sa liste, ne touche au worktree principal, ne fait de `git add/commit/push`, ne modifie `.env*`, `prisma/**`, `app/api/**`, `app/(user)/**`, `lib/exams/**`, `.github/workflows/**`.

---

## 7. Responsive, accessibilité, performance

### Grilles
- `< 640 px` : une colonne ; CTA du hero empilés ; pas de texte en dessous de 14 px (16 px pour les champs).
- `640–1023 px` : deux colonnes pour formations et cartes claires.
- `≥ 1024 px` : trois colonnes pour formations/sessions/parcours.
- Largeur utile `max-w-6xl`, padding `px-5 sm:px-6` ; aucun `overflow-hidden` nouveau ; `min-h-dvh`.

### Cibles testées
320×568, 360×800, 375×812, 390×844, 430×932, 768×1024, 1024×768, 1366×768, 1440×900, 1920×1080.

### Accessibilité
- Un seul `h1` (Hero), `h2` par section avec `id`, `h3` par carte, listes `<ol>`/`<ul>` pour les séries.
- Cibles ≥ 44×44 px (`min-h-11`), spacing ≥ 8 px entre actions.
- Focus visible `focus-visible:ring-2 focus-visible:ring-brand focus-visible:ring-offset-2`.
- Badges avec texte, pas seulement couleur. `aria-hidden` sur les icônes décoratives.
- Menu mobile : `aria-expanded`, `aria-controls`, titre sr-only, fermeture au clic/Échap, bouton de fermeture **dans** le panneau.
- `prefers-reduced-motion` : aucune animation ajoutée.

### Performance / SEO
- Une seule image hero préchargée ; pas d'image hors écran chargée avec `priority`.
- Pas de nouvelle bibliothèque, pas de client component pour les données.
- Titre de page sans doublon `FSA` (template du layout ajoute `| FSA`) ; description factuelle ; `alternates.canonical`.
- Sitemap enrichi ; `start_url` PWA public.
- `force-dynamic` conservé (changement de stratégie de rendu = décision hors périmètre, consignée dans les points restants).

---

## 8. Séquence d'intégration

1. Les 4 flux (data, sections, shell, page) travaillent en parallèle dans leurs worktrees et livrent des fichiers non commités.
2. Le worktree d'intégration fusionne les 4 branches (`git merge --no-ff`), résout d'éventuels imports, puis lance `tsc --noEmit`, `eslint`, `vitest run`.
3. Le flux tests crée son worktree depuis la branche d'intégration, lance un serveur de prévisualisation isolé (port dédié, base E2E dans un schéma séparé), capture les 10 viewports, rédige le rapport de tests et la liste des points restants.
4. Aucun `git push`, aucun déploiement, aucun commit dans le worktree principal.
