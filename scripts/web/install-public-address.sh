#!/usr/bin/env bash
# Ouvre https://v3.actograph.io sur le serveur : certificat, vhost Apache et
# services de l'utilisateur sans session (sauvegarde planifiée). À lancer en
# root, une fois ; le relancer ne change rien de plus. Aucun autre site n'est
# modifié, et Apache est rechargé, pas redémarré.
# Usage : bash install-public-address.sh <utilisateur> [vhost]
set -euo pipefail
name=v3.actograph.io
user=${1:?utilisateur attendu}
source=${2:-"$(dirname "$0")/../../docker/web/apache-v3.conf.example"}
vhost="/etc/apache2/sites-available/$name.conf"
enabled="/etc/apache2/sites-enabled/$name.conf"

((EUID == 0)) || { echo 'À lancer en root (su -).' >&2; exit 1; }
id -- "$user" >/dev/null
grep -q "ServerName $name" "$source" || { echo "Vhost introuvable : $source" >&2; exit 1; }
apache2ctl configtest || { echo 'La configuration Apache actuelle est déjà en erreur : rien n’a été changé.' >&2; exit 1; }
modules=$(apache2ctl -M)
for module in proxy proxy_http headers setenvif ssl alias; do
    grep -q "^ ${module}_module" <<< "$modules" || { echo "Module Apache absent : $module. Rien n’a été changé." >&2; exit 1; }
done

echo "1/3 Certificat de $name"
certbot certonly --apache --non-interactive --keep-until-expiring --cert-name "$name" -d "$name"

echo "2/3 Vhost Apache"
previous=$(mktemp)
had_previous=false
[[ ! -f "$vhost" ]] || { cp -p -- "$vhost" "$previous"; had_previous=true; }
was_enabled=false
[[ ! -e "$enabled" ]] || was_enabled=true
undo() {
    if $had_previous; then cp -p -- "$previous" "$vhost"; else rm -f -- "$vhost"; fi
    $was_enabled || rm -f -- "$enabled"
}
install -m 644 -o root -g root -- "$source" "$vhost"
[[ -e "$enabled" ]] || ln -s "../sites-available/$name.conf" "$enabled"
if ! apache2ctl configtest || ! systemctl reload apache2; then
    undo
    apache2ctl configtest && systemctl reload apache2
    echo 'Vhost refusé par Apache : configuration précédente remise.' >&2
    exit 1
fi
rm -f -- "$previous"

echo "3/3 Services de $user sans session ouverte"
loginctl enable-linger "$user"

echo
echo "Terminé. $name répond maintenant ; il affichera une erreur 503 jusqu’à l’installation de l’application."
certbot certificates --cert-name "$name" 2>/dev/null | grep -E 'Domains|Expiry' || true
