#!/usr/bin/env bash
# Invoked only by the upstream image during first initialization.
(
    set -euo pipefail
    psql --no-psqlrc --set ON_ERROR_STOP=1 --username postgres --dbname postgres <<'SQL'
\getenv app_password ACTOGRAPH_DB_PASSWORD
SET log_statement = 'none';
SET log_min_error_statement = 'panic';
CREATE ROLE actograph LOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOREPLICATION PASSWORD :'app_password';
CREATE DATABASE actograph OWNER actograph;
REVOKE ALL ON DATABASE actograph FROM PUBLIC;
SQL
)
