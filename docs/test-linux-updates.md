# Mises à jour privées d’ActoGraph Test sous Linux x64

Le raccourci **ActoGraph Test** utilise `~/Applications/ActoGraph-Test-x86_64.AppImage` et le mode d’extraction intégré, compatible avec les postes sans montage FUSE. Conserver ce nom de fichier. La version 3.1.3, les exécutables décompressés et les paquets construits sans option de mise à jour restent hors ligne.

Au lancement, le processus principal vérifie le canal privé. Le testeur accepte d’abord de voir la mise à jour, puis choisit de la télécharger et de redémarrer. Fermer sans installer conserve la version en cours. Les chroniques et la session restent dans le profil ActoGraph Test. En cas de problème réseau, l’application reste utilisable et réessaie au lancement suivant. Consulter `Logs/main.log` dans le profil pour le diagnostic.

## Publier une version

Utiliser une copie de travail propre du commit à distribuer. Dans cette copie seulement, aligner `front/package.json` et `api/package.json` sur une version numérique strictement croissante du canal Test. La production garde sa numérotation. Les scripts se lancent depuis la racine du dépôt.

```bash
ACTOGRAPH_TEST_UPDATES=1 bash scripts/build-desktop-test.sh
package=front/dist/electron/Packaged
unshare -Urn sh -c 'ip link set lo up && exec node e2e/web/desktop-test.cjs "$1"' test "$package/linux-unpacked"
node scripts/desktop-test/publish-linux.mjs "$package" "$SSH_HOST" "$SIGNING_KEY_FILE"
```

Le compte SSH de publication doit pouvoir écrire dans `/srv/actograph-test/linux-x64`. Le serveur utilise [cette configuration Apache](../scripts/desktop-test/apache.conf) sur le seul hôte HTTPS `test-web-api.actograph.io`. Les fichiers sont lisibles par le groupe Apache. Conserver le bit setgid sur les répertoires. La commande de publication vérifie l’empreinte sur le serveur, refuse de réutiliser une version et remplace `current.json` en dernier, sous verrou. Le tag GitHub Test seul ne promeut aucune mise à jour.

Conserver la clé privée Ed25519 hors du dépôt et du serveur de téléchargement. La clé publique est intégrée à la compilation. Le client vérifie la signature du manifeste, le produit, la cible Linux x64, la version, la taille et le SHA-256. Les chemins de téléchargement sont construits localement et toute redirection est refusée. Le navigateur Electron reste limité à l’API locale. La version stable garde son fournisseur GitHub.

## Installer et vérifier

Pour une première installation, fournir une AppImage validée et un fichier de lecture confidentiel contenant le mot de passe hexadécimal du lecteur HTTP `linux`. Seul son hachage figure dans `/etc/apache2/desktop-test.htpasswd`. Le fichier local `update-reader` est privé et distinct de la clé de signature. Pour révoquer l’accès, changer le mot de passe côté serveur et renouveler le fichier des postes autorisés.

```bash
bash scripts/desktop-test/install-linux.sh "$APPIMAGE_FILE" "$READER_FILE"
node e2e/web/desktop-update.cjs "$PREVIOUS_APPIMAGE" "$READER_FILE" "$package/ActoGraph-Test-x86_64.AppImage.json"
```

Le scénario en ligne utilise deux versions, un profil jetable, Xvfb et une chronique fictive. Pour retirer un candidat, suspendre la lecture de son manifeste, puis publier une version corrigée de numéro supérieur. Garder le paquet précédent et sauvegarder le profil fermé avant toute restauration manuelle, en particulier après une migration SQLite.
