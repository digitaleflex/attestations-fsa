# Consultation des résultats (relevé de notes non livré)

> **État réel (décembre 2026, décision D5) :** la consultation des résultats est
> livrée ; le relevé de notes (transcript) **n'est pas livré**. Aucun PDF de relevé
> n'est produit et aucun endpoint de génération de relevé n'existe. Les onglets
> « relevé » qui étaient des placeholders ont été retirés de l'interface
> candidat. Ne pas présenter le transcript comme livré, ne pas annoncer de route
> de génération : si la FSA décide ensuite de livrer un vrai relevé scellé, ce
> document sera à réécrire à ce moment-là.

## Description

Module de consultation des résultats d'examens du candidat : liste des sessions,
détail d'une session et statistiques personnelles.

## Fonctionnalités implémentées

### 1. Consultation des résultats

- Liste des sessions d'examen avec score et statut
- Détail d'une session : scores par partie (`partScores`), score final, seuil de
  réussite et statut
- Les notes ne sont visibles que pour une session corrigée dont l'examen autorise
  l'affichage des résultats (`showResults`) ; dans le cas contraire elles sont
  masquées, sans délai de publication promis

### 2. Relevé de notes (transcript) — non livré

- Aucun document, aucun PDF et aucune API de relevé n'existent
- Les anciens onglets placeholders ont été retirés ; les mentions de relevé dans
  les écrans candidat ont été supprimées (décision D5)
- L'export RGPD du profil contient les notes et réponses brutes : ce n'est pas un
  relevé officiel et il ne doit pas être présenté comme tel

### 3. Statistiques personnelles

- Nombre total d'examens et nombre d'examens corrigés
- Nombre de réussites et d'échecs, sessions en attente de correction
- Score moyen et meilleur score, calculés uniquement sur les examens dont les
  notes sont affichables
- Aucun classement entre candidats n'est implémenté

## Niveau d'avancement

Consultation des résultats : livrée. Relevé de notes : non livré (décision D5).

## Fichiers clés

- `app/api/user/results/route.ts` — liste des résultats et statistiques
- `app/api/user/results/[id]/route.ts` — détail d'une session
- `app/api/user/exams/route.ts` — examens et sessions du candidat

## API Endpoints

- `GET /api/user/results` — liste des résultats
- `GET /api/user/results/[id]` — détail d'un résultat
- `GET /api/user/exams` — examens et sessions du candidat

## Suggestions d'amélioration

1. Documenter explicitement la règle de publication des notes par épreuve
2. Préciser le parcours de contestation en cas d'erreur technique avérée
3. Arbitrer, si besoin, la création d'un véritable relevé scellé avant toute
   nouvelle mention dans l'interface ou la documentation
