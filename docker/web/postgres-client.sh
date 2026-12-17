#!/usr/bin/env bash
set -euo pipefail
PGPASSWORD=$(cat /run/secrets/db_password)
export PGPASSWORD PGHOST=127.0.0.1 PGPORT=5432 PGUSER=actograph PGDATABASE=actograph PGCONNECT_TIMEOUT=3
exec "$@"
