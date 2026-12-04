# Changelog

## [3.1.0] — 2026-12-04 — Parcours examen officiel de bout en bout

Ferme les 13 issues restantes (#425, #471–#482). Gate `pnpm verify` vert
(233 fichiers / 2 425 tests), `pnpm build` OK, suite E2E du cycle questions
ouvertes → correction manuelle verte (base et Redis isolés).

### Candidat
- Accueil : formations et sessions réelles, textes factuels alignés sur la
  règle métier (identité vérifiée requise pour recevoir l'attestation, pas
  pour passer l'épreuve).
- Épreuve : parties `OPEN` rendues sans QCM ni fuite de corrigé ; brouillon
  local + Redis avec révision, restauration déterministe, chrono serveur seul.
- Soumission atomique (session + audit + suppression du brouillon), rejeu
  idempotent après perte réseau, aucune note automatique sur partie ouverte.
- Résultats : moyenne `null` (jamais 0 % fabriqué), barre masquée avant
  publication, motif de verrouillage explicite avec appel à l'action.
- Documents : relevé de notes PDF serveur (police Unicode) + attestation,
  déverrouillés uniquement si identité vérifiée ET résultats publiés ;
  accès journalisés, export RGPD et notifications filtrés.

### Admin
- Correction manuelle par partie (bornes, brouillon/finalisation, audit),
  confirmation avant publication ; publication des notes par copie
  (`resultsPublishedAt`) avec émission de l'attestation si admis et vérifié.
- Suivi des sessions actives et brouillons (fail-closed sans
  `ADMIN_LIVE_DRAFT_VIEWER_IDS`), vérification d'identités avec rattrapage
  d'émission, file de revue dédiée.
- Verrouillage unifié sur toutes les surfaces (liste, dashboard, fiche,
  relevé, export) ; codes FSA jamais dans les notifications.

### Ops
- `pnpm verify` + `pnpm build` verts ; E2E Playwright du cycle complet vertes.
- Rollback CI filtré sur tags applicatifs, runbook et checklist alignés sur
  la prod (`/api/ready` DB + Redis, volumes d'uploads persistés).
- Police Unicode embarquée pour le relevé (noms béninois).

## [Unreleased]

### Sécurité et validation des entrées (zod)
- Ajout de la validation stricte avec zod sur toutes les routes API sensibles :
  - `app/api/signalement/route.ts` (POST)
  - `app/api/formations/route.ts` (POST)
  - `app/api/auth/register/route.ts` (POST)
  - `app/api/auth/login/route.ts` (POST)
  - `app/api/attestations/route.ts` (POST)
  - Correction du type du champ `type` (enum) dans la validation d'attestation
- Correction des messages d'erreur pour un retour utilisateur plus clair

### Gestion des erreurs (frontend)
- Création et intégration d'un composant `ErrorBoundary` global dans `src/components/ui/ErrorBoundary.tsx` et dans le layout principal
- Personnalisation du message d'erreur affiché à l'utilisateur en cas de crash React

### Documentation et qualité
- Ajout d'une structure de documentation complète dans `docs/README.md`
- Ajout de tests unitaires pédagogiques pour la fonction `cn` dans `src/lib/utils.test.ts`
- Correction de la configuration TypeScript pour la compatibilité avec Jest

### Tests automatisés API
- Création du dossier `tests/api/` pour les tests d'API
- Ajout d'un test automatisé pour la route `POST /api/signalement` avec mock de Prisma
- Correction des tests pour matcher les messages de validation zod

### Divers
- Mise à jour et audit des dépendances npm (`npm audit fix`)
- Amélioration de la gestion des erreurs dans les routes API (log côté serveur)

---

> Ce changelog liste les évolutions majeures et correctifs apportés lors de la session d'amélioration continue. 