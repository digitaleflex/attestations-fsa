# Audit de la refonte — état et reste à faire

Date : 2026-12-04. Branche `design/minimal-academic`, HEAD `a2d2c46`.
Arbre de travail propre au moment de l'audit.

## 1. Ce qui est vérifié

| Contrôle | Résultat |
|---|---|
| Suite Vitest complète | **209 fichiers / 2194 tests verts** |
| `pnpm exec eslint .` | 0 erreur ; 4 avertissements `react-hooks/exhaustive-deps` **préexistants** (pages publiques/admin, hors refonte) |
| TypeScript ciblé (`tsc -p` sur page + composants) | 0 erreur |
| Tests de composants `ExamParts` | 11 tests verts (statuts, onglets, stats, vides, verrouillage, score masqué, absence d'ombre) |
| Tests a11y existants (`exams-ui-a11y`, `design-system-a11y`) | verts |
| Captures statiques 320/360/375/390/430/768/1024/1440 px | aucun débordement, sections et actions visibles |
| Contrats serveur | `/api/user/exams`, `/api/exams/scheduled`, éligibilité, horaires, soumission, publication, attestation : inchangés |

Le titre « Épreuves programmées », le compte à rebours unique de la session la
plus proche et l'absence de fuite avant ouverture sont conservés.

## 2. Écarts par rapport au cahier des charges

### Priorité 1 — vocabulaire des statuts non centralisé

`components/candidate/exams/ExamParts.tsx` porte sa propre table `STATUS_META`
au lieu d'utiliser `lib/candidate/status-labels.ts`. Divergences constatées :
- `COMPLETED` → « Terminé » dans la refonte, « Corrigée » dans la table canonique ;
- `PENDING` → « À venir » dans la refonte, « En cours » pour une session ;
- les états « **Soumis** » et « **Résultat publié** » demandés par le brief ne
  sont pas des statuts distincts côté API (respectivement `SUBMITTED` et
  `COMPLETED` avec score visible).

Action : choisir le mapping métier avec le produit, faire consommer la table
unique par `StatusBadge`, puis ajouter un test d'alignement. Ne pas inventer de
statut backend pour la refonte.

### Priorité 1 — parcours E2E — EXÉCUTÉS LE 2026-12-04 (24/24 verts)

- `e2e/exams-responsive.e2e.ts` : **10/10** (320 → 1440 px, cibles tactiles,
  clavier). Deux débordements réels trouvés à 768/1024 px et corrigés (ligne
  « Épreuves programmées » empilée jusqu'à `lg:`, minuteur bridé en
  `max-w-full`).
- `e2e/dashboard-responsive.e2e.ts` : **11/11**.
- `e2e/parcours-candidat.e2e.ts` : **2/2** (réussite, attestation, téléchargement,
  vérification publique).
- `e2e/ui-examen.e2e.ts` : **1/1** (démarrage, QCM, soumission, résultat).

Réserves : la base E2E (5434) et le port 3100 sont partagés avec d'autres
sessions sur cette machine — un acteur concurrent a effacé la base en pleine
session (re-seed nécessaire) et occupe parfois le port. Les échecs
intermittents « boucle de rechargements de /auth au login » viennent du
serveur `next dev` sous charge, pas du code : un `--retries` les absorbe et
les runs stables sont systématiquement verts. En CI dédiée, ces aléas
n'existent pas.

### Priorité 2 — périmètre design non étendu

`/exams`, `/dashboard`, `/results`, `/attestations` et `/profile` sont en
`app-*` (captures `docs/design/captures/`). `/results` utilise la strie
`StatsStrip` partagée (étendue : suffixe « % », colonnes paramétrables) et
des lignes séparées au lieu de cartes ; `data-testid="result-card"` est
conservé pour les E2E. Sur `/profile`, le bouton de correction d'un champ
n'est plus réservé au survol (visible au tactile, au focus clavier et quand
le pointeur n'a pas de survol). Les primitives `button`, `badge`, `card`,
`input`, `textarea`, `select` ont perdu leurs ombres décoratives (ombres
fonctionnelles des overlays conservées) ; `card` passe en `rounded-xl` et
les bordures neutres `border-brand-line` deviennent `border-app-line` sur
les primitives et les pages migrées. Le mode sombre n'existait que sur le
dashboard et le stepper : les autres pages candidat étaient déjà
light-only, donc aucun retrait d'usage réel. Restent `/notifications` et
`/internships`, puis tables, dialogues et notifications.

### Priorité 2 — typographie

Inter/Geist sont indiqués dans la pile CSS (`Design.md`,
`minimal-academic-spec.md`) mais non self-hébergés : la police chargée reste
`Plus_Jakarta_Sans` via `next/font/google`.

### Priorité 2 — captures avant/après réelles

Les captures produites sont des rendus statiques pilotés avec la feuille
Tailwind compilée. Aucune capture « avant » ni capture du flux connecté
n'a pu être faite sans serveur/base disponibles.

### Priorité 3 — performance et prototypes

- `ExamRow` n'est pas mémoïsé ; l'impact est faible (quelques lignes), mais un
  `React.memo` et un contrôle sur réseau lent restent à faire.
- Les prototypes de parcours sont décrits en Markdown et couverts par des
  tests statiques/E2E écrits, pas encore validés en navigateur interactif.

## 3. Décisions prises et à confirmer

- Rouge maintenu à `#D2100F` (texte du logo) malgré la proposition `#D91010` ;
  décision actée dans `Design.md`.
- Aucun backend touché ; les règles métier restent côté serveur.
- Le masquage du code FSA et le contrôle d'origine des mutations sont déjà
  livrés et testés sur les branches précédentes.

## 4. Ordre recommandé

1. Alignement des statuts sur la table unique + test (P1).
2. Démarrage DB/E2E et exécution des trois parcours critiques (P1).
3. Extension des tokens `app-*` aux primitives `components/ui/` puis aux pages
   candidat, une page à la fois avec captures et tests (P2).
4. Self-hébergement Inter ou Geist (P2).
5. Captures avant/après en environnement connecté, examen de performance sur
   réseau lent, mémoïsation des lignes (P3).

**Conclusion** : la première tranche est fonctionnelle et testée en unitaire,
mais la refonte n'est pas terminée tant que les points P1 ne sont pas traités.
