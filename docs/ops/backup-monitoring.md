# Monitoring des sauvegardes PostgreSQL et de la readiness (#295)

> **Ancrage** : chaque commande citée provient d'un fichier réel du dépôt
> (`fichier:ligne`). Ce qui n'existe pas est marqué `TODO(humain)`.

## 1. Owner et fréquence

| Champ | Valeur |
|---|---|
| Owner (rôle, pas une personne) | Responsable sauvegardes — astreinte N2 (infra/VPS) |
| Fréquence | Quotidien, 05:00 UTC (~06:00 Africa/Porto-Novo) |
| Ordonnanceur | `.github/workflows/backup-monitor.yml` (`on: schedule:` cron + `workflow_dispatch` manuel) |
| Canal d'alerte | Issue GitHub label `backup-alert` (créée une fois, commentée ensuite tant qu'elle reste ouverte) |

Le contrôle s'exécute **sur le VPS via SSH** avec les secrets déjà utilisés par
le déploiement (`VPS_HOST`, `VPS_USER`, `VPS_SSH_KEY`, `VPS_PORT`). Un runner
GitHub hébergé ne peut pas voir `/home/audest/backups` : le workflow historique
échouait donc tous les jours. La configuration hors site est lue dans
`~/.config/attestations-fsa/backup.env` (remote rclone, clé age).

## 2. Ce que le workflow contrôle

1. `scripts/check-vps-backups.sh` — cherche la dernière sauvegarde PostgreSQL
   chiffrée `db-backup-*.dump.age` dans `/home/audest/backups/attestation-fsa`
   et vérifie qu'elle a moins de `MAX_AGE_HOURS` (défaut 30 h), qu'elle n'est
   pas vide et que l'empreinte SHA-256 du dump correspondant est valide.
2. Le même script interroge la destination hors site avec `rclone lsl` et
   exige une sauvegarde `db-backup-*.dump.age` de moins de 30 h. Une copie
   locale fraîche sans copie hors site est donc une alerte.
3. Readiness prod : `curl -f https://attestations.fermestandre.com/api/ready`
   (domaine : `TRAEFIK_HOST` / `NEXT_PUBLIC_APP_URL` de la config prod).
   La route renvoie 200 si `SELECT 1` passe, 503 sinon (`app/api/ready/route.ts`).

Les scripts R2 historiques (`check-r2-backup-freshness.sh`,
`check-r2-versioning.sh`) restent disponibles pour une exploitation manuelle
avec les credentials R2, mais ne sont plus le contrôle quotidien : aucun
export R2 local n'est produit par le cron de production. Les sauvegardes
quotidiennes réelles sont les dumps PostgreSQL et les archives d'uploads de
`scripts/vps-pre-deploy-backup.sh`.

## 3. Conduite en cas d'alerte (runbook)

1. **Lire l'issue `backup-alert`** et ouvrir le run en échec
   (`Actions > Backup monitor`) pour identifier l'étape fautive.
2. **Rejouer le contrôle sur le VPS** :
   ```bash
   cd /home/audest/attestations-fsa
   BACKUP_ENV_FILE=$HOME/.config/attestations-fsa/backup.env \
   BACKUP_DIR=/home/audest/backups/attestation-fsa \
     bash scripts/check-vps-backups.sh
   ```
   Consulter ensuite le journal du cron de sauvegarde :
   `tail -100 /home/audest/logs/attestations-fsa-backup.log`.
3. **Vérifier `/api/ready`** :
   ```bash
   curl -f https://attestations.fermestandre.com/api/ready
   ```
   En cas de 503 persistant, basculer sur
   `docs/ops/runbook-incident.md` (triage P0/P1).
4. **Restaurer depuis un export R2** (jamais d'écriture implicite :
   `scripts/r2-restore.sh:42-46`, simulation par défaut) :
   ```bash
   R2_SOURCE_DIR=<export> R2_BUCKET=<bucket> bash scripts/r2-restore.sh   # dry-run
   R2_SOURCE_DIR=<export> R2_BUCKET=<bucket> APPLY=true bash scripts/r2-restore.sh  # après relecture
   ```
   Objets `manifest.json` / `r2-export-*.manifest.json` exclus d'office
   (`scripts/r2-restore.sh:24`).
5. **Vérifier la restaurabilité sur base isolée** (ne restaure rien,
   produit un plan vers `fsa_restore_*`) :
   ```bash
   pnpm exec ts-node --project tsconfig.seed.json scripts/verify-backup-restore.ts \
     --manifest reports/backup-manifest.json \
     --dir /home/audest/backups/attestation-fsa/<date> \
     --host localhost --database fsa_restore_<date> \
     --plan reports/restore-plan.json
   ```
   Procédure complète : `docs/ops/fsa-reference-and-restore.md`
   (export de référence, manifeste, comparaison d'empreintes avant/après).
6. **Clore** : commenter l'issue `backup-alert` (cause + remède) puis la fermer.
   Tant qu'elle reste ouverte, les runs suivants commentent au lieu de
   rouvrir (anti-spam).

## 4. Exercice de restauration — à passer réellement

> Un plan de restauration peut être parfait et le backup inutilisable : dump
> tronqué, index corrompu, données à moitié revenues. Tant que personne n'a
> restauré **pour de vrai**, le filet de sécurité est une hypothèse, pas un
> fait.

```bash
pnpm drill:restore
```

`scripts/restore-drill.sh` monte un PostgreSQL jetable, y crée le **schéma
réel** de l'application, injecte 1 500 lignes de contrôle, fait un `pg_dump`,
restaure réellement, puis **compare table par table** (nombre de lignes ET
empreinte md5 du contenu des utilisateurs). Aucune donnée réelle n'est
requisée et la production n'est jamais touchée.

Le script se termine par un **cas négatif** : il tronque volontairement un
dump et vérifie que `pg_restore` le refuse. Un test de restauration qui ne
sait pas détecter la corruption ne prouve rien.

Durée : ~30 s. À passer **avant toute mise en production**, puis à_INTERVALLE
régulier (recommandation : à chaque changement de schéma, donc à chaque
migration).

Sortie attendue : `EXERCICE COMPLET — restauration fidèle ET corruption
détectée.`

> `scripts/verify-backup-restore.ts` reste le pendant « sans risque » : il
> produit un plan vers une base `fsa_restore_*` et n'exécute rien. L'exercice
> ci-dessus va plus loin mais reste confiné à une base qu'il crée et supprime.

## 5. Uptime externe recommandé

Le workflow GitHub ne remplace pas une sonde externe (fréquence, réseau
indépendant). `TODO(humain)` — créer le compte et le monitor côté humain :

- **Better Stack** (recommandé) ou **UptimeRobot** : monitor HTTPS
  `GET https://attestations.fermestandre.com/api/ready`, intervalle 1–5 min,
  alerte sur 503 / timeout / certificat. Fenêtre : 24/7.
- L'uptime externe surveille la **disponibilité** ; le workflow GitHub
  surveille la **récupérabilité** (fraîcheur + versioning R2). Les deux sont
  complémentaires.
