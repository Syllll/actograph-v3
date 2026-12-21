#!/usr/bin/env bash
# Reads an encrypted snapshot and uses a separate NEW docker volume.
set -euo pipefail
[[ $# == 3 && $1 =~ ^actograph-web-(test|prod|local)-api:[a-zA-Z0-9._-]+$ && $2 =~ ^actograph-recovery-[a-zA-Z0-9-]+$ && -f $3 ]] || {
    echo "Usage: $0 API_IMAGE actograph-recovery-NAME BACKUP.db.gz.gpg" >&2
    exit 1
}
if docker volume inspect "$2" >/dev/null 2>&1; then
    echo "Recovery volume already exists" >&2
    exit 1
fi
docker volume create "$2" >/dev/null
gpg --decrypt "$3" | gzip -dc | docker run --rm -i --network none \
   --mount "type=volume,src=$2,dst=/data" -e DB_NAME=/data/actograph-web.db "$1" node restore.cjs
echo "Restore verified in $2. No service switched."
