# Changelog

## [3.3.0] — 2026-12-06 — Fin d'épreuve fiable et notifications automatiques

Gate CI vert (tsc, eslint, 2470 tests unitaires, garde migrations),
déployé et vérifié en production (health 200, migration `expiresAt` appliquée,
crons `exam-cron` / `exam-expire-cron` relancés).

### Expiration et temps restant
- `POST /api/exams/[id]/start` lit le temps restant depuis `expiresAt`
  (repli historique `startedAt + duration`) : les prolongations admin sont
  enfin effectives côté candidat ; `expiresAt` exposé dans la réponse.
- Le cron `POST /api/internal/exams/expire` notifie le candidat à la bascule
  (`GENERAL` in-app + mail si configuré), sans bloquer l'expiration.
- `pending-counts` ajoute `sessionsOverdue` (ouvertes après `expiresAt` +
  grâce) avec badge sur « Sessions actives » ; la liste admin les affiche
  déjà comme « Expirées ».
- Migration `20261206_backfill_expires_at` : `expiresAt` recalculé pour les
  sessions ouvertes historiques (durée > 0) ; seules les `GRADED` gardent
  `NULL` (voulu).

### Notifications automatiques (fini le manuel)
- Accusé de réception systématique à chaque soumission (« Copie bien reçue »,
  in-app + mail), avec rappel pièce d'identité si non vérifiée (`OFFICIAL`).
- Rappel pièce d'identité dès la reprise d'épreuve (`identityReminder`).
- Alerte candidat à 10 minutes sur obligatoires manquantes ; échec
  d'auto-soumission explicite (délai dépassé vs incomplet).

### Correction et délibération
- `POST /api/admin/exams/[id]/publish-results` : publication groupée par
  examen (audit, notifs, mails, rattrapage attestations), idempotente.
- Bouton « Publier la délibération » sur la page Copies (filtre examen
  exigé) + bandeau copies en attente depuis plus de 24h.

## [3.2.0] — 2026-12-05 — Espace candidat mobile-first, code FSA et lectures serveur bornées

Ferme #485, #489, #492, #493 (et #487, supersédée par #494). Gate CI vert
(tsc, eslint, unit + ratchet, E2E), spec anti-débordement 6 pages × 5
viewports 30/30, parcours examen UI vert (démarrer → QCM → soumettre →
résultat), déployé et vérifié en production (health 200).

### Candidat — mobile-first (#485, PR #488, #491, #494)
- Correctifs anti-débordement structurels, sans masquage : `main` en
  `min-w-0`, suppression du double padding, bouton code du stepper en
  `text-xs`, carte d'examen programmé en colonne unique, CTA multi-ligne,
  rangée stages empilée, libellés longs sur plusieurs lignes.
- Stages : action primaire unique « Déposer une candidature », filtres
  repliables, candidatures en liste lisible, dialogue utilisable à 320 px.
- Vérification d'identité migrée vers les tokens `app-*` ; ombres
  décoratives retirées des primitives partagées.
- Nouveau garde-fou E2E `candidate-overflow` : 6 pages × 320/360/375/390/430
  avec rapport des éléments responsables et captures plein écran.

### Code FSA (#492, PR #495)
- Fini le « Code FSA · Disponible » sans code : étape bloquée avec motif
  explicite (« Vérifiez votre e-mail » / « Attribution en cours »).
- Bloc « Mon code FSA » dédié, seule occurrence des actions Afficher/Copier
  (révélation auditée, `no-store`, jamais dans les payloads généraux).
- Seed E2E : attribution idempotente du code (les créations directes
  contournaient les hooks, comme en production avant backfill).

### Tableau de bord (#493, PR #497)
- Ordre mobile : en-tête, code FSA, **prochaine action unique** (reprendre >
  commencer > session annoncée > démarche prioritaire > tout est à jour),
  1 à 3 démarches compactes + détail repliable, parcours résumé + détail à
  la demande (refus/blocage toujours visibles), activité récente (dernier
  résultat, dernier document, ≤ 2 notifications), formation compacte.
- Desktop en 2 colonnes avec la même hiérarchie ; liens détail
  résultat/document conservés (aucun lien sur document verrouillé).

### Performance des lectures candidat (#489, PR #496, #498)
- Colonne `answers` exclue des listes (extraction ciblée `_customBareme` et
  `_partScores`) ; pages bornées côté serveur (25 par défaut) avec curseur
  stable et `nextCursor` ; stats globales exactes calculées en SQL (moyenne
  `null` préservée, jamais de 0 % fabriqué).
- Mapping attestations O(A+S) au lieu de O(A×S), lectures parallélisées,
  `Cache-Control: private, no-store` sur les réponses privées, invalidation
  `revalidateTag("formations")` après mutation réussie, polling de la
  cloche à 60 s avec pause hors onglet, chargement des sessions programmées
  différé sans épreuve ouverte.
- « Afficher plus » sur résultats, stages et examens (compteur N sur M).
- Mesuré (dev, base E2E) : sonde de 1 Mo d'`answers` → 1 694 o transférés
  sur `/api/user/exams` ; agrégations en index-only scan.
- Non fait (décisions séparées, documentées dans #489) : RSC/PPR et sortie
  de `force-dynamic`, pager UI attestations/examens au-delà du contrat,
  bench de charge en recette (jamais en production).

### Docs
- `docs/design/candidate-mobile-first-ux.md` : spec sans captures pour #485,
  référencée depuis `CLAUDE.md`.
- `docs/performance/2026-12-04-audit.md` : audit statique initial #489.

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
