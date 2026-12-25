#!/usr/bin/env bash
# Offline contract tests. "config" must not start, build or connect to a service.
set -euo pipefail
umask 077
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
    openssl rand -hex 32 > "$base/postgres-app.password"
    openssl rand -hex 32 > "$base/postgres-admin.password"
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
DB_PASSWORD_FILE=$base/postgres-app.password
POSTGRES_ADMIN_PASSWORD_FILE=$base/postgres-admin.password
WEB_BACKUP_DEST=$work/backups
WEB_BACKUP_RECIPIENT=0000000000000000000000000000000000000000
WEB_ORIGIN=$origin
ENV
    check "$tag"
    chmod 644 "$base/postgres-app.password"
    refuse "$tag"
    chmod 600 "$base/postgres-app.password"
    echo "WEB_ORIGIN=$other" >> "$base/server.env"
    refuse "$tag"
    echo "WEB_ORIGIN=$origin" >> "$base/server.env"
    # Sans suppression automatique des comptes, puis sans choix écrit.
    echo WEB_INACTIVE_ACCOUNT_RETENTION_DAYS=0 >> "$base/server.env"
    check "$tag"
    echo WEB_INACTIVE_ACCOUNT_RETENTION_DAYS= >> "$base/server.env"
    refuse "$tag"
    echo WEB_INACTIVE_ACCOUNT_RETENTION_DAYS=90 >> "$base/server.env"
done
check v1.2.3_web
check v1.2.3_mobile_desktop-test_web
refuse v1.2.3_desktop-test_mobile
refuse v1.2.3_web-test
refuse desktop-v1.2.3-test
refuse prod-v1.2.3
refuse web-v1.2.3

# Run the state checks against a Docker stub that records attempted mutations.
# The two channels above must still have passed real Compose config validation.
mkdir "$work/bin"
cat > "$work/bin/docker" <<'STUB'
#!/usr/bin/env bash
if [[ $1 = volume && $2 = inspect ]]; then
    [[ $3 = "${MOCK_VOLUME:-}" ]]
elif [[ $1 = inspect ]]; then
    printf '%s\n' "${MOCK_MOUNT:-}"
elif [[ $1 = compose && "${*: -2}" = 'config --quiet' ]]; then
    exit 0
elif [[ $1 = compose && "${*: -5}" = 'ps --status running -q postgres' ]]; then
    [[ -z "${MOCK_MOUNT:-}" ]] || printf 'mock-container\n'
elif [[ $1 = compose && "${*: -5}" = 'ps --status running -q actograph-web-api' ]]; then
    exit 0
else
    touch "${DOCKER_MUTATION:?}"
    exit 1
fi
STUB
chmod +x "$work/bin/docker"
export PATH="$work/bin:$PATH" DOCKER_MUTATION="$work/attempted-mutation"
base="$HOME/actograph-web/test"
tag=web-v1.2.3-test
refuse_deploy() {
    local expected=$1
    if bash scripts/web/deploy-server.sh "$tag" > "$work/deploy.log" 2>&1 ||
       [[ ! $(< "$work/deploy.log") = *"$expected"* || -e "$DOCKER_MUTATION" ]]; then
        cat "$work/deploy.log" >&2
        echo 'Unexpected action or error during deployment refusal test' >&2
        exit 1
    fi
}
touch "$base/allow-first-start"
export MOCK_VOLUME=actograph-web-test_sqlite
refuse_deploy 'Refusing to start an empty PostgreSQL database'
export MOCK_VOLUME=actograph-web-test_postgres-data
refuse_deploy 'Refusing to start an empty PostgreSQL database'
export MOCK_VOLUME=actograph-web-test_postgres18-data
refuse_deploy 'Refusing to start an empty PostgreSQL database'
printf '%s\n' "$MOCK_VOLUME" > "$base/allow-postgres-cutover"
export MOCK_MOUNT=actograph-web-test_unexpected-data
refuse_deploy 'The expected PostgreSQL volume is not running'
mv "$base/allow-postgres-cutover" "$base/postgres-ready"
unset MOCK_VOLUME MOCK_MOUNT
refuse_deploy 'The expected PostgreSQL volume is not running'
echo 'Both channel configurations and PostgreSQL deployment refusal cases passed.'
