#!/usr/bin/env bash
# =================================================================
# Envoi / rappel du code FSA personnel (cron FSA)
# =================================================================
# Appelle POST /api/internal/fsa-code-reminders avec le secret CRON_SECRET.
# La route est idempotente et applique elle-même l'écart minimal entre deux
# rappels (70 h) : l'appeler tous les jours donne ~2 rappels par semaine
# (au plus 6 par candidat), et un double déclenchement n'envoie rien en double.
#
# Usage :
#   CRON_SECRET=xxx APP_URL=https://exemple.com ./scripts/cron-fsa-code-reminders.sh
#   DRY_RUN=true  CRON_SECRET=xxx ./scripts/cron-fsa-code-reminders.sh   # compte, n'envoie rien
#
# Entrée crontab (tous les jours à 9 h) :
#   0 9 * * * CRON_SECRET=xxx APP_URL=https://exemple.com \
#     /chemin/vers/attestations-fsa/scripts/cron-fsa-code-reminders.sh \
#     >> /var/log/fsa-cron-code-reminders.log 2>&1
# =================================================================
set -euo pipefail

APP_URL="${APP_URL:-http://127.0.0.1:3000}"
ENDPOINT="${APP_URL%/}/api/internal/fsa-code-reminders"
if [ "${DRY_RUN:-false}" = "true" ]; then ENDPOINT="${ENDPOINT}?dryRun=true"; fi
TIMEOUT="${CRON_TIMEOUT:-60}"

if [ -z "${CRON_SECRET:-}" ]; then
  echo "$(date -Is) [ERROR] CRON_SECRET absent — appel annulé" >&2
  exit 1
fi

# Le secret ne doit jamais apparaître dans les logs.
response="$(
  curl --silent --show-error --fail-with-body \
    --max-time "$TIMEOUT" \
    --request POST \
    --header "Authorization: Bearer ${CRON_SECRET}" \
    --header "Content-Type: application/json" \
    --header "Accept: application/json" \
    --data '{}' \
    "$ENDPOINT" 2>&1
)" || { echo "$(date -Is) [ERROR] échec de l'appel : ${response}" >&2; exit 1; }

echo "$(date -Is) [OK] ${response}"
