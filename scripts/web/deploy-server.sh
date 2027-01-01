#!/usr/bin/env bash
# Executed on the host from a release directory. No production defaults.
set -euo pipefail
umask 077
cd "$(dirname "$0")/../.."
source scripts/release-tag.sh
source scripts/web/postgres-common.sh
parse_release_tag "${1:?expected a web tag}"
[[ "$RELEASE_WEB" = true ]] || exit 1
channel=$RELEASE_WEB_CHANNEL
base="$HOME/actograph-web/$channel"
check_private_file "$base/server.env" || { echo "Missing or non-private configuration at $base/server.env" >&2; exit 1; }
# Trusted shell configuration owned by the operator, outside the checkout.
set -a
source "$base/server.env"
set +a
export COMPOSE_PROJECT_NAME="actograph-web-$channel"
export WEB_VERSION="$RELEASE_VERSION" WEB_ENV_FILE=/dev/null
default_volume="${COMPOSE_PROJECT_NAME}_postgres18-data"
legacy_volume="${COMPOSE_PROJECT_NAME}_postgres-data"
export WEB_PG_VOLUME=${WEB_PG_VOLUME:-$default_volume}
export DB_POOL_SIZE=${DB_POOL_SIZE:-10}
: "${DB_PASSWORD_FILE:?}" "${POSTGRES_ADMIN_PASSWORD_FILE:?}"
check_postgres_secrets
[[ $(realpath -- "$DB_PASSWORD_FILE") != "$PWD/"* && $(realpath -- "$POSTGRES_ADMIN_PASSWORD_FILE") != "$PWD/"* ]] || {
    echo 'Keep PostgreSQL password files outside the release directory' >&2
    exit 1
}
[[ "$DB_POOL_SIZE" =~ ^([1-9]|[1-4][0-9]|50)$ ]]
[[ "$WEB_PG_VOLUME" = "$default_volume" || "$WEB_PG_VOLUME" =~ ^actograph-recovery-[a-zA-Z0-9-]+$ ]]
: "${WEB_PORT:?}" "${WEB_API_PORT:?}" "${WEB_BACKUP_DEST:?}" "${WEB_BACKUP_RECIPIENT:?}"
: "${WEB_PRIVACY_NOTICE_FR:?}" "${WEB_PRIVACY_NOTICE_EN:?}" "${WEB_PRIVACY_CONTACT:?}"
: "${WEB_INACTIVE_ACCOUNT_RETENTION_DAYS:?}" "${JWT_SECRET:?}"
[[ "${WEB_CHANNEL:?}" = "$channel" && ${#JWT_SECRET} -ge 32 ]]
# 0 : aucun compte supprimé automatiquement. Le choix doit être écrit.
[[ "$WEB_INACTIVE_ACCOUNT_RETENTION_DAYS" =~ ^(0|[1-9][0-9]*)$ ]]
[[ -f "$WEB_BACKUP_DEST/.actograph-backups" ]]
[[ "$WEB_ORIGIN" =~ ^https://[a-z0-9.-]+$ && "$SITE_API_URL" == https://* && "$SITE_URL" == https://* ]]
[[ "${ACTOGRAPH_SITE_API_URL:?}" == https://* ]]
[[ -z "${MCP_PUBLIC_URL:-}" || "$MCP_PUBLIC_URL" = "$WEB_ORIGIN/api" ]] || {
    echo 'MCP_PUBLIC_URL must be empty or WEB_ORIGIN followed by /api' >&2
    exit 1
}
[[ "${MCP_WEB_CLIENTS:-open}" =~ ^(open|known)$ && "${MCP_ENTITLEMENT:-all}" =~ ^(professional|all)$ ]]
[[ "${MCP_WEB_MAX_IDLE_DAYS:-7}" =~ ^([1-9]|[12][0-9]|30)$ ]]
[[ "$WEB_PORT" =~ ^[0-9]{4,5}$ && "$WEB_API_PORT" =~ ^[0-9]{4,5}$ && "$WEB_PORT" != "$WEB_API_PORT" ]]
if [[ "$channel" = prod ]]; then
    [[ "$WEB_ORIGIN" = https://v3.actograph.io ]]
else
    [[ "$WEB_ORIGIN" != https://v3.actograph.io && "$WEB_ORIGIN" != *. ]]
fi
exec 9>"$base/deploy.lock"
flock -n 9 || { echo 'Another operation is in progress' >&2; exit 1; }
compose=(docker compose --env-file /dev/null -p "$COMPOSE_PROJECT_NAME" -f docker/web/docker-compose.yml)
"${compose[@]}" config --quiet
action=${2:-deploy}
[[ "$action" != config ]] || exit 0
active_volume=
if [[ -f "$base/postgres-ready" ]]; then
    active_volume=$(< "$base/postgres-ready")
fi

version_of_tag() {
    (parse_release_tag "$1" && printf '%s\n' "$RELEASE_VERSION")
}

mounted_volume() {
    local id
    id=$("${compose[@]}" ps --status running -q postgres)
    if [[ -n "$id" ]]; then
        docker inspect --format '{{range .Mounts}}{{if eq .Destination "/var/lib/postgresql"}}{{.Name}}{{end}}{{end}}' "$id"
    fi
}

volume_exists() {
    docker volume inspect "$1" >/dev/null 2>&1
}

cutover_authorized() {
    [[ -f "$base/allow-postgres-cutover" && $(< "$base/allow-postgres-cutover") = "$WEB_PG_VOLUME" ]]
}

require_api_stopped() {
    if [[ -n $("${compose[@]}" ps --status running -q actograph-web-api) ]]; then
        echo 'Stop the channel API before changing its PostgreSQL volume' >&2
        exit 1
    fi
}

require_target_running() {
    if ! volume_exists "$WEB_PG_VOLUME" || [[ $(mounted_volume) != "$WEB_PG_VOLUME" ]]; then
        echo 'The expected PostgreSQL volume is not running. Inspect the channel and prepare PostgreSQL before proceeding.' >&2
        exit 1
    fi
}

case "$action" in
  backup)
    [[ "$active_volume" = "$WEB_PG_VOLUME" ]] || { echo 'PostgreSQL volume has not been activated' >&2; exit 1; }
    require_target_running
    exec bash scripts/web/backup-postgres.sh
    ;;
  import-sqlite)
    [[ -z "$active_volume" && "$WEB_PG_VOLUME" = "$default_volume" ]] || {
        echo 'SQLite import requires an unactivated PostgreSQL channel' >&2
        exit 1
    }
    require_target_running
    require_api_stopped
    shift 2
    exec bash scripts/web/import-sqlite.sh "$@"
    ;;
  prepare-postgres)
    require_api_stopped
    if ! volume_exists "$WEB_PG_VOLUME"; then
        [[ -z "$active_volume" && "$WEB_PG_VOLUME" = "$default_volume" ]] || {
            echo 'Restore the expected PostgreSQL volume before preparing this channel' >&2
            exit 1
        }
        if volume_exists "$legacy_volume"; then
            echo 'Restore the PostgreSQL 16 backup to a separate recovery volume first' >&2
            exit 1
        fi
        docker volume create "$WEB_PG_VOLUME" >/dev/null
    fi
    if [[ -n "$active_volume" && "$active_volume" != "$WEB_PG_VOLUME" ]] && ! cutover_authorized; then
        echo 'Authorize the specific recovery volume before preparing it' >&2
        exit 1
    fi
    "${compose[@]}" up -d --wait --no-deps --build postgres
    exit 0
    ;;
  deploy) ;;
  *) exit 2 ;;
esac

if [[ "$active_volume" = "$WEB_PG_VOLUME" ]] || cutover_authorized; then
    if [[ "$active_volume" != "$WEB_PG_VOLUME" ]]; then
        require_api_stopped
    fi
    require_target_running
    "${compose[@]}" build actograph-web-api actograph-web-front
    bash scripts/web/backup-postgres.sh
elif [[ -z "$active_volume" && ! -e "$base/current" && ! -L "$base/current" &&
        ! -e "$base/current-tag" && -f "$base/allow-first-start" &&
        "$WEB_PG_VOLUME" = "$default_volume" ]] &&
     ! volume_exists "$WEB_PG_VOLUME" && ! volume_exists "$legacy_volume" && ! volume_exists "${COMPOSE_PROJECT_NAME}_sqlite"; then
    require_api_stopped
    "${compose[@]}" build
    docker volume create "$WEB_PG_VOLUME" >/dev/null
    "${compose[@]}" up -d --wait --no-deps postgres
else
    echo 'Refusing to start an empty PostgreSQL database for this channel. Prepare and verify the data, then authorize the volume explicitly.' >&2
    exit 1
fi
"${compose[@]}" up -d --wait --no-deps actograph-web-api
"${compose[@]}" up -d --wait --no-deps actograph-web-front
curl --fail --silent --show-error --max-time 10 "http://127.0.0.1:$WEB_PORT/" >/dev/null
[[ $(curl -fsS --max-time 10 "http://127.0.0.1:$WEB_PORT/api/security/say-hi") = hi ]]
printf '%s\n' "$WEB_PG_VOLUME" > "$base/postgres-ready.next"
mv -f -- "$base/postgres-ready.next" "$base/postgres-ready"
rm -f -- "$base/allow-first-start" "$base/allow-postgres-cutover"
ln -sfn "$PWD" "$base/current.next"
mv -Tf "$base/current.next" "$base/current"
# Version remplacée, gardée pour un retour arrière. Réinstaller la même version
# ne change pas la précédente.
if [[ -s "$base/current-tag" ]]; then
    replaced=$(< "$base/current-tag")
    [[ $(version_of_tag "$replaced") = "$RELEASE_VERSION" ]] || echo "$replaced" > "$base/previous-tag"
fi
echo "$1" > "$base/current-tag"
echo "Local HTTP checks passed for $1"
# La version est en service : un nettoyage incomplet n’est pas un échec.
if [[ -s "$base/previous-tag" ]] && ! {
    previous=$(version_of_tag "$(< "$base/previous-tag")") &&
        bash scripts/web/clean-images.sh "$COMPOSE_PROJECT_NAME" "$RELEASE_VERSION" "$previous"
}; then
    echo 'Image cleanup incomplete, check the disk space' >&2
fi
