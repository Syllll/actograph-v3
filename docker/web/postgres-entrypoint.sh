#!/usr/bin/env bash
set -euo pipefail
# Compose mounts file-backed secrets with the host file's permissions. Read them
# before the upstream entrypoint drops privileges to the postgres user.
POSTGRES_PASSWORD=$(cat /run/secrets/postgres_admin_password)
ACTOGRAPH_DB_PASSWORD=$(cat /run/secrets/db_password)
: "${POSTGRES_PASSWORD:?missing administrator password}" "${ACTOGRAPH_DB_PASSWORD:?missing application password}"
export POSTGRES_PASSWORD ACTOGRAPH_DB_PASSWORD
exec docker-entrypoint.sh "$@"
