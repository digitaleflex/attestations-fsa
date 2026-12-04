# Rapport de refonte frontend — tranche 1 (Minimal Academic Design)

Date : 2026-12-04. Branche : `design/minimal-academic`.

## Périmètre livré

- Tokens `app-*` dans `app/globals.css` et documentation dans `Design.md`.
- Page `app/(user)/exams/page.tsx` entièrement restructurée :
  en-tête, onglets, statistiques compactes, épreuves programmées, filtre,
  liste des épreuves, états vides/chargement/erreur.
- Composants réutilisables `components/candidate/exams/ExamParts.tsx` :
  `ExamTabs`, `StatsStrip`, `StatusBadge`, `TypeBadge`, `ExamRow`,
  `ExamEmptyState`.
- Analyse de l'existant : `docs/design/frontend-analysis.md`.
- Spécifications : `docs/design/minimal-academic-spec.md`.
- Tests : `tests/components/exam-parts.test.tsx`, `e2e/exams-responsive.e2e.ts`.

## Fichiers modifiés

| Fichier | Changement |
|---|---|
| `app/globals.css` | Ajout des jetons `app-bg`, `app-surface`, `app-ink`, `app-muted`, `app-line`, `app-success`, `app-warning`, `app-error` |
| `Design.md` | Section Minimal Academic Design, décision de conserver `#D2100F` |
| `app/(user)/exams/page.tsx` | Refonte complète, conservation des contrats API et des actions |
| `components/candidate/exams/ExamParts.tsx` | Nouveaux composants typés |
| `tests/components/exam-parts.test.tsx` | Tests de rendu, états et a11y |
| `e2e/exams-responsive.e2e.ts` | Matrice 320 → 1440 px, cibles tactiles, clavier |
| `docs/README.md`, `docs/design/*.md` | Index et documentation |

## Problèmes identifiés

1. **Ancien stepper tronqué** : corrigé en amont par la rangée compacte de
   `JourneyStepper` (voir `docs/audit-ui-ux-mobile-2026-12.md`).
2. **Double annonce d'ouverture** dans la page examens : corrigée (un seul
   `aria-describedby`, une seule phrase d'ouverture).
3. **Compteur « 0 candidats »** : il mesure les sessions démarrées, pas les
   inscriptions ; l'inscription se fait via Admin → Utilisateurs → Affecter un
   examen (`PATCH /api/users/[id]` → `ExamEnrollment` `ACTIVE`).
4. **Base de développement arrêtée** : les E2E et le rendu live n'ont pas pu
   tourner ; les vérifications visuelles ont été faites sur un rendu statique
   pilote avec la feuille Tailwind compilée, aux huit largeurs demandées.
5. **Charge machine** : plusieurs processus TypeScript/Next concurrents ;
   le contrôle TypeScript a été limité aux fichiers modifiés.

## Non-régressions vérifiées

- Contrats `/api/user/exams` et `/api/exams/scheduled` inchangés.
- Contrôle d'accès et horaires toujours côté serveur.
- Score masqué (`null`) jamais transformé en 0 %.
- Titre « Épreuves programmées » conservé pour les E2E existantes.
- Aucun ombre décorative, aucune carte imbriquée dans la nouvelle page.
- Contraste des jetons `app-*` vérifié par `tests/design-system-a11y.test.ts`.
