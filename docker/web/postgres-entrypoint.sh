#!/usr/bin/env bash
set -euo pipefail
# PG18 mounts the parent of the versioned data directory. An older volume
# mounted here must never look like an empty cluster to initdb.
if [[ -f /var/lib/postgresql/PG_VERSION || -f /var/lib/postgresql/data/PG_VERSION ]]; then
    echo 'Legacy PostgreSQL volume. Restore a logical backup to a fresh PostgreSQL 18 volume.' >&2
    exit 1
fi
# Compose mounts file-backed secrets with the host file's permissions. Read them
# before the upstream entrypoint drops privileges to the postgres user.
POSTGRES_PASSWORD=$(cat /run/secrets/postgres_admin_password)
ACTOGRAPH_DB_PASSWORD=$(cat /run/secrets/db_password)
: "${POSTGRES_PASSWORD:?missing administrator password}" "${ACTOGRAPH_DB_PASSWORD:?missing application password}"
export POSTGRES_PASSWORD ACTOGRAPH_DB_PASSWORD
exec docker-entrypoint.sh "$@"
