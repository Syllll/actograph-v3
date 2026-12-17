#!/usr/bin/env bash
# Executed on the host from a release directory. No production defaults.
set -euo pipefail
umask 077
cd "$(dirname "$0")/../.."
source scripts/release-tag.sh
parse_release_tag "${1:?expected a web tag}"
[[ "$RELEASE_WEB" = true ]] || exit 1
channel=$RELEASE_CANAL
base="$HOME/actograph-web/$channel"
[[ -r "$base/server.env" ]] || { echo "Missing $base/server.env" >&2; exit 1; }
# Trusted shell configuration owned by the operator, outside the checkout.
set -a
source "$base/server.env"
set +a
export COMPOSE_PROJECT_NAME="actograph-web-$channel"
export WEB_VERSION="$RELEASE_VERSION" WEB_ENV_FILE=/dev/null
: "${WEB_PORT:?}" "${WEB_API_PORT:?}" "${WEB_BACKUP_DEST:?}" "${WEB_BACKUP_RECIPIENT:?}"
: "${WEB_PRIVACY_NOTICE_FR:?}" "${WEB_PRIVACY_NOTICE_EN:?}" "${WEB_PRIVACY_CONTACT:?}"
: "${WEB_INACTIVE_ACCOUNT_RETENTION_DAYS:?}" "${JWT_SECRET:?}"
[[ "${WEB_CHANNEL:?}" = "$channel" && ${#JWT_SECRET} -ge 32 ]]
[[ "$WEB_INACTIVE_ACCOUNT_RETENTION_DAYS" =~ ^[1-9][0-9]*$ ]]
[[ -f "$WEB_BACKUP_DEST/.actograph-backups" ]]
[[ "$WEB_ORIGIN" =~ ^https://[a-z0-9.-]+$ && "$SITE_API_URL" == https://* && "$SITE_URL" == https://* ]]
[[ "${ACTOGRAPH_SITE_API_URL:?}" == https://* ]]
[[ "$WEB_PORT" =~ ^[0-9]{4,5}$ && "$WEB_API_PORT" =~ ^[0-9]{4,5}$ && "$WEB_PORT" != "$WEB_API_PORT" ]]
if [[ "$channel" = prod ]]; then
    [[ "$WEB_ORIGIN" = https://v3.actograph.io ]]
else
    [[ "$WEB_ORIGIN" != https://v3.actograph.io && "$WEB_ORIGIN" != *. ]]
fi
exec 9>"$base/deploy.lock"
flock -n 9 || { echo 'Another operation is in progress' >&2; exit 1; }
compose=(docker compose --env-file /dev/null -p "$COMPOSE_PROJECT_NAME" -f docker/web/docker-compose.yml)
case "${2:-deploy}" in
  config) "${compose[@]}" config --quiet; exit 0 ;;
  backup) exec bash scripts/web/backup-sqlite.sh ;;
  deploy) ;;
  *) exit 2 ;;
esac
"${compose[@]}" config --quiet
"${compose[@]}" build
if [[ -n $("${compose[@]}" ps -q actograph-web-api) ]]; then
    bash scripts/web/backup-sqlite.sh
elif [[ -e "$base/current" || ! -f "$base/allow-first-start" ]] ||
     docker volume inspect "${COMPOSE_PROJECT_NAME}_sqlite" >/dev/null 2>&1; then
    echo 'Restore a healthy API before updating, or authorize an empty first start.' >&2
    exit 1
fi
"${compose[@]}" up -d --wait --no-deps actograph-web-api
"${compose[@]}" up -d --wait --no-deps actograph-web-front
curl --fail --silent --show-error --max-time 10 "http://127.0.0.1:$WEB_PORT/" >/dev/null
[[ $(curl -fsS --max-time 10 "http://127.0.0.1:$WEB_PORT/api/security/say-hi") = hi ]]
ln -sfn "$PWD" "$base/current.next"
mv -Tf "$base/current.next" "$base/current"
echo "$1" > "$base/current-tag"
echo "Local HTTP checks passed for $1"
