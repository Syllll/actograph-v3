#!/usr/bin/env bash
# Seule commande permise à la clé SSH de déploiement de GitHub (« forced
# command » de authorized_keys). Elle reçoit une étiquette et un commit, jamais
# de code : le serveur lit lui-même le dépôt public et n'installe qu'une version
# étiquetée, présente sur main et plus récente que celle en ligne.
# Copie installée hors des versions : ~/actograph-web/bin/deploy-gate.sh. Une
# livraison ne la remplace pas. Voir docs/deployment.md.
#
# Usage : deploy-gate.sh CANAL, avec SSH_ORIGINAL_COMMAND="deploy ÉTIQUETTE COMMIT"
#         (ou "check", qui ne change rien).
set -euo pipefail
export LC_ALL=C PATH=/usr/local/sbin:/usr/local/bin:/usr/sbin:/usr/bin:/sbin:/bin:/snap/bin
umask 077
channel=${1:?}
base="$HOME/actograph-web/$channel"
source_url=${ACTOGRAPH_GATE_SOURCE:-https://github.com/Syllll/actograph-v3.git}
mirror="$HOME/actograph-web/source.git"
logs="$base/deploy-logs"
# La sortie part dans un journal GitHub public : le détail reste sur le serveur.
say() { printf '%s\n' "$*"; }
refuse() { say "Refused: $*"; exit 1; }

[[ "$channel" = prod || "$channel" = test ]] || refuse 'unknown channel'
[[ -d "$base" && -f "$base/current-tag" ]] || refuse 'this channel has no installed version; the first one is installed by hand'

request=${SSH_ORIGINAL_COMMAND:-}
if [[ "$request" = check ]]; then
    say "Ready. Installed: $(< "$base/current-tag")"
    exit 0
fi
# Aucun autre caractère n'est accepté, donc rien à interpréter ensuite.
[[ "$request" =~ ^deploy\ ([a-z0-9._-]{1,100})\ ([0-9a-f]{40})$ ]] || refuse 'expected "deploy TAG COMMIT" or "check"'
tag=${BASH_REMATCH[1]} commit=${BASH_REMATCH[2]}

number='(0|[1-9][0-9]{0,5})'
version_of() {
    if [[ "$1" =~ ^v($number\.$number\.$number)_([a-z-]+(_[a-z-]+)*)$ && "_${BASH_REMATCH[5]}_" = *_web_* ]]; then
        [[ "$channel" = prod ]] || return 1
    elif [[ "$1" =~ ^web-v($number\.$number\.$number)-(test|prod)$ ]]; then
        [[ "${BASH_REMATCH[5]}" = "$channel" ]] || return 1
    else
        return 1
    fi
    printf '%s\n' "${BASH_REMATCH[1]}"
}
version=$(version_of "$tag") || refuse 'not a web tag of this channel'
current_tag=$(< "$base/current-tag")
[[ "$tag" != "$current_tag" ]] || { say "Already installed: $tag"; exit 0; }
current=$(version_of "$current_tag") || refuse 'the installed version cannot be read'
newest=$(printf '%s\n%s\n' "$current" "$version" | sort -V | tail -n 1)
[[ "$version" != "$current" && "$newest" = "$version" ]] ||
    refuse "$version is not newer than the installed $current; go back by hand"

exec 8>"$base/deploy-gate.lock"
flock -n 8 || refuse 'another deployment is in progress'
free=$(df --output=avail -k -- "$base" | tail -n 1)
(( free > 8 * 1024 * 1024 )) || refuse 'less than 8 GB free on the server'
mkdir -p -- "$logs" "$base/releases"
log="$logs/$(date -u +%Y%m%dT%H%M%SZ)-$version.log"

[[ -d "$mirror" ]] || git init --quiet --bare "$mirror" >> "$log" 2>&1
git -C "$mirror" fetch --quiet --no-tags --force "$source_url" \
    refs/heads/main:refs/heads/main "refs/tags/$tag:refs/tags/$tag" >> "$log" 2>&1 ||
    refuse 'this tag cannot be read from the public repository'
[[ $(git -C "$mirror" rev-parse --verify --quiet "refs/tags/$tag^{commit}") = "$commit" ]] ||
    refuse 'the tag points to another commit'
git -C "$mirror" merge-base --is-ancestor "$commit" refs/heads/main ||
    refuse 'this commit is not on main'

release=$(mktemp -d "$base/releases/$commit-XXXXXXXX")
(umask 022 && git -C "$mirror" archive "$commit" | tar -xf - -C "$release") >> "$log" 2>&1 ||
    refuse "cannot prepare the release, see $(basename "$log") on the server"

say "Installing $tag. The database is backed up first."
cd "$release"
# Détaché : une coupure de la connexion n'interrompt pas une livraison commencée,
# qui garde le verrou jusqu'à sa fin.
setsid bash scripts/web/deploy-server.sh "$tag" >> "$log" 2>&1 < /dev/null &
pid=$!
while kill -0 "$pid" 2>/dev/null; do
    sleep "${ACTOGRAPH_GATE_PAUSE:-15}"
    say 'In progress'
done
if wait "$pid"; then
    say "Installed: $tag"
else
    say "Failed: $tag. See $(basename "$log") on the server. Installed version recorded: $(< "$base/current-tag")"
    exit 1
fi
