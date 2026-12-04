# Charte graphique — Ferme Agro-Piscicole Saint André (FSA)

Source unique : le **logo** (`public/logo-fsa.png`) — anneaux et lettrage rouges,
poisson gris argenté, fond blanc. Les jetons sont définis dans `app/globals.css`
(`--color-brand-*` pour Tailwind, variables HSL `--primary`, `--ring`… pour les
composants). Les contrastes sont vérifiés par `tests/design-system-a11y.test.ts`.

## Couleurs

| Jeton | Valeur | Rôle | Contraste |
|---|---|---|---|
| `brand-light` | `#F02B2A` | Rouge exact du logo : décor, filets, icônes | 4,13:1 sur blanc — jamais pour du texte courant |
| `brand` | `#D2100F` | Boutons, liens, texte de marque (même teinte, assombrie) | 5,50:1 avec du blanc ; 4,62:1 sur son fond teinté à 10 % |
| `brand-dark` | `#AC0D0C` | Survol, texte sur fond teinté | 7,45:1 sur blanc |
| `brand-ink` | `#1F2125` | Texte principal (anthracite) | 16,1:1 |
| `brand-muted` | `#5F655B` | Texte secondaire (gris du poisson) | 6,0:1 |
| `brand-accent` | `#72786E` | Argent du poisson : icônes, pictogrammes | 4,54:1 |
| `brand-accent-ink` | `#4C5049` | Argent pour du texte | 8,23:1 |
| `brand-line` | `#E6E7E4` | Bordures, séparateurs | — |

Mode sombre : bouton principal `#E51110` (texte blanc 4,75:1) ; texte rouge sur
fond sombre en rouge clair (`0 87% 75%`).

Couleurs d'état (indépendantes de la marque) : vert = réussi / traité, ambre =
en attente, rouge d'alerte = refusé / à traiter, bleu = information. Le rouge de
marque ne sert pas à signaler une erreur.

## Règles d'interface

- **Sobriété** : aplats, pas de dégradé, pas de forme floue décorative, pas de
  flou d'arrière-plan, pas d'emoji dans l'interface.
- **Typographie** : texte courant ≥ 14 px (16 px sur mobile pour les champs),
  rien sous 12 px ; graisses `semibold` / `bold`, pas de `black`. Pas de texte en
  capitales ni de lettres espacées dans l'interface (casse normale) ; seul le
  logo garde son lettrage.
- **Arrondis** : contrôles `rounded-xl`, cartes `rounded-2xl`, rien au-delà.
- **Ombres** : `shadow-sm`, éventuellement `shadow-md` ; jamais d'ombre colorée.
- **Interaction** : cibles ≥ 44 px ; rien d'accessible uniquement au survol ;
  pas d'agrandissement ou de rotation au survol.
- **Mobile d'abord** : une colonne triée par urgence, navigation par onglets en
  bas de l'espace candidat, défilement naturel de la page (`min-h-dvh`).
- **Texte** : français accentué, faits précis, verbes d'action
  (« Commencer l'épreuve », « Télécharger l'attestation »).

## Documents officiels

Les attestations PDF sont générées sans couleur par le serveur et scellées : la
charte ne les modifie pas. L'aperçu à l'écran (`OfficialDocument`) suit les jetons.

## Images

Le moins possible : la seule photo du site est celle de l'accueil. Le logo
officiel est `public/logo-fsa.png`.

## Minimal Academic Design (décembre 2026)

Direction appliquée en premier à l'espace candidat (`/exams`) et destinée à
s'étendre à la plateforme. On conserve le rouge du logo : la palette proposée
`#D91010` est écartée au profit de `brand = #D2100F`, teinte exacte du logo et
déjà vérifiée en contraste. Le reste de la palette est adopté tel quel.

| Jeton | Valeur | Rôle |
|---|---|---|
| `app-bg` | `#F8FAFC` | Fond des pages |
| `app-surface` | `#FFFFFF` | Surfaces, listes |
| `app-ink` | `#172033` | Texte principal |
| `app-muted` | `#64748B` | Texte secondaire |
| `app-line` | `#E2E8F0` | Bordures et séparateurs |

États : `app-success` `#059669`, `app-warning` `#D97706`, `app-error` `#DC2626`.
Le rouge `brand` reste réservé aux actions principales, à la navigation active
et aux éléments institutionnels.

Règles de composition : pas d'ombre décorative, pas de carte imbriquée, pas de
dégradé ni de glassmorphism ; rayons 8–12 px ; séparateurs fins plutôt que
multiples bordures. Typographie visée : Inter ou Geist (pile CSS `Inter, Geist,
sans-serif`, à self-héberger) ; titres de page 24–32 px, sections 18–22 px,
composants 15–17 px, corps 14–16 px, secondaires 12–13 px.

Mobile d'abord : une colonne, navigation basse existante conservée, tableaux
transformés en listes, cibles ≥ 44 px. Les états normaux, de chargement, vides
et d'erreur sont fournis par `components/candidate/exams/ExamParts.tsx` et
`components/CandidateStates.tsx`.

