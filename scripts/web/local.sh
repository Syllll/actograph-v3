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
export DB_POOL_SIZE="${DB_POOL_SIZE:-10}" WEB_PG_VOLUME="${COMPOSE_PROJECT_NAME}_postgres-data"
export WEB_ENV_FILE=/dev/null
compose=(docker compose --env-file "$WEB_ENV_FILE" -p "$COMPOSE_PROJECT_NAME" -f docker/web/docker-compose.yml -f docker/web/docker-compose.local.yml)

prepare_database() {
    mkdir -p -- "$state"
    for secret in "$DB_PASSWORD_FILE" "$POSTGRES_ADMIN_PASSWORD_FILE"; do
        if [[ ! -s "$secret" ]]; then
            if docker volume inspect "$WEB_PG_VOLUME" >/dev/null 2>&1; then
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
  backup) exec bash scripts/web/backup-postgres.sh ;;
  import-sqlite) shift; exec bash scripts/web/import-sqlite.sh "$@" ;;
  stop|start|ps|build|config) "${compose[@]}" "$1" ;;
  down) "${compose[@]}" down ;;
  *) echo "Usage: $0 [up|db|psql [ARGS]|backup|import-sqlite SNAPSHOT.db --dry-run|--apply|stop|start|ps|build|config|down]" >&2; exit 2 ;;
esac
