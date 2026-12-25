#!/usr/bin/env bash
# Invoked with the Compose environment prepared by local.sh or deploy-server.sh.
set -euo pipefail
umask 077
[[ $# = 2 && -f $1 && ( $2 = --dry-run || $2 = --apply ) ]] || {
    echo "Usage: $0 SNAPSHOT.db --dry-run|--apply" >&2
    exit 2
}
snapshot=$(realpath -- "$1")
for suffix in -wal -shm -journal; do
    if [[ -e "$snapshot$suffix" ]]; then
        echo 'Provide a standalone SQLite backup with no journal files' >&2
        exit 1
    fi
done
cd "$(dirname "$0")/../.."
compose=(docker compose --env-file "${WEB_ENV_FILE:?}" -p "${COMPOSE_PROJECT_NAME:?}" -f docker/web/docker-compose.yml)
if [[ -n $("${compose[@]}" ps --status running -q actograph-web-api) ]]; then
    echo 'Stop the target API before importing SQLite data' >&2
    exit 1
fi
"${compose[@]}" build actograph-web-api
# Stream the source into the disposable container so it never needs read access
# to the operator's files. Create only the first schema version before the
# import, the one it expects: the API applies the next migrations when it starts.
"${compose[@]}" run --rm --no-deps -T actograph-web-api sh -eu -c '
    umask 077
    snapshot=$(mktemp /tmp/actograph-import.XXXXXXXX)
    trap '\''rm -f -- "$snapshot"'\'' EXIT
    cat > "$snapshot"
    node scripts/migrate-web-sqlite.cjs --init-target dist
    export PGHOST="$DB_HOST" PGPORT="$DB_PORT" PGUSER="$DB_USERNAME" PGPASSWORD="$DB_PASSWORD"
    node scripts/migrate-web-sqlite.cjs --source "$snapshot" --target-database "$DB_NAME" "$1"
' sh "$2" < "$snapshot"
