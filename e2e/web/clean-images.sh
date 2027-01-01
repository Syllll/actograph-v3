#!/usr/bin/env bash
# Offline tests of the cleanup that ends a deployment. The real deploy-server.sh
# runs with a fake Docker, whose images are lines in a file.
set -euo pipefail
umask 077
root="$(cd "$(dirname "$0")/../.." && pwd)"
work=$(mktemp -d)
trap 'rm -rf -- "$work"' EXIT
export HOME="$work/home" FAKE="$work/fake"
base="$HOME/actograph-web/prod"
mkdir -p "$base" "$FAKE" "$work/bin" "$work/backups" "$work/release/docker/web"
touch "$work/backups/.actograph-backups"
cp -r "$root/scripts" "$work/release/scripts"
echo 'echo backup >> "$FAKE/calls"' > "$work/release/scripts/web/backup-postgres.sh"

cat > "$work/bin/docker" <<'S'
#!/usr/bin/env bash
set -euo pipefail
case "$*" in
  'compose '*' ps --status running -q postgres') echo pg ;;
  'compose '*' build '*)
    for s in api front; do echo "$COMPOSE_PROJECT_NAME-$s:$WEB_VERSION" >> "$FAKE/images"; done
    sort -u -o "$FAKE/images" "$FAKE/images" ;;
  'compose '*' config --quiet' | 'compose '*' up '*) ;;
  'inspect '*) echo actograph-web-prod_postgres18-data ;;
  'volume inspect '*) ;;
  'image ls --format {{.Tag}} '*) sed -n "s/^$5://p" "$FAKE/images" ;;
  'image rm '*)
    [[ $# = 3 && "$3" != "$(cat "$FAKE/in-use" 2>/dev/null)" ]] || exit 1
    sed -i "\\#^$3\$#d" "$FAKE/images" ;;
  'image prune --force --filter label=com.docker.compose.project=actograph-web-prod') echo dangling >> "$FAKE/calls" ;;
  'buildx prune --force --max-used-space 10gb') echo cache >> "$FAKE/calls" ;;
  *) echo "Unexpected: docker $*" >> "$FAKE/unexpected"; exit 1 ;;
esac
S
cat > "$work/bin/curl" <<'S'
#!/usr/bin/env bash
[[ "$*" != *say-hi* ]] || echo hi
S
chmod +x "$work/bin/docker" "$work/bin/curl"
export PATH="$work/bin:$PATH"

openssl rand -hex 32 > "$base/postgres-app.password"
openssl rand -hex 32 > "$base/postgres-admin.password"
cat > "$base/server.env" <<ENV
WEB_CHANNEL=prod
WEB_PORT=18481
WEB_API_PORT=13236
SITE_URL=https://accounts.example.test
SITE_API_URL=https://accounts.example.test/api
ACTOGRAPH_SITE_API_URL=https://accounts.example.test/api
WEB_PRIVACY_NOTICE_FR=Test
WEB_PRIVACY_NOTICE_EN=Test
WEB_PRIVACY_CONTACT=admin@example.test
WEB_INACTIVE_ACCOUNT_RETENTION_DAYS=0
JWT_SECRET=only-for-this-offline-test-no-service-will-run
DB_PASSWORD_FILE=$base/postgres-app.password
POSTGRES_ADMIN_PASSWORD_FILE=$base/postgres-admin.password
WEB_BACKUP_DEST=$work/backups
WEB_BACKUP_RECIPIENT=0000000000000000000000000000000000000000
WEB_ORIGIN=https://v3.actograph.io
ENV
echo actograph-web-prod_postgres18-data > "$base/postgres-ready"

others='actograph-web-prod-postgres:18
actograph-web-test-api:1.0.0
actograph-website-api:rollback-previous
actograph-website-front:latest
mysql:5.7'
printf '%s\n' "$others" > "$FAKE/images"
for v in 1.0.0 1.1.0 1.2.0; do
    printf 'actograph-web-prod-%s\n' "api:$v" "front:$v" >> "$FAKE/images"
done

fail() { echo "$*" >&2; cat "$work/out" "$FAKE/images" >&2; exit 1; }
deploy() {
    : > "$FAKE/calls"
    bash "$work/release/scripts/web/deploy-server.sh" "$1" > "$work/out" 2>&1 || fail "Deployment of $1 failed"
    [[ $(< "$base/current-tag") = "$1" ]] || fail "$1 not recorded"
    [[ ! -e "$FAKE/unexpected" ]] || { cat "$FAKE/unexpected" >&2; fail 'Unexpected Docker command'; }
}
# The given versions, and every image of the other services.
expect() {
    local v wanted=$others
    for v in "$@"; do wanted+=$'\n'"actograph-web-prod-api:$v"$'\n'"actograph-web-prod-front:$v"; done
    [[ $(sort "$FAKE/images") = "$(sort <<< "$wanted")" ]] || fail "Expected only: $*"
}

# No known previous version: nothing is removed.
deploy v1.2.0_web
expect 1.0.0 1.1.0 1.2.0
[[ $(< "$FAKE/calls") = backup ]] || fail 'Cleanup without a previous version'

deploy v1.3.0_desktop_web
expect 1.2.0 1.3.0
[[ $(< "$FAKE/calls") = $'backup\ndangling\ncache' ]] || fail 'Unexpected steps'
# Installing the same version again keeps the real previous one.
deploy v1.3.0_web
expect 1.2.0 1.3.0
# A rollback by hand keeps the version it replaces.
deploy v1.2.0_web
expect 1.2.0 1.3.0
deploy v1.4.0_web
expect 1.2.0 1.4.0

# An image that Docker refuses to remove does not fail a working deployment.
echo actograph-web-prod-api:1.2.0 > "$FAKE/in-use"
deploy v1.5.0_web
grep -q 'cleanup incomplete' "$work/out" || fail 'Silent cleanup failure'
grep -qx actograph-web-prod-api:1.2.0 "$FAKE/images" || fail 'An image in use was removed'
rm "$FAKE/in-use"
deploy v1.6.0_web
expect 1.5.0 1.6.0

# An unreadable previous version removes nothing.
echo unreadable > "$base/previous-tag"
deploy v1.6.0_web
expect 1.5.0 1.6.0
grep -q 'cleanup incomplete' "$work/out" || fail 'Silent cleanup failure'

clean() { bash "$root/scripts/web/clean-images.sh" "$@" > "$work/out" 2>&1; }
if clean actograph-website 1.6.0 1.5.0 || clean actograph-web-prod 1.6.0 1.6.0; then fail 'Expected a refusal'; fi
expect 1.5.0 1.6.0
echo 'Image cleanup checks passed'
