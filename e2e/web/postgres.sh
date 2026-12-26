#!/usr/bin/env bash
# PostgreSQL is private to this process. Never connect to a configured service.
# Arguments go to Jest, such as --shard=1/2.
set -euo pipefail
cd "$(dirname "$0")/../../api"
unset DEV_ELECTRON DB_SSL DB_SSLCERT PGOPTIONS PGSSLMODE PGSERVICE
# PostgreSQL stores UTC civil timestamps. Run the client in the same zone as the API container.
export TZ=UTC
export ACTOGRAPH_PG_TEST=1 NODE_ENV=test DB_TYPE=postgres
export DB_HOST=127.0.0.1 DB_NAME=actograph_ci DB_USERNAME=actograph_ci DB_POOL_SIZE=10
DB_PASSWORD=$(openssl rand -hex 32)
export DB_PASSWORD
POSTGRES_PASSWORD=$(openssl rand -hex 32)
export POSTGRES_PASSWORD
container=$(docker run --rm -d --tmpfs /var/lib/postgresql -p 127.0.0.1::5432 \
  -e POSTGRES_PASSWORD postgres:18-bookworm)
trap 'docker stop --time 5 "$container" >/dev/null' EXIT
unset POSTGRES_PASSWORD
DB_PORT=$(docker port "$container" 5432/tcp | sed -n 's/^127\.0\.0\.1://p')
[[ $DB_PORT =~ ^[0-9]+$ ]]
export DB_PORT
for attempt in {1..60}; do
  if docker exec "$container" pg_isready -h 127.0.0.1 -U postgres >/dev/null; then break; fi
  sleep 1
done
# Separate restricted role. Only the ephemeral administrator creates databases.
psql_ci() { docker exec -i "$container" psql -X -v ON_ERROR_STOP=1 -U postgres; }
psql_ci <<SQL
CREATE ROLE actograph_ci LOGIN PASSWORD '$DB_PASSWORD';
CREATE DATABASE actograph_ci OWNER actograph_ci;
CREATE DATABASE actograph_transfer OWNER actograph_ci;
SQL
node test/web/postgres.cjs
# The commands of scripts/web/import-sqlite.sh, on a target of their own.
node ../e2e/web/import-sqlite.cjs
psql_ci <<'SQL'
ALTER DATABASE actograph_ci RENAME TO actograph_imported;
CREATE DATABASE actograph_ci OWNER actograph_ci;
SQL
./node_modules/.bin/jest --runInBand web-observations.spec.ts web-session.spec.ts \
  src/mcp/db src/mcp/domain src/mcp/test src/mcp/tools/read src/mcp/tools/write src/mcp/tools/render src/mcp/tools/list-chronicles src/mcp/files src/mcp/web web-settings.spec.ts "$@"
