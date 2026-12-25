#!/usr/bin/env bash
# Entry point for the service account's weekly timer. Only use the active revision.
set -euo pipefail
case "${1:-}" in
  test|prod) channel=$1 ;;
  *) exit 2 ;;
esac
base="$HOME/actograph-web/$channel"
cd -P "$base/current"
exec bash scripts/web/deploy-server.sh "$(cat "$base/current-tag")" backup
