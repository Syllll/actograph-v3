#!/usr/bin/env bash
# Libère le disque après une installation réussie. Ne garde que les images api
# et front des deux versions données : celle en service et la précédente, pour
# un retour arrière sans reconstruction. Les images des autres services de
# l’hôte, celle de PostgreSQL, les conteneurs et les volumes sont hors de portée.
#
# Usage : clean-images.sh PROJET VERSION_EN_SERVICE VERSION_PRÉCÉDENTE
set -euo pipefail
project=${1:?} current=${2:?} previous=${3:?}
[[ "$project" =~ ^actograph-web-(test|prod)$ && "$current" != "$previous" ]] || exit 2
# Cache de construction gardé, tous projets confondus : Docker ne dit pas à qui
# il appartient. Le plus ancien part en premier, et se refait au besoin.
cache_limit=10gb
status=0
for service in api front; do
    tags=$(docker image ls --format '{{.Tag}}' "$project-$service")
    for tag in $tags; do
        [[ "$tag" != "$current" && "$tag" != "$previous" && "$tag" != '<none>' ]] || continue
        # Sans --force : Docker refuse de retirer une image utilisée.
        docker image rm "$project-$service:$tag" >/dev/null || status=1
    done
done
# Images de ce projet restées sans nom après une reconstruction.
docker image prune --force --filter "label=com.docker.compose.project=$project" >/dev/null || status=1
docker buildx prune --force --max-used-space "$cache_limit" >/dev/null || status=1
exit "$status"
