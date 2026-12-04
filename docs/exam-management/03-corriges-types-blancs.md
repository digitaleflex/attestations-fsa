# Corrigés types — 3 Blancs Tilapia (admin uniquement)

> Ne pas diffuser aux candidats. L'officiel du 05/12 a un corrigé séparé et
> aucune valeur ci-dessous ne s'y applique.
> Code génération intact : ces corrigés sont documentaires, lus dans l'interface
> de correction admin (`/admin/submissions/[id]` → corriger : 20 pts sur la
> partie 2, parties 1 et 3 désactivées sur ces épreuves ; aucun examen `MOCK`
> ne donne lieu à une attestation).

Barème commun aux 3 blancs (20 pts) : A1 1,5 + A2 1,5 + A3 3 + B1 2 + B2 4 + C1 1,5 + C2 2 + C3 1,5 + D 3.
Tolérance conseillée : ±1 % sur les kg (arrondis), sacs à l'entier supérieur, jours ±2 j.
`passingScore` 70 % = 14/20.

Formules (identiques aux 3 blancs et à l'officiel, seuls les chiffres changent) :
- Vivants = mise en charge − morts
- Poids moyen = échantillon (g) / nombre poissons
- Biomasse (kg) = vivants × poids moyen / 1000
- Ration (kg/j) = biomasse × taux
- Besoin 15 j = ration × 15 → sacs = plafond(besoin / 25)
- Gain = biomasse − biomasse N-15j
- IC = distribué (sacs × 25) / gain → < 2 bon, 2–2,2 à surveiller, > 2,2 à revoir
- Coût/kg = sacs × prix / gain
- Jours restants = (objectif − poids moyen) / croissance → mois ≈ jours / 30

---

## Blanc n°1 — Ouidah 800 m² (02/12)
Énoncé : 12 000, 450 morts, bio N-15j 360 kg, 12 sacs × 13 500, 70 poissons = 3 150 g, taux 4 %, objectif 350 g à 2 g/j.

| Q | Attendu | Points |
|---|---|---|
| A1 vivants | 12 000 − 450 = **11 550** | 1,5 |
| A2 poids moyen | 3 150 / 70 = **45 g** | 1,5 |
| A3 biomasse | 11 550 × 45 / 1000 = **519,75 kg (~520)** | 3 |
| B1 ration | 519,75 × 4 % = **20,79 kg/j (~20,8)** | 2 |
| B2 besoin + sacs | 20,79 × 15 = **311,85 kg** → 311,85 / 25 = 12,47 → **13 sacs** | 4 (2 + 2) |
| C1 gain | 519,75 − 360 = **159,75 kg** | 1,5 |
| C2 IC + avis | 300 / 159,75 = **1,88 → bonne conduite** (IC < 2, croissance normale) | 2 (1 calcul + 1 avis) |
| C3 coût/kg | 162 000 / 159,75 ≈ **1 014 FCFA/kg** | 1,5 |
| D récolte | (350 − 45) / 2 = **152,5 j → ~153 j, ~5 mois** | 3 |

## Blanc n°2 — Abomey-Calavi 600 m² (03/12)
Énoncé : 10 000, 300 morts, bio N-15j 280 kg, 10 sacs × 14 000, 60 poissons = 3 000 g, taux 3,5 %, objectif 400 g à 2,5 g/j.

| Q | Attendu | Points |
|---|---|---|
| A1 | 10 000 − 300 = **9 700** | 1,5 |
| A2 | 3 000 / 60 = **50 g** | 1,5 |
| A3 | 9 700 × 50 / 1000 = **485 kg** | 3 |
| B1 | 485 × 3,5 % = **16,98 kg/j (~17)** | 2 |
| B2 | 16,98 × 15 = **254,63 kg** → **11 sacs** (10,18 → plafond) | 4 |
| C1 | 485 − 280 = **205 kg** | 1,5 |
| C2 | 250 / 205 = **1,22 → très bonne conduite** | 2 |
| C3 | 140 000 / 205 ≈ **683 FCFA/kg** | 1,5 |
| D | (400 − 50) / 2,5 = **140 j, ~4,5 mois** | 3 |

## Blanc n°3 — Porto-Novo 1 000 m² (04/12, cas à revoir)
Énoncé : 14 000, 800 morts, bio N-15j 500 kg, 15 sacs × 13 000, 80 poissons = 4 000 g, taux 3 %, objectif 450 g à 3 g/j.

| Q | Attendu | Points |
|---|---|---|
| A1 | 14 000 − 800 = **13 200** | 1,5 |
| A2 | 4 000 / 80 = **50 g** | 1,5 |
| A3 | 13 200 × 50 / 1000 = **660 kg** | 3 |
| B1 | 660 × 3 % = **19,8 kg/j** | 2 |
| B2 | 19,8 × 15 = **297 kg** → 297 / 25 = 11,88 → **12 sacs** | 4 |
| C1 | 660 − 500 = **160 kg** | 1,5 |
| C2 | 375 / 160 = **2,34 → à revoir** (suralimentation, pertes, tri ou santé à contrôler ; ration et distribution à ajuster) | 2 |
| C3 | 195 000 / 160 ≈ **1 219 FCFA/kg** | 1,5 |
| D | (450 − 50) / 3 = **133,3 j → ~133–134 j, ~4,5 mois** | 3 |

---

## Utilisation côté admin
1. Ouvrir la soumission (`/admin/submissions/[id]`), comparer chaque réponse au corrigé ci-dessus.
2. Saisir les notes dans `POST /api/admin/submissions/[id]/correct` avec `partScores` : un objet dont les clés sont les `order` des parties de l'examen (ex. `{"1": 18, "2": 20}`) et les valeurs les points attribués. Les notes par partie priment sur les champs legacy `part1Score`/`part2Score`/`part3Score` (évitant tout double comptage) et sont bornées par `ExamPart.points`. Les champs legacy restent acceptés pour les copies historiques.
3. En première correction, toute partie portant des points doit être notée : une note absente est refusée. Une clé inconnue, une note hors barème ou des champs invalides répondent `400` (erreur `VALIDATION`), et non `422`.
4. Notification candidat automatique (texte `MOCK`, lien `/results`), **aucune attestation** (`exam.type MOCK` refusé par `issueExamAttestation`).
5. **Bouton « Publier les notes »** sur la fiche de la copie corrigée : publie la note et le corrigé détaillé (réponses attendues, consignes de notation, feedback des options) **pour ce candidat seulement**, sans modifier `Exam.showResults`. L'action est auditée (`PUBLISH_RESULTS`) et notifie le candidat avec son score. Tant que le bouton n'est pas actionné et que l'examen reste `showResults: false`, `/exams` affiche « Notes masquées » (jamais un `0 %` fabriqué) et `/results/[id]` ne renvoie aucun champ probant. Les `observations` du correcteur restent privées en toutes circonstances.

## Modifier un corrigé
Éditer uniquement ce fichier (jamais le générateur d'attestations) : garder la structure
tableau Q → attendu → points, recalculer avec les formules ci-dessus, dater la modification.
