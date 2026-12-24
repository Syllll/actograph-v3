# Canal privé ActoGraph Test sur Windows et macOS

## Premier lancement

Sur Windows x64, exécuter l’installateur signé par Symalgo Technologies. Sur Mac, décompresser l’archive de son architecture et déplacer **ActoGraph Test.app** dans Applications avant de la lancer. Les paquets Test utilisent un profil et une base distincts de la version stable. Les fichiers de chroniques vont dans le même dossier `Documents/Actograph` et le cloud est le même. Jusqu’à la 3.1.7, ils allaient dans `Documents/ActoGraph Test`, qui reste en place.

À partir de la 3.1.7, ouvrir le lien privé correspondant au poste, installer et lancer **ActoGraph Test**. Le bandeau orange « VERSION DE TEST » apparaît en haut de la fenêtre. La recherche de mises à jour est active dès cette première ouverture, sans fichier à importer ni identifiant à saisir. Conserver les liens dans l’équipe. Toute personne détenant l’un de ces liens peut télécharger le paquet correspondant.

À chaque démarrage, l’application vérifie le canal correspondant au binaire installé. Une mise à jour ouvre directement la fenêtre qui présente [ses nouveautés](features/historique-des-versions.md). Le téléchargement puis le redémarrage demandent chacun une confirmation. La fermeture sans installation conserve la version en cours. Un poste sans accès réseau reste utilisable.

## Construction et publication

