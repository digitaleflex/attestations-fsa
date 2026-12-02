#!/usr/bin/env bash
# Contrôle de la sauvegarde réellement produite sur le VPS.
#
# Le monitoring GitHub historique vérifiait un export R2 local qui n'existe
# pas sur le runner hébergé, puis échouait tous les jours. Ici, les contrôles
# portent sur les artefacts de production :
#   1. dernière sauvegarde PostgreSQL chiffrée, locale et fraîche ;
#   2. empreinte SHA-256 du dump non chiffré correspondant ;
#   3. dernière copie hors site (B2/rclone) fraîche.
#
# Sortie : 0 = OK, 2 = alerte, 1 = erreur d'exécution.
# Aucun secret n'est imprimé.
set -euo pipefail

BACKUP_ENV_FILE="${BACKUP_ENV_FILE:-$HOME/.config/attestations-fsa/backup.env}"
if [ -f "$BACKUP_ENV_FILE" ]; then
  set -a
  # shellcheck disable=SC1090
  . "$BACKUP_ENV_FILE"
  set +a
fi

BACKUP_DIR="${BACKUP_DIR:-/home/audest/backups/attestation-fsa}"
MAX_AGE_HOURS="${MAX_AGE_HOURS:-30}"
REMOTE="${BACKUP_REMOTE:-}"

[ "$MAX_AGE_HOURS" -gt 0 ] 2>/dev/null || {
  echo "ERROR: MAX_AGE_HOURS doit être > 0" >&2
  exit 1
}

alert() { echo "ALERTE: $*" >&2; exit 2; }

[ -d "$BACKUP_DIR" ] || alert "répertoire de sauvegarde absent: $BACKUP_DIR"

latest_local="$(
  find "$BACKUP_DIR" -maxdepth 1 -type f -name 'db-backup-*.dump.age' \
    -printf '%T@ %p\n' 2>/dev/null | sort -nr | head -n 1 | cut -d' ' -f2-
)"
[ -n "$latest_local" ] || alert "aucune sauvegarde PostgreSQL chiffrée dans $BACKUP_DIR"
[ -s "$latest_local" ] || alert "sauvegarde vide: $latest_local"

age_seconds=$(( $(date +%s) - $(stat -c %Y "$latest_local") ))
if [ "$age_seconds" -gt $((MAX_AGE_HOURS * 3600)) ]; then
  alert "sauvegarde locale trop ancienne ($((age_seconds / 3600)) h > ${MAX_AGE_HOURS} h): $(basename "$latest_local")"
fi
echo "OK: sauvegarde PostgreSQL locale récente ($((age_seconds / 60)) min): $(basename "$latest_local")"

dump_file="${latest_local%.age}"
checksum_file="${dump_file}.sha256"
[ -f "$dump_file" ] || alert "dump non chiffré absent: $(basename "$dump_file")"
[ -f "$checksum_file" ] || alert "empreinte SHA-256 absente: $(basename "$checksum_file")"
if ! (cd "$BACKUP_DIR" && sha256sum --check "$(basename "$checksum_file")" >/dev/null 2>&1); then
  alert "empreinte SHA-256 invalide pour $(basename "$dump_file")"
fi
echo "OK: empreinte SHA-256 vérifiée: $(basename "$dump_file")"

[ -n "$REMOTE" ] || alert "BACKUP_REMOTE absent : aucune copie hors site configurée"
command -v rclone >/dev/null 2>&1 || alert "rclone introuvable : copie hors site non vérifiable"

remote_listing="$(rclone lsl "$REMOTE" --max-depth 1 2>&1)" || {
  echo "ALERTE: impossible de lire la destination hors site ($REMOTE)" >&2
  exit 2
}
latest_remote="$(
  printf '%s\n' "$remote_listing" |
    awk '$4 ~ /^db-backup-.*\.dump\.age$/ { print $2 " " $3 " " $4 }' |
    sort -k1,1 -k2,2 | tail -n 1
)"
[ -n "$latest_remote" ] || alert "aucune sauvegarde PostgreSQL chiffrée sur $REMOTE"

remote_epoch="$(date -u -d "$(printf '%s' "$latest_remote" | awk '{print $1 " " $2}')" +%s 2>/dev/null)" || {
  alert "date de sauvegarde hors site illisible: $latest_remote"
}
remote_age=$(( $(date +%s) - remote_epoch ))
if [ "$remote_age" -gt $((MAX_AGE_HOURS * 3600)) ]; then
  alert "sauvegarde hors site trop ancienne ($((remote_age / 3600)) h > ${MAX_AGE_HOURS} h): $(printf '%s' "$latest_remote" | awk '{print $3}')"
fi
echo "OK: sauvegarde hors site récente ($((remote_age / 60)) min): $(printf '%s' "$latest_remote" | awk '{print $3}')"
