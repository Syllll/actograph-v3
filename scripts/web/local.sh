#!/usr/bin/env bash
# Self-contained loopback stack. Never source developer or deployment .env files.
set -euo pipefail
cd "$(dirname "$0")/../.."
export WEB_PORT=${WEB_PORT:-18481} WEB_API_PORT=${WEB_API_PORT:-13236} WEB_SITE_PORT=${WEB_SITE_PORT:-13801}
for port in "$WEB_PORT" "$WEB_API_PORT" "$WEB_SITE_PORT"; do
  [[ $port =~ ^[0-9]{4,5}$ ]] || { echo "Invalid local port" >&2; exit 1; }
done
export WEB_ORIGIN="http://127.0.0.1:$WEB_PORT"
export SITE_URL="http://127.0.0.1:$WEB_SITE_PORT" SITE_API_URL="http://127.0.0.1:$WEB_SITE_PORT"
export ACTOGRAPH_SITE_API_URL=http://site:3801 WEB_VERSION=local
export WEB_PRIVACY_NOTICE_FR="Essai local avec données fictives uniquement."
export WEB_PRIVACY_NOTICE_EN="Local test with synthetic data only." WEB_PRIVACY_CONTACT=""
export WEB_INACTIVE_ACCOUNT_RETENTION_DAYS="" WEB_MAX_OBSERVATIONS_PER_USER=50
# No real accounts or external authentication on this stack.
export JWT_SECRET=isolated-local-test-only-never-use-for-real-data
compose=(docker compose --env-file /dev/null -p actograph-web-local -f docker/web/docker-compose.yml -f docker/web/docker-compose.local.yml)
case "${1:-up}" in
  up)
    "${compose[@]}" up -d --wait --build
    echo "$WEB_ORIGIN | student1@example.test | Test-Local-2026"
    ;;
  stop|start|ps|build|config) "${compose[@]}" "$1" ;;
  down) "${compose[@]}" down ;; # The dedicated volume survives.
  *) echo "Usage: $0 [up|stop|start|ps|build|config|down]" >&2; exit 2 ;;
esac
