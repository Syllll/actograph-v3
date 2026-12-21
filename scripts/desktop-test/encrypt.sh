#!/usr/bin/env bash
set -euo pipefail
umask 077
key=scripts/desktop-test/transport.asc
dir=front/dist/electron/Packaged
shopt -s nullglob
files=("$dir"/ActoGraph-Test-*.{exe,zip,AppImage})
[[ ${#files[@]} = 1 ]]
name=${files[0]##*/}
# Encrypt each file separately to avoid unpacking a remote archive on the signing host.
mkdir sealed
# A fresh runner may not have a GnuPG home, even with --recipient-file.
# Use a relative path so both native Windows and Git Bash can resolve it.
keyring=$(mktemp -d .transport-XXXXXXXX)
trap 'rm -rf -- "$keyring"' EXIT
for file in "$name" "$name.json"; do
    gpg --homedir "$keyring" --batch --no-options --no-emit-version --compress-algo none \
        --output "sealed/$file.gpg" --recipient-file "$key" --encrypt "$dir/$file"
done
