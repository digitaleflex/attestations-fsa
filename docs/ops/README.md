# Opérations — FSA Attestations

Runbooks, procédures et checklists d'exploitation. Issue [#152] (EPIC #148, M8).

> **Ancrage** : chaque commande citée dans ce dossier provient d'un fichier réel du dépôt,
> référencé sous la forme `fichier:ligne`. Ce qui n'existe pas dans le code est marqué
> `TODO(humain)` — jamais inventé.

---

## Par où commencer

| Situation | Aller à |
|---|---|
| **C'est en panne, MAINTENANT** | [`runbook-incident.md`](runbook-incident.md) — triage P0/P1 en tête de document |
| Je dois déployer / redéployer | [`procedures.md`](procedures.md) § Déploiement |
| Je veux appliquer une migration | [`procedures.md`](procedures.md) § Déploiement — sauvegarde automatique avant `migrate deploy` ; pas de staging, la CI (tests + E2E) est la seule barrière |
| Je dois comprendre le rollback | [`procedures.md`](procedures.md) § Rollback — le workflow `deploy.yml` revient seul à l'image précédente si la production n'est pas saine |
| Le dernier deploy a cassé quelque chose | [`procedures.md`](procedures.md) § Rollback |
| Je dois couper le service (maintenance) | [`procedures.md`](procedures.md) § Maintenance / dégradation |
| Un secret a fuité / doute de fuite | [`runbook-incident.md`](runbook-incident.md) § Incident 3, puis [`procedures.md`](procedures.md) § Rotation de secrets |
| Je prépare une mise en production | [`checklist-mise-en-production.md`](checklist-mise-en-production.md) |
| Je ne sais pas si les backups sont récupérables | [`procedures.md`](procedures.md) § Sauvegarde et restauration + exercice à blanc (TODO non coché) |

---

## Faits d'exploitation à connaître (vérifiés dans le code)

1. **Tout merge sur `main` déploie en production.**
   `.github/workflows/deploy.yml:3-7` : le workflow se déclenche sur `push` vers `main`
   (et `master`) et sur `workflow_dispatch` (déclenchement manuel, entrée `skip_db`).
   Il n'y a **pas** de validation manuelle intermédiaire dans le workflow.
   ⇒ Un merge = un déploiement. La checklist de mise en production se lit **avant** le merge,
   pas après.

2. **Le healthcheck Docker sonde `/api/ready`.**
   `compose.prod.yml` (service `fsa-app`, `healthcheck.test`) :
   `wget --spider http://127.0.0.1:3000/api/ready`.
   `/api/health` reste un liveness probe sans dépendance, mais il n'est plus utilisé
   par le healthcheck ni par la sonde de déploiement.

3. **`/api/ready` = sonde DB + Redis.**
   `app/api/ready/route.ts` : `200 {status:"ready"}` seulement si `SELECT 1` passe
   **et** si Redis répond (client Upstash ou `PING` sur le client natif `fsa-redis`,
   utilisé en production). Sinon `503 {status:"degraded"}` avec le détail par
   composant. C'est le signal à utiliser pour diagnostic et pour le smoke test
   de rollback (`deploy.yml`).

4. **L'app refuse de démarrer en production sans secret d'authentification.**
   `lib/auth.ts:29-34` : si `BETTER_AUTH_SECRET` (ou `AUTH_SECRET`) est absent avec
   `NODE_ENV=production`, une exception est levée au chargement du module.
   `lib/email-health.ts:41-50` : si `RESEND_API_KEY` est absent en production, l'envoi d'email
   lève une erreur (fail-fast à l'usage, pas au démarrage).

5. **Sauvegarde automatique avant chaque migration.**
   `deploy.yml:56-59` : `scripts/vps-pre-deploy-backup.sh` s'exécute **avant**
   `prisma migrate deploy`, avec `BACKUP_DIR=/home/audest/backups/attestation-fsa`.
   Rétention locale : 10 dumps (`vps-pre-deploy-backup.sh:30`), format custom `pg_dump -Fc`
   (`vps-pre-deploy-backup.sh:48`), checksum sha256 (`vps-pre-deploy-backup.sh:58`).

6. **Chaque déploiement récupère une image GHCR puis `up -d --wait`**
   (`deploy.yml`, étape « Deploying app from GHCR image ») : il n'y a plus de
   `down` ni de `up --build` sur le VPS. L'interruption reste courte (recréation
   du conteneur) et le `--wait` ne rend la main que lorsque `/api/ready` répond 200.
   Si la prod n'est pas saine, le job `rollback` (même workflow) revient à une
   image applicative précédente (tag SHA 7 caractères, vérifiée puis smokée).

