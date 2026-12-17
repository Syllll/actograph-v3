#!/bin/sh
set -eu
DB_PASSWORD=$(cat /run/secrets/db_password)
: "${DB_PASSWORD:?missing database password}"
export DB_PASSWORD
exec setpriv --reuid=node --regid=node --clear-groups -- "$@"
