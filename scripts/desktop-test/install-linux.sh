#!/usr/bin/env bash
# First installation only. Supply the verified AppImage and the private reader file.
set -euo pipefail
cd "$(dirname "$0")/../.."
: "${1:?Pass the initial AppImage}" "${2:?Pass the reader file}"
[[ $(uname -sm) == 'Linux x86_64' ]]
[[ $(basename "$1") == ActoGraph-Test-x86_64.AppImage ]]
grep -qxE '[a-f0-9]{64}' "$2"
profile="${XDG_CONFIG_HOME:-$HOME/.config}/ActoGraph Test"
dest="$HOME/Applications/ActoGraph-Test-x86_64.AppImage"
data="${XDG_DATA_HOME:-$HOME/.local/share}"
entry="$data/applications/actograph-test.desktop"
icon="$data/icons/actograph-test.png"
for item in "$dest" "$entry" "$icon" "$profile/update-reader"; do
  if [[ -e "$item" || -L "$item" ]]; then echo "Already installed: $item" >&2; exit 1; fi
done
[[ ! -L "$profile" ]]
mkdir -p "$(dirname "$entry")" "$(dirname "$icon")" "$(dirname "$dest")"
mkdir -p -m 700 "$profile"
install -m 600 "$2" "$profile/update-reader"
install -m 755 "$1" "$dest"
install -m 644 front/src-electron/icons/icon.png "$icon"
cat > "$entry" <<DESKTOP
[Desktop Entry]
Type=Application
Name=ActoGraph Test
Comment=ActoGraph, canal de test privé
Exec=/usr/bin/env APPIMAGE_EXTRACT_AND_RUN=1 "$dest"
Icon=$icon
Terminal=false
Categories=Science;
DESKTOP
