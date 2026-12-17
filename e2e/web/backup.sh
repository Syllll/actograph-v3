#!/usr/bin/env bash
# Exercise the encrypted backup and recovery path with a throwaway key and volume.
set -euo pipefail
cd "$(dirname "$0")/../.."
work=$(mktemp -d)
export GNUPGHOME="$work/keys" WEB_BACKUP_DEST="$work/backups"
export COMPOSE_PROJECT_NAME=actograph-web-local WEB_ENV_FILE="$work/local.env"
volume="actograph-recovery-$(node -p "crypto.randomUUID()")"
cleanup() {
  gpgconf --kill gpg-agent || true
  if [[ "${created:-}" = true ]]; then docker volume rm "$volume" >/dev/null; fi
  rm -rf -- "$work"
}
trap cleanup EXIT
mkdir -m 700 "$GNUPGHOME" "$WEB_BACKUP_DEST"
touch "$WEB_BACKUP_DEST/.actograph-backups"
cat > "$WEB_ENV_FILE" <<'ENV'
WEB_ORIGIN=http://127.0.0.1:18481
SITE_API_URL=http://127.0.0.1:13801
SITE_URL=http://127.0.0.1:13801
ACTOGRAPH_SITE_API_URL=http://site:3801
JWT_SECRET=isolated-local-test-only-never-use-for-real-data
ENV
gpg --batch --pinentry-mode loopback --passphrase '' --quick-generate-key 'Local fixture <local@example.test>' rsa2048 encr 1d
WEB_BACKUP_RECIPIENT=$(gpg --batch --list-keys --with-colons | awk -F: '$1=="fpr" {print $10; exit}')
export WEB_BACKUP_RECIPIENT
bash scripts/web/backup-sqlite.sh
image=actograph-web-local-api:local
bash scripts/web/restore-sqlite.sh "$image" "$volume" "$WEB_BACKUP_DEST/$COMPOSE_PROJECT_NAME/"*.gpg
created=true
# The restoration must never overwrite the existing database.
if bash scripts/web/restore-sqlite.sh "$image" "$volume" "$WEB_BACKUP_DEST/$COMPOSE_PROJECT_NAME/"*.gpg; then
    exit 1
fi
echo 'Encrypted backup, integrity check and overwrite refusal OK.'
