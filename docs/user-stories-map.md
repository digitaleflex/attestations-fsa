# Cartographie des user stories — Plateforme FSA

Date : 2026-09-25
Périmètre : application publique, espace candidat, back-office, API, modèle Prisma, tests et documentation.

## Méthode

Une user story représente un besoin métier distinct. Les écrans, onglets, boutons, champs et variantes d’un même besoin ne sont pas comptés comme des stories supplémentaires.

Exclusion : worktrees Git, artefacts `.next/`, `Backup/`, `reports/`, `node_modules/` et documents archivés.

Statuts :

- **Implémentée** : page, API, modèle et contrôle cohérents.
- **Partielle** : besoin couvert mais écart fonctionnel ou critère incomplet.
- **Non livrée** : besoin documenté mais absent du code.
- **À confirmer** : décision produit ou design non tranché.

## Acteurs

| Acteur | Rôle |
|---|---|
| Public / visiteur | Découvrir l’offre, s’inscrire, vérifier, candidater |
| Candidat | Utiliser les formations, examens, résultats, attestations et demandes de stage |
| Administrateur | Gérer utilisateurs, catalogue, examens, notes, attestations, stages et support |
| Opérateur | Déployer, sauvegarder, restaurer, surveiller et auditer |
| Super admin | Rôle non implémenté actuellement |

## Synthèse

| Acteur | Stories |
|---|---:|
| Public / visiteur | 18 |
| Candidat | 47 |
| Administrateur | 52 |
| Opérateur | 18 |
| **Total** | **135** |

## Avancement

| Statut | Nombre | Pourcentage |
|---|---:|---:|
| Implémentée | 118 | 87 % |
| Partielle | 11 | 8 % |
| Non livrée | 5 | 4 % |
| À confirmer | 1 | 1 % |
| **Total** | **135** | **100 %** |

## Catalogue par domaine

| Domaine | Stories | État dominant |
|---|---:|---|
| Public et conversion | 18 | Implémenté, sauf QR partiel |
| Compte et authentification | 7 | Implémenté, 2FA à renforcer côté serveur |
| Formations | 5 | Implémenté, détails admin incomplets |
| Inscriptions et éligibilité | 5 | Implémenté après M9 |
| Stages et entreprises | 7 | Partiel, workflow à sécuriser |
| Examens et évaluations | 20 | Partiel, anti-triche et monitoring incomplets |
| Résultats et transcripts | 6 | Transcripts non livrés |
| Attestations et certificats | 17 | Partiel, Ed25519 non implémenté |
| Notifications | 7 | Temps réel et delivery status absents |
| Profil et support | 11 | Support candidat absent |
| Administration | 17 | Plusieurs pages de détail/audit absentes |
| Infrastructure et opérations | 18 | Globalement implémenté, supervision à compléter |

## Écarts prioritaires

### P0 — sécurité et production

1. URL de CV arbitraire et flux utilisateur non sécurisé.
2. Attestation de stage générée pour une demande non acceptée ou en double.
3. Validation des notes, dates et observations d’attestation.
4. Machine à états, audit et validation des statuts admin.
5. Export PII, rétention et suppression des CV.

### P1 — conformité et traçabilité

1. Notifications/email pour les candidats anonymes.
2. Quotas de candidatures séparés et难以 à contourner.
3. Divergences UI/API du module stages.
4. Anti-triche réellement implémentée.
5. Monitoring des examens.

### P2 — produits annoncés mais non livrés

1. Transcripts et relevés officiels.
2. Notifications temps réel.
3. Support candidat.
4. Journal d’audit consultable.
5. Pages de détail et actions groupées.

## Décision sur le super admin

Le modèle actuel ne distingue pas les rôles finer-grain : tous les administrateurs ont les mêmes capacités. Avant de créer un rôle `SUPER_ADMIN`, il faut décider :

- la granularité des permissions ;
- les actions réservées (utilisateurs, paramètres, révocations, exports) ;
- la compatibilité avec les audits existants ;
- la migration des administrateurs actuels.

## Règles de mise à jour

Toute nouvelle story doit avoir :

- un acteur ;
- un besoin métier ;
- un critère d’acceptation testable ;
- une ou plusieurs routes principales ;
- un statut ;
- une issue de suivi si elle n’est pas implémentée.

