# Shared host-side checks. Source from Bash.
check_private_file() {
    local path=$1 mode
    [[ "$path" = /* && -f "$path" && ! -L "$path" && -O "$path" && -s "$path" ]] || return 1
    mode=$(stat -c '%a' "$path") || return 1
    [[ "$mode" = 400 || "$mode" = 600 ]]
}

check_secret_file() {
    local path=$1
    check_private_file "$path" || return 1
    # OpenSSL rand -hex 32, with an optional final newline.
    [[ $(< "$path") =~ ^[[:xdigit:]]{64}$ ]]
}

check_postgres_secrets() {
    if ! check_secret_file "$DB_PASSWORD_FILE" ||
       ! check_secret_file "$POSTGRES_ADMIN_PASSWORD_FILE" ||
       [[ $(< "$DB_PASSWORD_FILE") = "$(< "$POSTGRES_ADMIN_PASSWORD_FILE")" ]]; then
        echo 'Provide two distinct absolute, owner-only PostgreSQL password files (openssl rand -hex 32)' >&2
        return 1
    fi
}

postgres_schema_check() {
    local result
    result=$("$@" psql --no-psqlrc --set ON_ERROR_STOP=1 -Atc \
      "SELECT count(*) > 0 AND to_regclass('public.observations') IS NOT NULL AND to_regclass('public.web_identities') IS NOT NULL AND to_regclass('public.web_sessions') IS NOT NULL AND (NOT bool_or(name = 'WebProjects1798160000000') OR (to_regclass('public.projects') IS NOT NULL AND to_regclass('public.project_members') IS NOT NULL)) FROM public.migrations_typeorm") || return 1
    if [[ "$result" != t ]]; then
        echo 'PostgreSQL web schema verification failed' >&2
        return 1
    fi
}
