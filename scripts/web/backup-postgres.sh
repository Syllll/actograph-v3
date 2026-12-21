#!/usr/bin/env bash
# Only encrypted data is written to the off-host destination.
set -euo pipefail
umask 077
cd "$(dirname "$0")/../.."
source scripts/web/postgres-common.sh
: "${WEB_BACKUP_DEST:?expected dedicated off-host backup directory}"
: "${WEB_BACKUP_RECIPIENT:?expected full GPG fingerprint}"
: "${COMPOSE_PROJECT_NAME:?missing project}"
: "${WEB_ENV_FILE:?missing env path}"
[[ "$WEB_BACKUP_RECIPIENT" =~ ^[[:xdigit:]]{40,64}$ ]]
[[ "$WEB_BACKUP_DEST" = /* && -d "$WEB_BACKUP_DEST" && -f "$WEB_BACKUP_DEST/.actograph-backups" ]] || {
    echo 'Offsite backup directory unavailable or missing sentinel' >&2
    exit 1
}
postgres=(docker compose --env-file "$WEB_ENV_FILE" -p "$COMPOSE_PROJECT_NAME" -f docker/web/docker-compose.yml exec -T postgres bash /opt/actograph/postgres-client.sh)
postgres_schema_check "${postgres[@]}"
dest="$WEB_BACKUP_DEST/$COMPOSE_PROJECT_NAME"
mkdir -p -- "$dest"
temp=$(mktemp "$dest/.snapshot.XXXXXXXX")
trap 'rm -f -- "$temp"' EXIT
"${postgres[@]}" pg_dump --format=custom --exclude-table-data=public.web_sessions --no-owner --no-acl --lock-wait-timeout=10s | \
  gpg --batch --trust-model always --encrypt --recipient "$WEB_BACKUP_RECIPIENT" > "$temp"
test -s "$temp"
name="$(date -u +%Y%m%dT%H%M%SZ).pg.dump.gpg"
ln -- "$temp" "$dest/$name"
echo "Backup $name"
python3 scripts/web/rotate.py "$dest" .pg.dump.gpg
