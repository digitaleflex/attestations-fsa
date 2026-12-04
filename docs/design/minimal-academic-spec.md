# Minimal Academic Design — spécifications d'interface

Document vivant. Première application : page **Mes examens** (`/exams`).
Voir `Design.md` pour les jetons et `docs/design/frontend-analysis.md` pour
l'état existant et les risques de régression.

## 1. Jetons et typographie

| Famille | Jeton | Valeur |
|---|---|---|
| Fond | `app-bg` | `#F8FAFC` |
| Surface | `app-surface` | `#FFFFFF` |
| Encre | `app-ink` | `#172033` |
| Secondaire | `app-muted` | `#64748B` |
| Bordure | `app-line` | `#E2E8F0` |
| Succès | `app-success` | `#059669` |
| Avertissement | `app-warning` | `#D97706` |
| Erreur | `app-error` | `#DC2626` |
| Institution | `brand` | `#D2100F` (logo, inchangé) |

Pile de police : `Inter, Geist, ui-sans-serif, system-ui, sans-serif`. À
self-héberger ; le repli actuel est `Plus Jakarta Sans` le temps de la migration.

Échelle : page 24–32 px, section 18–22 px, composant 15–17 px, corps 14–16 px,
secondaire 12–13 px. Aucune information uniquement portée par la casse ou la
couleur.

## 2. Composition

- Aucune ombre décorative (`shadow-none` par défaut), aucun dégradé, aucun
  glassmorphism, aucune illustration sans utilité.
- Une seule surface conteneur par zone ; les éléments internes sont séparés par
  `border-app-line`, pas par des cartes imbriquées.
- Rayons : 8 px (`rounded-lg`) pour les contrôles, 12 px (`rounded-xl`) pour
  les panneaux.
- Le rouge `brand` est réservé à l'action principale, à l'onglet actif et aux
  marqueurs institutionnels. Les états utilisent les jetons d'état.

## 3. States des composants

### Boutons
- Primaire : fond `brand`, texte blanc, `min-h-11`, `rounded-lg`.
- Secondaire : fond `app-surface`, bordure `app-line`, texte `app-ink`.
- Désactivé : fond `app-bg`, texte `app-muted`, `cursor-not-allowed`,
  explication via `aria-describedby` (jamais un bouton muet).
- Focus : `focus-visible:ring-2` dans la couleur de marque ; clavier utilisable
  sans souris.

### Badges de statut (`StatusBadge`, `TypeBadge`)
Décision du 2026-12-04 : le vocabulaire vient de la table unique
`lib/candidate/status-labels.ts` (`examDisplayStatusLabel`). Mapping retenu
pour les statuts d'affichage de `/api/user/exams` :

| Statut API | Libellé | Ton |
|---|---|---|
| `AVAILABLE` | Disponible | info → marque |
| `PENDING` | À venir | neutre |
| `IN_PROGRESS` | En cours | info → marque |
| `SUBMITTED` | En correction | avertissement |
| `COMPLETED` | Terminé | succès |
| `EXPIRED` / `ARCHIVED` | Expirée / Archivée | erreur / neutre |

Les états « Soumis » et « Résultat publié » du brief ne sont pas des statuts
distincts côté API : `SUBMITTED` est affiché « En correction », et un
`COMPLETED` avec score visible porte le libellé « Terminé » + le score. Aucun
statut backend n'a été inventé pour la refonte. `ExamParts` ne duplique plus de
table de libellés : il traduit seulement les tons canoniques vers les jetons
`app-*`. Chaque badge garde son libellé textuel : la couleur n'est jamais le
seul signal.

### Listes (`ExamRow`)
- Une ligne = un séparateur bas, pas de carte.
- Ordre : titre, badges, description, métadonnées (durée, questions, date),
  information d'état, action.
- L'action est à droite sur desktop, pleine largeur sous le contenu sur mobile.
- Aucune action uniquement au survol : le prefetch au survol est une
  optimisation, le lien reste visible et focusable.

### Chargement / vide / erreur
- Chargement : `CandidateLoading` + réservations de hauteur, pas de saut de
  mise en page.
- Vide : `ExamEmptyState` avec icône, phrase d'explication et action de
  réinitialisation si un filtre est actif.
- Erreur : `CandidateErrorState` avec bouton de nouvel essai et conservation
  des accès directs.

## 4. Responsive

| Largeur | Comportement |
|---|---|
| 320–430 px | Une colonne ; en-tête compact ; stats en 2 colonnes ; boutons pleine largeur ; listes en une colonne ; cibles ≥ 44 px. |
| 768 px | Grille flexible ; stats en 3 colonnes ; actions alignées à droite ; navigation adaptée. |
| 1024–1440 px | Contenu centré (`max-w-6xl`) ; stats en 6 colonnes ; titre et actions sur la même ligne. |

Aucun débordement horizontal non intentionnel. Aucun texte tronqué sans accès
au contenu complet. Les tableaux restent des listes sur mobile.

## 5. Interactions — parcours Mes examens

1. Ouverture de `/exams` : onglet « Épreuves officielles » par défaut ; les
   sessions annoncées sont chargées séparément et dédupliquées de la liste.
2. Bascule d'onglet : remet le filtre sur « Tous » ; les stats suivent le type.
3. Filtre : `<select>` natif nommé « Filtrer par statut » ; le bouton de
   réinitialisation n'apparaît que si un filtre est actif.
4. Épreuve à venir : aucun lien, aucun détail sensible ; seule la date
   d'ouverture est annoncée, avec un compte à rebours unique sur la session la
   plus proche.
5. Épreuve disponible : bouton « Commencer », prefetch de l'épreuve au survol.
6. Épreuve en cours : bouton « Reprendre », lien vers la session existante.
7. Épreuve soumise / en correction : état explicite, lien vers le suivi.
8. Résultat publié / terminé : lien « Voir mes notes », score réel ou
   « Notes masquées » (jamais 0 % fabriqué).

## 6. Prototypes de parcours (à implémenter)

- **Candidat, examen officiel** : `/exams` → filtre → session annoncée →
  ouverture → `/exams/{id}` → soumission → `/results/{submissionId}`.
- **Candidat, entraînement** : onglet blanc → commencement immédiat → résultat
  sans attestation.
- **Reprise** : session `IN_PROGRESS` → bouton Reprendre → réponses conservées.

Les contrôles d'éligibilité, d'horaire, de soumission et d'émission
d'attestation restent côté serveur (`lib/exams/eligibility.ts`,
`lib/exams/availability.ts`, `lib/attestations/issue.ts`).