Les stories non livrées ne doivent pas être présentées comme complètes dans la documentation produit.

# Cartographie des threats et exigences système

## Evil stories — abus et menaces

Une evil story représente une menace distincte et l’exigence de maîtrise correspondante. Les contrôles techniques ne sont pas comptés comme des stories supplémentaires.

| Catégorie | Implémentées | Partielles | À créer | Total |
|---|---:|---:|---:|---:|
| Injection et exécution de code | 3 | 1 | 2 | 6 |
| Contrôle d’accès et élévation | 4 | 0 | 2 | 6 |
| Authentification, session, 2FA | 4 | 3 | 2 | 9 |
| Données et secrets | 3 | 3 | 1 | 6 |
| Fichiers et uploads | 3 | 0 | 1 | 4 |
| Intégrité documents et examens | 6 | 3 | 0 | 9 |
| Surface web etheaders | 3 | 2 | 0 | 5 |
| **Total** | **26** | **12** | **8** | **46** |

### Écarts prioritaires

- **EVIL-DAT-01** : l’API publique de vérification sélectionne et retourne des PII internes (`email`, `birthDate`, `birthPlace`, `gender`, `userId`, `sessionId`).
- **EVIL-AUT-03** : existence d’un secret de session fallback en développement et risque de l’utiliser en production.
- **EVIL-AUT-04** *(traité — 2026-12-04)* : les jokers (`*.vercel.app`, tunnels, LAN) sont désormais réservés au développement ; en production `resolveTrustedOrigins()` n'accepte que des origines exactes en HTTPS (`lib/auth.ts`, `tests/security/trusted-origins.test.ts`).
- **EVIL-INJ-06** : `next/image` autorise des hôtes `**` et `http`, ouvrant un risque SSRF.
- **EVIL-AUT-05** *(traité — 2026-12-04, suite #285)* : Better Auth couvre `/api/auth/*` via `trustedOrigins` ; les autres mutations d’API (`/api/user`, `/api/admin`, …) sont désormais filtrées par `lib/origin-guard.ts` dans `proxy.ts` (403 sur origine hostile, requêtes sans `Origin` autorisées). Aucun jeton anti-CSRF n’existe et il n’y en aura pas — la page cookies reste alignée sur ce dispositif.
- **EVIL-ACC-06** : absence de RBAC et de super admin ; tous les admins ont les mêmes pouvoirs.
- **EVIL-FIL-03** : `/api/upload` n’a pas de rate limit.
- **EVIL-AUT-02** : certains flux auth limitent uniquement par IP, et l’en-tête `x-forwarded-for` doit être fiable.
- **EVIL-DOC-02** : l’émission peut continuer sans `CERT_SEAL_SECRET` au lieu d’être bloquée.
- **EVIL-INJ-02** : `sanitizeHTML` existe mais n’est pas branché sur les champs concernés.

## System stories — exigences techniques

Une system story représente une propriété technique distincte du système.

| Domaine | Implémentées | Partielles | À créer | Total |
|---|---:|---:|---:|---:|
| CI/CD et livraison | 9 | 1 | 0 | 10 |
| Base de données, migrations et concurrence | 8 | 0 | 0 | 8 |
| Disponibilité et résilience | 6 | 1 | 0 | 7 |
| Sauvegarde, R2 et stockage | 8 | 0 | 0 | 8 |
| Observabilité, audit et traçabilité | 8 | 3 | 0 | 11 |
| Qualité, tests et E2E | 6 | 1 | 0 | 7 |
| Sécurité et secrets | 4 | 0 | 1 | 5 |
| Performance et capacité | 2 | 0 | 0 | 2 |
| Accessibilité technique et documentation | 2 | 1 | 0 | 3 |
| **Total** | **53** | **7** | **1** | **61** |

### Écarts prioritaires

- **SYS-REL-02** — **implémentée** : `/api/ready` vérifie PostgreSQL + Redis optionnel (`app/api/ready/route.ts:9-38`, 200/503 `:40-45`), healthchecks Compose basculés dessus (`compose.prod.yml:87-91`, `compose.staging.yml:67-71`). Couverture OPS-02 confirmée (était « à faire » dans `functionalities-inventory.md`).
- **SYS-OBS-04** — **partielle** : purge/rétention livrée côté code (job `lib/jobs/retention-purge.ts`, audit `RETENTION_PURGED`) mais **page `/admin/logs` toujours absente** (vérifié : aucun `app/admin/logs/page.tsx`) et `take: 200` en dur (`app/api/admin/logs/route.ts:25`). Reste la page filtrable/paginée/scrubée (vague 6).
- **SYS-CICD-10** — **partielle (code livré, action humaine restante : exécution à constater)** : job `rollback` dans `.github/workflows/deploy.yml:280-320` (images GHCR taguées par SHA, staging bloque la prod `:176-180`). Couverture OPS-10 confirmée comme partielle.
- **SYS-CICD-11** — **implémentée côté code (actions humaines restantes : secrets R2 + uptime externe)** : `.github/workflows/backup-monitor.yml:12-100` (cron `0 5 * * *`, fraîcheur + versioning R2 + `/api/ready`, alerte issue `backup-alert`), runbook `docs/ops/backup-monitoring.md`. Couverture OPS-11 confirmée : le backup-monitor couvre fraîcheur/versioning/readiness ; **restent** les secrets GitHub R2 (`docs/ops/backup-monitoring.md:15-16`) et le monitor uptime externe (`docs/ops/procedures.md:477`), tous deux `TODO(humain)`.

## Total consolidé

| Ensemble | Implémentées | Partielles | À créer | Total |
|---|---:|---:|---:|---:|
| User stories | 118 | 11 | 6 | 135 |
| Evil stories | 26 | 12 | 8 | 46 |
| System stories | 53 | 7 | 1 | 61 |
| **Total** | **197** | **30** | **16** | **242** |

**Couverture globale claire : 81,4 % implémentée, 12,4 % partielle, 6,6 % à créer.**

## Plan de remédiation et index des issues

Épique maître : [#323 — Plan maître de fermeture des risques FSA](https://github.com/digitaleflex/attestations-fsa/issues/323).

### Vague 0 — preuve, identité et sécurité critique

À traiter avant toute nouvelle feature.

| Issues | Périmètre | Sortie commune |
|---|---|---|
| #264 | CV utilisateur et URLs arbitraires | Aucun CV non contrôlé |
| #265 | Attestations de stage non acceptées/doublons | Une attestation, statut ACCEPTED requis |
| #281 | Whitelist de l’API publique | Aucune PII publique |
| #282 | Secret d’authentification obligatoire | Aucun fallback en production |
| #283 | `trustedOrigins` strictes | Aucune origine tierce de confiance |
| #284 | SSRF `next/image` | Aucune image réseau interne |
| #299 | Suppression des attestations | Soft-delete et révocation |
| #300 | Sceau v2 global | Preuve cohérente avec le PDF |
| #301 | Révocation non destructive | Audit et preuves préservées |
| #302 | PII fictives | Aucun document officiel fictif |
| #303 | Claim-code | Pas de prise de contrôle d’attestation |
| #304 | Statut de compte | Blocage et révocation réels |
| #305 | Domaine/opérateur unique | Continuité institutionnelle |
| #306 | Sauvegarde hors site | RPO/RTO définis et testé |
| #307 | Générateur PDF versionné | Gabarit auditable |

### Vague 1 — parcours, conformité et exploitation

| Issues | Périmètre | Sortie commune |
|---|---|---|
| #255–#260 | Certification, intégrité, PDF, R2 et migration | Cohérence des preuves et des données |
| #266–#272 | Stages, notifications, UI/API, quotas, E2E | Parcours stage fiable et testé |
| #285 | CSRF/documentazione | Contrat sécurité cohérent |
| #286–#290 | RBAC, rate limit, sceau, sanitation, CSP | Sécurité applicative renforcée |
| #291 | RGPD/effacement | Droits utilisateurs exécutables |
| #292–#295 | Readiness, logs, rollback, alertes | Plateforme exploitable |
| #308–#317 | Clé, statuts, rôles, email, légal, analytics, données | Structure durable et mesurable |

### Vague 2 — robustesse et finition

| Issues | Périmètre | Sortie commune |
|---|---|---|
| #273–#280 | Support, audit, transcripts, monitoring, anti-triche, détails, actions groupées, Ed25519 | Fonctionnalités annoncées reality |
| #297–#298 | Documentation et rituel | Documentation alignée sur le code |
| #318–#322 | Sessions, catalogue, quotas, logs, invariants | Robustesse opérationnelle et data quality |

### Règles de dépendance

- #264 dépend de la décision de sécurité upload/CV.
- #265 et #266 dépendent de la matrice de statuts de stage.
- #281 est prerequisite de toute exposition publique de données.
- #288 est prerequisite de la clôture de #258.
- #292 est prerequisite du déploiement piloté.
- #295 dépend des scripts R2 et de la supervision.
- #299–#302 doivent être revues ensemble comme un lot juridique.
- #305–#307 nécessitent une décision de direction/infra avant merge.
- Les issues de génération de code (#316, #318, #319) ne doivent pas être mélangées avec les changements UI.

## Preuve de résolution

Chaque issue close doitPosséder :

1. un commit ou une PR traçable ;
2. tests ciblés passants ;
3. critère de sortie vérifié ;
4. mise à jour de la documentation ;
5. absence de régression CI ;
6. décision explicite si le comportement est volontairement différent.

La cartographie n’est pas terminée tant qu’un angle mort critique n’est pas résolu, documenté ou explicitement accepté par le responsable produit/juridique.


## Angles morts non encore pensés

Audit indépendant postérieur aux cartographies user/evil/system. Ces risques ne sont pas des corrections ponctuelles : ils nécessitent une décision produit, juridique ou d’exploitation.

### P0 — capitaux

- **Document officiel supprimable** : la route DELETE peut supprimer une attestation déjà imprimée ; prévoir soft-delete, motif et registre de révocation.
- **Sceau partiel** : ~~les attestations FORMATION/STAGE ne sont pas protégées par le sceau v2~~ — RÉSOLU : le POST manuel scelle en v2 comme le hub (`app/api/attestations/route.ts:254-285`) ; `proof.valid` ne doit pasclaimed une preuve incomplète.
- **Révocation destructrice** : REVOKE/RETROGRADE doivent être auditées et ne jamais supprimer les sessions ou réponses.
- **Identité fictive** : interdire les valeurs de remplacement (`Candidat Anonyme`, date du jour, lieu inconnu) dans un document officiel.
- **Claim-code** : limiter fortement la force brute et empêcher l’écrasement silencieux du profil du titulaire.
- **Blocage de compte inopérant** : appliquer `BLOCKED/SUSPENDED` et révoquer les sessions actives.
- **Opérateur/domaine unique** : prévoir domaine institutionnel, escalade et continuité des QR.
- **RPO/RTO** : sauvegarde hors site chiffrée et restauration réellement pratiquée.
- **Générateur PDF hors dépôt** : versionner, tester et valider juridiquement le gabarit officiel.

### P1 — structurels

- **Rotation de clé** : versionner et faire tourner `CERT_SEAL_SECRET` sans invalider l’historique.
- **REJECTED vs REVOKED** : distinguer les états publiquement.
- **Rate limiting fail-open** : comportement distribué et fail-closed sur les routes sensibles.
- **Rôles** : source de vérité unique, normalisation et audit des élévations.
- **Emails** : outbox, retry, bounce/webhook et domaine d’envoi contrôlé.
- **Mentions légales** : Pages légales, cookies, transferts hors UE et hébergeur réellement publiés.
- **Funnel** : instrumentation first-party sans PII pour mesurer inscription → attestation.
- **Statistiques publiques** : agréger ou restreindre les compteurs d’exploitation.
- **Numérotation FSA** : remplacer `count + 1` par une séquence transactionnelle.
- **Fuseaux horaires** : définir une référence unique et normaliser dates-only/timestamps.

### P2 — robustesse

- Sessions d’examen abandonnées : expiration automatique et reprise contrôlée.
- Catalogue de formations : empêcher les créations automatiques depuis une saisie d’attestation.
- Purge automatique et quotas de stockage par compte.
- Logs structurés, corrélation et masquage des PII dans les audits.
- Invariants de validation des attestations et champs Zod non persistés.