Avant le tag, commiter sur `main` l’[entrée de changelog](deployment.md#changelog-obligatoire) `changelog/X.Y.Z.json` de la version : sans elle, le workflow refuse le tag.

| Système | Cible de publication | Fichier |
| --- | --- | --- |
| Windows x64 | `win32-x64` | `ActoGraph-Test-x64.exe` |
| Mac Intel | `darwin-x64` | `ActoGraph-Test-x64.zip` |
| Mac Apple Silicon | `darwin-arm64` | `ActoGraph-Test-arm64.zip` |
| [Linux x64](test-linux-updates.md) | `linux-x64` | `ActoGraph-Test-x86_64.AppImage` |

Le [workflow de publication](../.github/workflows/publish.yml) traite la [cible `desktop-test`](deployment.md#choisir-une-cible-et-un-canal). L’environnement GitHub `desktop-test` autorise tous les tags `v*_desktop-test`. Le job `authorize-test` exige que le commit appartienne à `main`. Pour Windows et Mac, la signature Certum, Developer ID et la notarisation utilisent les identités existantes de `deploy`. Les étapes de configuration métier et de diffusion de la stable ne s’exécutent pas pour Test.

Les installateurs et leurs métadonnées sont chiffrés sur chaque machine de compilation avec [la clé publique de transport](../scripts/desktop-test/transport.asc). GitHub conserve uniquement les fichiers chiffrés pendant un jour. La clé privée de déchiffrement reste sur le poste de publication, distincte de la clé de signature des mises à jour et des liens de téléchargement. Ne jamais déposer ces secrets dans Git ou dans une release publique.

Après succès du workflow, récupérer les fichiers dans un dossier privé vide. `RUN_ID` désigne l’exécution du tag et `TRANSPORT_HOME` le trousseau GnuPG local protégé. En cas de relance, ne retenir que la tentative validée pour chaque architecture.

```bash
umask 077
gh run download "$RUN_ID" --pattern 'sealed-test-*' --dir "$PACKAGE_DIR"
for item in "$PACKAGE_DIR"/sealed-test-*/*.gpg; do
  gpg --homedir "$TRANSPORT_HOME" --batch --output "${item%.gpg}" --decrypt "$item" || exit 1
done
```

Pour chaque plateforme, comparer le tag, le SHA Git, le numéro d’exécution, le nom, la taille et la somme SHA-256 aux journaux GitHub. Vérifier la signature Windows, la notarisation Mac et le bandeau orange « VERSION DE TEST ». Désigner ensuite par `PACKAGE_DIR` le sous-dossier de la plateforme contenant le paquet déchiffré et son fichier `.json`. Comparer aussi `feedHash` à l’empreinte SHA-256 du champ `feed` du fichier JSON déchiffré. Après signature, contrôler le lien d’installation, la signature de `current.json`, les octets téléchargés et le refus de lecture sans lien valide.

Pour une construction locale sur le système cible, aligner les versions de l’API et du front dans une copie propre, charger les mêmes paramètres de signature que dans le workflow puis exécuter `ACTOGRAPH_TEST_UPDATES=1 bash scripts/build-desktop-test.sh`. Sur Windows, utiliser Git Bash. Le script contrôle le nom du paquet et l’architecture de l’exécutable. Pour chaque lot, vérifier les signatures natives avant de transférer le paquet et son fichier `.json` vers le poste de publication. Comparer le SHA du commit et l’empreinte au journal de compilation.

Le serveur distribue chaque version sous `/srv/actograph-test/<cible>/<version>/`. Pour promouvoir un paquet qualifié, indiquer son dossier, le compte SSH de publication, la clé privée Ed25519 conservée localement et la cible du tableau.

```bash
node scripts/desktop-test/publish.mjs "$PACKAGE_DIR" "$SSH_HOST" "$SIGNING_KEY_FILE" "$TARGET"
```

La commande vérifie l’empreinte, la plateforme, la version et le nom du paquet. Elle signe le manifeste et remplace `current.json` après transfert et contrôle du fichier. Le client refuse un manifeste d’un autre canal, une signature invalide, une redirection, une version antérieure ou une empreinte incorrecte.

## Transmettre les liens et maintenir les anciennes installations

La compilation génère un chemin aléatoire par paquet dans le processus principal Electron. Le fichier de métadonnées chiffré le contient aussi. Seule son empreinte figure dans les logs de compilation. Le chemin donne un accès en lecture et ne permet pas de publier une mise à jour. La signature Ed25519 du manifeste, l’empreinte du paquet et les signatures natives restent obligatoires.

Installer la [configuration Apache](../scripts/desktop-test/apache.conf) sur le seul hôte HTTPS Test et ajouter `env=!actograph_test_link` à sa directive `CustomLog` pour exclure les liens des journaux d’accès. Vérifier la syntaxe avant rechargement. Les liens ne donnent accès ni aux répertoires ni aux autres plateformes. L’ancien chemin conserve l’authentification des clients Linux 3.1.6 et antérieurs déjà configurés.

Après publication, transmettre le lien de `install-url.txt` du système concerné par message privé. Ne jamais le publier dans Git, une issue ou une release. Les fichiers d’une version sont immuables. Chaque nouvelle promotion ajoute des liens physiques vers le paquet dans les dossiers des versions antérieures du même canal, puis remplace leur manifeste. Une ancienne installation peut ainsi passer directement à la dernière version même après plusieurs versions ignorées.

Pour révoquer un lien, retirer son dossier `links/feed-…` de la zone servie. Les clients qui utilisent encore ce lien doivent réinstaller depuis un lien valide. La révocation ne retire pas les paquets déjà téléchargés.

## Recette native

Sur chaque architecture, installer une version A, créer une chronique fictive et noter ses relevés. Vérifier la détection de B, les nouveautés affichées, le report par « Plus tard » et son rappel à l’accueil, la fermeture sans installation, puis l’installation confirmée. Après relance, contrôler la version, la chronique et les données témoins de la stable. Rejouer avec un accès révoqué et un téléchargement interrompu.

- Windows utilise Authenticode puis l’installateur NSIS. Vérifier la signature de l’éditeur, la relance et le nettoyage du fichier temporaire au démarrage suivant.
- macOS utilise Squirrel après confirmation. Un serveur temporaire lié à la boucle locale lui transmet uniquement le ZIP vérifié. Vérifier la signature Developer ID, la notarisation et la relance depuis Applications. L’API locale reste active jusqu’au signal natif de préparation.
- Les essais automatisés avec fonctions natives simulées complètent cette recette. Ils ne valident pas la signature des paquets ou leur installation effective sur les trois systèmes.
