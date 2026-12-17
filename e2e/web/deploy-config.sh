#!/usr/bin/env bash
# Offline contract tests. "config" must not start, build or connect to a service.
set -euo pipefail
cd "$(dirname "$0")/../.."
work=$(mktemp -d)
trap 'rm -rf -- "$work"' EXIT
export HOME=$work
mkdir -p "$work/backups"
touch "$work/backups/.actograph-backups"
check() { bash scripts/web/deploy-server.sh "$1" config; }
refuse() {
  if check "$1" > /dev/null 2>&1; then
    echo "Expected configuration refusal for $1" >&2
    exit 1
  fi
}
for channel in test prod; do
    base="$HOME/actograph-web/$channel"
    mkdir -p "$base"
    if [[ $channel = prod ]]; then
        origin=https://v3.actograph.io
        other=https://v3.example.test
    else
        origin=https://v3.example.test
        other=https://v3.actograph.io
    fi
    tag=web-v1.2.3-$channel
    refuse "$tag"
    cat > "$base/server.env" <<ENV
WEB_CHANNEL=$channel
WEB_PORT=18481
WEB_API_PORT=13236
SITE_URL=https://accounts.example.test
SITE_API_URL=https://accounts.example.test/api
ACTOGRAPH_SITE_API_URL=https://accounts.example.test/api
WEB_PRIVACY_NOTICE_FR='Environnement de test'
WEB_PRIVACY_NOTICE_EN='Test environment'
WEB_PRIVACY_CONTACT=admin@example.test
WEB_INACTIVE_ACCOUNT_RETENTION_DAYS=90
JWT_SECRET=only-for-compose-config-no-service-will-run
WEB_BACKUP_DEST=$work/backups
WEB_BACKUP_RECIPIENT=0000000000000000000000000000000000000000
WEB_ORIGIN=$origin
ENV
    check "$tag"
    echo "WEB_ORIGIN=$other" >> "$base/server.env"
    refuse "$tag"
done
refuse desktop-v1.2.3-test
refuse prod-v1.2.3
refuse web-v1.2.3
echo 'Both channel configurations and refusal cases passed.'