7. **Les uploads sont persistés dans deux volumes dédiés.**
   `app/api/upload/route.ts:7` (`public/uploads`) et
   `app/api/admin/submissions/[id]/scans/route.ts:116` (`private/uploads/scans`).
   `compose.prod.yml` monte `fsa-uploads-public:/app/public/uploads` et
   `fsa-uploads-private:/app/private/uploads` sur `fsa-app` (à côté du volume PostgreSQL
   `fsa-postgres-prod-data`). Les fichiers survivent donc au redéploiement et sont
   sauvegardés par `scripts/vps-pre-deploy-backup.sh` (archives `uploads-*.tar.gz`).
   Voir runbook Incident 6 pour la procédure de restauration.

8. **Référence de nommage des variables d'environnement : `.env.example`.**
   Les fichiers `.env.*` réels sont git-ignorés (`.gitignore:33-35`) et un workflow
   bloque tout dépôt de `.env` non autorisé (`env-guard.yml` → `scripts/check-env-files.sh`).
   Sur le VPS, la config live est `.env.production` (chargée par `deploy.yml` via
   `--env-file .env.production`, ex. `deploy.yml:45`).

---

## Écarts connus entre l'issue et le code (à trancher par un humain)

L'issue #152 et le brief EPIC #148 mentionnent deux prérequis qui **n'existent pas dans ce
checkout** (branche `issue-152-runbook`, créée depuis `origin/main`) :

| Affirmation du brief | Constat dans le code |
|---|---|
| `/api/ready` renvoie 503 si `CERT_SEAL_SECRET` est absent en production | `app/api/ready/route.ts` ne teste que `SELECT 1`. Grep `CERT_SEAL_SECRET` et `CERT_SEAL` : **0 résultat** dans tout le dépôt. |
| `S3_BUCKET` + clés S3/R2 requis, driver de stockage local refusé en production | Grep `S3_BUCKET`, `S3_` : **0 résultat** de code. Les uploads vont sur disque local (fait 7 ci-dessus). |

`TODO(humain)` : ces deux mécanismes existent-ils dans une branche/PR non mergée (EPIC #148) ?
Si oui, mettre à jour ce document à l'merge et cocher les cases correspondantes de la checklist.
En attendant, ne **pas** les traiter comme des prérequis de déploiement bloquants.

---

## Écarts internes au dépôt repérés à la lecture

- **Deux chemins d'application différents sur le VPS** : la CI déploie dans
  `/home/audest/attestations-fsa` (`deploy.yml:36`), alors que le script local
  `deploy-to-vps.sh` utilise par défaut `/home/audest/attestation-fsa` (singulier,
  `deploy-to-vps.sh:37`, variable `VPS_APP_DIR`). Les deux scripts coexistent donc peut-être
  avec deux répertoires réels sur le VPS.
  `TODO(humain)` : confirmer le répertoire réel (`ls /home/audest/` sur le VPS) et harmoniser.
- **Domaine de production ambigu** : le label Traefik par défaut est `hashcode.cloud`
  (`compose.prod.yml:28`, variable `TRAEFIK_HOST`), alors que `lib/auth.ts:66` liste
  `fsa.eurin.tech` en origine de confiance.
  `TODO(humain)` : quel est le hostname public réel ? Le consigner ici.

---

## Astreinte et contacts

**Aucun contact, numéro, ni horaire d'astreinte n'existe dans le dépôt** (vérifié par lecture
des workflows, scripts et docs). Toute information de ce type dans un runbook doit être vérifiée
par un humain.

`TODO(humain)` — compléter le tableau suivant et le lien d'escalade de chaque incident :

| Rôle | Qui | Comment joindre | Disponibilités |
|---|---|---|---|
| Astreinte N1 (application) | TODO(humain): nom/pseudo | TODO(humain): canal (email ? Slack ? téléphone ?) | TODO(humain): horaires |
| Astreinte N2 (infra/VPS) | TODO(humain) | TODO(humain) | TODO(humain) |
| Responsable GitHub org (secrets, workflows) | TODO(humain) | TODO(humain) | TODO(humain) |
| Contact support VPS (hébergeur) | TODO(humain): lequel ? accès root de secours ? | TODO(humain) | TODO(humain) |
| Propriétaire du compte Resend (email) | TODO(humain) | TODO(humain) | TODO(humain) |
| Propriétaire du compte Upstash (Redis/rate-limit) | TODO(humain) | TODO(humain) | TODO(humain) |
| Propriétaire du domaine + DNS (SPF/DKIM, certs) | TODO(humain) | TODO(humain) | TODO(humain) |
| Décideur « couper le service / restaurer une backup » | TODO(humain) | TODO(humain) | TODO(humain) |

---

(*Issue #152 — EPIC #148 — milestone M8 « Prérequis production »*)
