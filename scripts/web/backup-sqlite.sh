#!/usr/bin/env bash
# Run in the release directory with COMPOSE_PROJECT_NAME, WEB_VERSION and
# WEB_ENV_FILE inherited from deploy-server.sh. Only ciphertext leaves the machine.
set -euo pipefail
umask 077
cd "$(dirname "$0")/../.."
: "${WEB_BACKUP_DEST:?expected dedicated off-host backup directory}"
: "${WEB_BACKUP_RECIPIENT:?expected full GPG fingerprint}"
: "${COMPOSE_PROJECT_NAME:?missing project}"
: "${WEB_ENV_FILE:?missing env path}"
[[ "$WEB_BACKUP_RECIPIENT" =~ ^[[:xdigit:]]{40,64}$ ]]
[[ "$WEB_BACKUP_DEST" = /* && -d "$WEB_BACKUP_DEST" && -f "$WEB_BACKUP_DEST/.actograph-backups" ]] || {
    echo 'Offsite backup directory unavailable or missing sentinel' >&2
    exit 1
}
dest="$WEB_BACKUP_DEST/$COMPOSE_PROJECT_NAME"
mkdir -p "$dest"
temp=$(mktemp "$dest/.snapshot.XXXXXXXX")
trap 'rm -f -- "$temp"' EXIT
docker compose -p "$COMPOSE_PROJECT_NAME" --env-file "$WEB_ENV_FILE" -f docker/web/docker-compose.yml \
  exec -T actograph-web-api node snapshot.cjs | gzip -c | \
  gpg --batch --trust-model always --encrypt --recipient "$WEB_BACKUP_RECIPIENT" > "$temp"
test -s "$temp"
name="$(date -u +%Y%m%dT%H%M%SZ).db.gz.gpg"
# Atomic creation. A duplicate timestamp must not replace an earlier backup.
ln -- "$temp" "$dest/$name"
echo "Backup $name"
python3 scripts/web/rotate.py "$dest"
