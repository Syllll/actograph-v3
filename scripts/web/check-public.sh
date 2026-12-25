#!/usr/bin/env bash
# Contrôle ActoGraph web depuis Internet, sans compte et sans rien modifier.
# Usage : bash scripts/web/check-public.sh [--before] [origine] [API du site]
#   --before : avant la mise en ligne, ne contrôle que le site et le certificat.
set -uo pipefail
before=false
[[ "${1:-}" != --before ]] || { before=true; shift; }
origin=${1:-https://v3.actograph.io}
site=${2:-https://api.actograph.io}
failures=0
get() { curl --silent --max-time 15 "$@"; }
status() { get --output /dev/null --write-out '%{http_code}' "$@"; }
check() { # libellé, attendu, obtenu
    if [[ "$3" = "$2" ]]; then echo "OK      $1"; else echo "ÉCHEC   $1 (attendu : $2, obtenu : ${3:-rien})"; failures=$((failures + 1)); fi
}

check 'Le site vérifie les licences (401 sans compte)' 401 "$(status "$site/licenses/web-access")"
allowed=$(get --request OPTIONS --include --header "Origin: $origin" \
    --header 'Access-Control-Request-Method: POST' --header 'Access-Control-Request-Headers: content-type' \
    "$site/auth/login" | tr -d '\r' | awk 'tolower($1) == "access-control-allow-origin:" { print $2 }')
check "Le site accepte les connexions venant de $origin (CORS)" "$origin" "$allowed"
get --output /dev/null "$origin/"
check 'Certificat valable pour cette adresse' 0 "$?"

if ! $before; then
    check 'Page de l’application' 200 "$(status "$origin/")"
    check 'API de l’application' hi "$(get "$origin/api/security/say-hi")"
    check 'Redirection de http vers https' "$origin/" \
        "$(get --output /dev/null --write-out '%{redirect_url}' "http://${origin#https://}/")"
    check 'API fermée sans connexion' 401 "$(status "$origin/api/users/current")"
    case $(status "$origin/.well-known/oauth-protected-resource/api/mcp") in
        404) echo 'INFO    Accès des applications d’IA (MCP) fermé : MCP_PUBLIC_URL est vide' ;;
        200)
            check 'Découverte MCP, serveur d’accord' 200 "$(status "$origin/.well-known/oauth-authorization-server/api")"
            check 'MCP refuse une demande sans accord' 401 "$(status --request POST "$origin/api/mcp")"
            ;;
        *) check 'Découverte MCP' '200 ou 404' 'autre réponse' ;;
    esac
fi
if ((failures)); then echo "$failures contrôle(s) en échec"; exit 1; fi
echo 'Tout est bon.'
