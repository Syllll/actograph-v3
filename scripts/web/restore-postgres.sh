#!/usr/bin/env bash
# Restore into a new volume via an isolated PostgreSQL 18 container.
set -euo pipefail
umask 077
[[ $# = 4 && -f $1 && ( $2 =~ ^actograph-recovery-[a-zA-Z0-9-]+$ ||
    $2 =~ ^actograph-web-pg-local(-[a-z0-9]+)*_postgres18-data$ ) ]] || {
    echo "Usage: $0 BACKUP.pg.dump.gpg actograph-recovery-NAME APP_PASSWORD_FILE ADMIN_PASSWORD_FILE" >&2
    exit 2
}
backup=$(realpath -- "$1")
volume=$2
container="$volume-restore"
DB_PASSWORD_FILE=$3
POSTGRES_ADMIN_PASSWORD_FILE=$4
cd "$(dirname "$0")/../.."
source scripts/web/postgres-common.sh
check_postgres_secrets
if docker volume inspect "$volume" >/dev/null 2>&1; then
    echo 'Recovery volume already exists' >&2
    exit 1
fi
image=$(docker build --quiet -f docker/web/Dockerfile.postgres docker/web)

token=$(openssl rand -hex 16)
docker volume create --label "actograph.restore-token=$token" "$volume" >/dev/null
if [[ $(docker volume inspect --format '{{index .Labels "actograph.restore-token"}}' "$volume") != "$token" ]]; then
    echo 'Recovery volume already exists' >&2
    exit 1
fi
created=false
verified=false
cleanup() {
    if [[ "$created" = true ]]; then docker rm --force "$container" >/dev/null; fi
    if [[ "$verified" = false ]]; then docker volume rm "$volume" >/dev/null; fi
}
trap cleanup EXIT
docker create --name "$container" --network none \
    --mount "type=volume,source=$volume,target=/var/lib/postgresql" \
    --mount "type=bind,source=$DB_PASSWORD_FILE,target=/run/secrets/db_password,readonly" \
    --mount "type=bind,source=$POSTGRES_ADMIN_PASSWORD_FILE,target=/run/secrets/postgres_admin_password,readonly" \
    "$image" >/dev/null
created=true
docker start "$container" >/dev/null
postgres=(docker exec -i "$container" bash /opt/actograph/postgres-client.sh)
for (( attempt = 0; attempt < 30; attempt++ )); do
    if "${postgres[@]}" psql --no-psqlrc -qAtc 'SELECT 1' </dev/null >/dev/null 2>&1; then
        break
    fi
    sleep 2
done
if (( attempt == 30 )); then
    docker logs --tail 25 "$container" >&2
    echo 'Recovery database failed to start' >&2
    exit 1
fi

# GPG may detect tampering after yielding bytes. The trap discards the new volume
# on any failure, including when pg_restore has already completed.
gpg --batch --decrypt -- "$backup" | \
    "${postgres[@]}" pg_restore --format=custom --single-transaction --exit-on-error --no-owner --no-acl --dbname=actograph
postgres_schema_check "${postgres[@]}"
[[ $("${postgres[@]}" psql -XAtc "SELECT current_setting('server_version_num')::int / 10000") = 18 ]]
# Invalidate sessions even for archives produced before the dump exclusion.
"${postgres[@]}" psql --no-psqlrc --set ON_ERROR_STOP=1 -c 'DELETE FROM public.web_sessions'
# Same for AI access. Each account has to turn it on again: its later switch-off
# may be missing from the archive. Archives made before the feature lack the tables.
"${postgres[@]}" psql --no-psqlrc --set ON_ERROR_STOP=1 <<'SQL'
DO $$
DECLARE name text;
BEGIN
  FOREACH name IN ARRAY ARRAY['oauth_tokens', 'oauth_grants', 'oauth_used_requests',
                              'mcp_confirmations', 'mcp_files'] LOOP
    IF to_regclass('public.' || name) IS NOT NULL THEN
      EXECUTE format('DELETE FROM public.%I', name);
    END IF;
  END LOOP;
  IF to_regclass('public.mcp_settings') IS NOT NULL THEN
    UPDATE public.mcp_settings SET enabled = false, epoch = epoch + 1 WHERE enabled;
  END IF;
END $$;
SQL
docker stop "$container" >/dev/null
verified=true
echo "Restore verified in $volume"
