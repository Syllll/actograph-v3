#!/usr/bin/env bash
# Self-contained loopback stack. Never source developer or deployment .env files.
set -euo pipefail
umask 077
cd "$(dirname "$0")/../.."
export WEB_PORT=${WEB_PORT:-18481} WEB_API_PORT=${WEB_API_PORT:-13236} WEB_SITE_PORT=${WEB_SITE_PORT:-13801}
for port in "$WEB_PORT" "$WEB_API_PORT" "$WEB_SITE_PORT"; do
  [[ $port =~ ^[0-9]{4,5}$ ]] || { echo "Invalid local port" >&2; exit 1; }
done
export WEB_ORIGIN="http://127.0.0.1:$WEB_PORT"
export MCP_PUBLIC_URL="$WEB_ORIGIN/api" MCP_WEB_CLIENTS=open MCP_ENTITLEMENT=professional MCP_WEB_MAX_IDLE_DAYS=7
export SITE_URL="http://127.0.0.1:$WEB_SITE_PORT" SITE_API_URL="http://127.0.0.1:$WEB_SITE_PORT"
export ACTOGRAPH_SITE_API_URL=http://site:3801 WEB_VERSION=local
export WEB_PRIVACY_NOTICE_FR="Essai local avec données fictives uniquement."
export WEB_PRIVACY_NOTICE_EN="Local test with synthetic data only." WEB_PRIVACY_CONTACT=""
export WEB_INACTIVE_ACCOUNT_RETENTION_DAYS="" WEB_MAX_OBSERVATIONS_PER_USER=50
# No real accounts or external authentication on this stack.
export JWT_SECRET=isolated-local-test-only-never-use-for-real-data
export COMPOSE_PROJECT_NAME=${WEB_LOCAL_PROJECT:-actograph-web-pg-local}
[[ "$COMPOSE_PROJECT_NAME" =~ ^actograph-web-pg-local(-[a-z0-9]+)*$ ]] || {
    echo 'Invalid isolated local project name' >&2
    exit 1
}
state=${WEB_LOCAL_STATE_DIR:-${XDG_STATE_HOME:-$HOME/.local/state}/actograph-web/$COMPOSE_PROJECT_NAME}
[[ "$state" = /* ]] || { echo 'Local state directory must be absolute' >&2; exit 1; }
export DB_PASSWORD_FILE="$state/postgres-app.password"
export POSTGRES_ADMIN_PASSWORD_FILE="$state/postgres-admin.password"
export DB_POOL_SIZE="${DB_POOL_SIZE:-10}" WEB_PG_VOLUME="${COMPOSE_PROJECT_NAME}_postgres18-data"
export WEB_ENV_FILE=/dev/null
compose=(docker compose --env-file "$WEB_ENV_FILE" -p "$COMPOSE_PROJECT_NAME" -f docker/web/docker-compose.yml -f docker/web/docker-compose.local.yml)

legacy_volume="${COMPOSE_PROJECT_NAME}_postgres-data"
ready="$state/postgres18-ready"

volume_exists() {
    docker volume inspect "$1" >/dev/null 2>&1
}

check_upgrade() {
    # Never shadow a PG16 installation or a previously restored cluster with an
    # empty database. A partially completed restore also needs explicit review.
    if [[ -f "$ready" ]]; then
        if [[ $(< "$ready") != "$WEB_PG_VOLUME" ]] || ! volume_exists "$WEB_PG_VOLUME"; then
            echo 'Restore the expected PostgreSQL 18 volume before starting ActoGraph.' >&2
            exit 1
        fi
    elif volume_exists "$legacy_volume"; then
        echo 'PostgreSQL 16 detected. Follow docs/web-postgres-ops.md before starting PostgreSQL 18.' >&2
        exit 1
    fi
}

prepare_database() {
    check_upgrade
    mkdir -p -- "$state"
    for secret in "$DB_PASSWORD_FILE" "$POSTGRES_ADMIN_PASSWORD_FILE"; do
        if [[ ! -s "$secret" ]]; then
            if volume_exists "$WEB_PG_VOLUME"; then
                echo "Restore the local database secret at $secret before starting PostgreSQL" >&2
                exit 1
            fi
            temp=$(mktemp "$state/.password.XXXXXXXX")
            trap 'rm -f -- "$temp"' EXIT
            openssl rand -hex 32 > "$temp"
            ln -- "$temp" "$secret" || [[ -s "$secret" ]]
            rm -- "$temp"
            trap - EXIT
        fi
    done
    docker volume create "$WEB_PG_VOLUME" >/dev/null
}

case "${1:-up}" in
  up)
    prepare_database
    "${compose[@]}" up -d --wait --build
    echo "$WEB_ORIGIN | student1@example.test | Test-Local-2026"
    ;;
  db)
    prepare_database
    "${compose[@]}" up -d --wait --build postgres
    ;;
  psql)
    shift
    "${compose[@]}" exec -T postgres bash /opt/actograph/postgres-client.sh psql --no-psqlrc --set ON_ERROR_STOP=1 "$@"
    ;;
  stop-app) "${compose[@]}" stop actograph-web-front actograph-web-api ;;
  backup) exec bash scripts/web/backup-postgres.sh ;;
  restore-pg16)
    [[ $# = 2 && ! -e "$ready" ]] && volume_exists "$legacy_volume" || {
        echo 'Expected a local PostgreSQL 16 volume and a backup file for a first upgrade.' >&2
        exit 1
    }
    if [[ -n $("${compose[@]}" ps --status running -q actograph-web-api) ]]; then
        echo 'Stop the local API before restoring its PostgreSQL backup.' >&2
        exit 1
    fi
    bash scripts/web/restore-postgres.sh "$2" "$WEB_PG_VOLUME" "$DB_PASSWORD_FILE" "$POSTGRES_ADMIN_PASSWORD_FILE"
    printf '%s\n' "$WEB_PG_VOLUME" > "$ready"
    ;;
  import-sqlite) shift; exec bash scripts/web/import-sqlite.sh "$@" ;;
  start)
    check_upgrade
    id=$("${compose[@]}" ps --all -q postgres)
    if [[ -z "$id" || $(docker inspect --format '{{range .Mounts}}{{if eq .Destination "/var/lib/postgresql"}}{{.Name}}{{end}}{{end}}' "$id") != "$WEB_PG_VOLUME" ]]; then
        echo 'Run local.sh up to create the PostgreSQL 18 services before starting.' >&2
        exit 1
    fi
    "${compose[@]}" start
    ;;
  stop|ps|build|config) "${compose[@]}" "$1" ;;
  down) "${compose[@]}" down ;;
  *) echo "Usage: $0 [up|db|psql [ARGS]|backup|import-sqlite SNAPSHOT.db --dry-run|--apply|stop-app|restore-pg16 BACKUP.pg.dump.gpg|stop|start|ps|build|config|down]" >&2; exit 2 ;;
esac
