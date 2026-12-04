# Plan d'exécution — fin de la refonte Minimal Academic Design

Suite de `docs/design/audit-refonte.md`. Objectif : traiter les points P1/P2/P3
dans un ordre qui minimise les régressions et permet de déclarer la refonte
terminée avec des preuves vérifiables.

## Règle d'or

Ne pas étendre la refonte à d'autres pages avant d'avoir **un vert E2E sur
l'existant** et **un vocabulaire de statuts unique**. Sans ces deux préalables,
les nouveaux composants porteraient des libellés divergents et les parcours
critiques seraient modifiés en aveugle.

## Ordre recommandé

| # | Action | Dépend de | Estimation | Critère de sortie |
|---|---|---|---|---|
| 0 | Démarrer la base E2E (port 5434), migrer et seeder ; lancer `ui-examen`, `parcours-candidat`, `dashboard-responsive`, `exams-responsive` sur l'état actuel — **FAIT le 2026-12-04** : 24/24 verts (détails dans `audit-refonte.md`) | Accès à l'environnement | 0,5 j | Les 4 specs passent ; tout échec préexistant est documenté avant tout nouveau changement |
| 1 | Décision produit sur les statuts : mapping de `SUBMITTED`, `COMPLETED` + score visible, `PENDING` ; choisir « Soumis » / « Résultat publié » ou les refuser explicitement | 0 (lecture des contrats) | 0,25 j | Décision écrite dans `docs/design/minimal-academic-spec.md` |
| 2 | Faire consommer `lib/candidate/status-labels.ts` par `StatusBadge` ; supprimer `STATUS_META` ; test d'alignement | 1 | 0,5 j | 0 duplication ; `tests/components/exam-parts.test.tsx` vert ; libellés conformes à la décision |
| 3 | Relancer suite Vitest + ESLint + `tsc` ciblé après l'alignement | 2 | 0,25 j | 209 fichiers verts, 0 erreur ESLint/TS |
| 4 | Étendre les jetons `app-*` aux primitives `components/ui/` (button, badge, card, input, select, table, dialog, alert) sans changer leurs props | 3 | 1–1,5 j | Aucune ombre décorative ;Contraste AA ; stories/tests de rendu verts ; API des composants inchangée |
| 5 | Migrer les pages candidat une par une : `/dashboard`, `/results`, `/attestations`, `/profile`, `/notifications`, `/internships` | 4 | 0,5 j / page | Une page = un commit, tests + capture mobile/desktop, aucun contrat API modifié |
| 6 | Self-héberger Inter ou Geist (`next/font/local`) et retirer le repli `Plus Jakarta Sans` de la direction | 4 | 0,5 j | Police chargée confirmée dans le rendu ; pas de requête réseau externe au chargement |
| 7 | Captures avant/après réelles en environnement connecté + revue des 8 largeurs | 0, 5 | 0,5 j | Captures archivées dans `docs/design/captures/` ; 0 débordement |
| 8 | Performance : `React.memo` sur `ExamRow`, mesure sur réseau lent, budget de re-renders | 5 | 0,5 j | Aucune régression de latence perçue ; métriques notées |
| 9 | Vérification finale : `pnpm verify` complet + toutes les specs E2E | 2–8 | 0,5 j | Suite verte, parcours critiques verts, rapport de fin de refonte signé |

## Parallélisation possible

- **Lane A — données/décision** : étapes 1 → 2 → 3 (sans base requise).
- **Lane B — infrastructure** : étape 0 (dès que la base est disponible), puis
  les exécutions E2E des étapes 7 et 9.
- **Lane C — design system** : étape 4, démarrable dès l'étape 1 actée ; les
  étapes 5 et 6 en dépendent.
- **Lane D — finition** : étapes 7 → 8 → 9, après les lanes A/B/C.

Aucune collision de fichiers entre A (`ExamParts`, `status-labels`, tests), B
(config E2E uniquement) et C (`components/ui`, tokens). La lane D est la seule
à toucher plusieurs pages, donc séquentielle.

## Risques et parades

- **La base reste indisponible** : l'étape 0 bloque la clôture. Ne pas la
  contourner en déclarant la refonte terminée ; documenter le blocage.
- **Décision statuts ambiguë** : si le produit ne tranche pas, conserver les
  libellés existants de `status-labels.ts` plutôt que d'en inventer de nouveaux.
- **Régression visuelle sur les pages non migrées** : migrer une page à la fois,
  avec capture et test, jamais plusieurs dans le même commit.
- **Charge machine** : exécuter `tsc` et Vitest en séquence, pas en parallèle.

## Point important

Le rouge institutionnel reste `#D2100F` (décision déjà actée). Aucune règle
métier ne doit être déplacée vers le frontend pour « simplifier » un état :
éligibilité, horaires, soumission, publication et attestation restent côté
serveur.
