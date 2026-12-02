# Résultats et Relevés de Notes

> **État réel (2026-12)** : seule la consultation des résultats est implémentée
> (`GET /api/user/results`). La génération de relevé/transcript PDF **n'existe
> pas** : ni `app/api/user/transcript/route.ts`, ni `TranscriptTemplate`, ni
> `TranscriptDocument`. Les onglets « Relevés » de l'UI sont des placeholders
> sans génération documentaire — aucun conflit possible avec les attestations.
> Décisions produit en attente : #94 (« RETIRER sauf référentiel externe »),
> #275. Ne pas présenter le transcript comme livré.

## Description

Module de consultation des résultats d'examens et de génération des relevés de notes para Académique.

## Fonctionnalités implémentées

### 1. Consultation des résultats

- Liste des examens passés avec score et statut
- Détail des réponses pour chaque examen
- Score global et score par partie

### 2. Relevé de notes (Transcript)

- Document officiel avec toutes les sessions
- Détail des notes par formation/examen
- Génération PDF avec signature

### 3. Statistiques personnelles

- Evolution des scores dans le temps
- Classement par rapport aux autres étudiants
- Taux de réussite global

## Niveau d'avancement

**80%** - En production

## Fichiers clés

- `app/api/user/results/route.ts` - API résultats
- `app/api/user/transcript/route.ts` - API relevé
- `components/TranscriptTemplate.tsx` - Template PDF
- `components/TranscriptDocument.tsx` - Document rendu

## API Endpoints

- `GET /api/user/results` - Liste des résultats
- `GET /api/user/results/[id]` - Détail d'un résultat
- `GET /api/user/transcript` - Génère le relevé
- `GET /api/user/transcript/[sessionId]` - Releve par session

## Suggestions d'amélioration

1. Ajouter un système de délivrance de duplicata
2. Implémenter l'envoi par email du relevé officiel
3. Ajouter un système de vérification en ligne du relevé
