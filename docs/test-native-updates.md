# Canal privé ActoGraph Test sur Windows et macOS

## Premier lancement

Sur Windows x64, exécuter l’installateur signé par Symalgo Technologies. Sur Mac, décompresser l’archive de son architecture et déplacer **ActoGraph Test.app** dans Applications avant de la lancer. Les paquets Test utilisent un profil distinct de la version stable.

Choisir **Aide > À propos > Importer le fichier d’accès aux mises à jour** et sélectionner le fichier confidentiel remis séparément à la personne autorisée. L’application vérifie le manifeste signé avant de conserver l’accès. Une tentative invalide laisse l’accès précédent intact. Le même bouton permet de renouveler cet accès. Le mot de passe de lecture et la clé privée de signature restent hors des paquets et du dépôt.

À chaque démarrage, l’application vérifie le canal correspondant au binaire installé. Le téléchargement puis le redémarrage demandent chacun une confirmation. La fermeture sans installation conserve la version en cours. Un poste sans accès réseau reste utilisable.

## Construction et publication

| Système | Cible de publication | Fichier |
| --- | --- | --- |
| Windows x64 | `win32-x64` | `ActoGraph-Test-x64.exe` |
| Mac Intel | `darwin-x64` | `ActoGraph-Test-x64.zip` |
| Mac Apple Silicon | `darwin-arm64` | `ActoGraph-Test-arm64.zip` |
| [Linux x64](test-linux-updates.md) | `linux-x64` | `ActoGraph-Test-x86_64.AppImage` |

Le [workflow de publication](../.github/workflows/publish.yml) active le canal pour la cible `desktop-test`, par exemple `v3.1.6_desktop-test`, et les anciens tags `desktop-vX.Y.Z-test`. Chaque machine de compilation doit correspondre à l’architecture ciblée. Le workflow attend un environnement GitHub `desktop-test` avec les identifiants de signature Certum, le certificat Developer ID, les identifiants de notarisation et une destination de dépôt privée. Les secrets s’utilisent uniquement dans les étapes concernées. L’URL de dépôt HTTPS en écriture et son jeton sont distincts du serveur de lecture. Les paquets Test restent privés, même si le tag demande également la version stable.

Pour une construction locale sur le système cible, aligner les versions de l’API et du front dans une copie propre, charger les mêmes paramètres de signature que dans le workflow puis exécuter `ACTOGRAPH_TEST_UPDATES=1 bash scripts/build-desktop-test.sh`. Sur Windows, utiliser Git Bash. Le script contrôle le nom du paquet et l’architecture de l’exécutable. Pour chaque lot, vérifier les signatures natives avant de transférer le paquet et son fichier `.json` vers le poste de publication. Comparer le SHA du commit et l’empreinte au journal de compilation.

Le serveur distribue chaque version sous `/srv/actograph-test/<cible>/<version>/`. Pour promouvoir un paquet qualifié, indiquer son dossier, le compte SSH de publication, la clé privée Ed25519 conservée localement et la cible du tableau.

```bash
node scripts/desktop-test/publish.mjs "$PACKAGE_DIR" "$SSH_HOST" "$SIGNING_KEY_FILE" "$TARGET"
```

La commande vérifie l’empreinte, la plateforme, la version et le nom du paquet. Elle signe le manifeste et remplace `current.json` après transfert et contrôle du fichier. Le client refuse un manifeste d’un autre canal, une signature invalide, une redirection, une version antérieure ou une empreinte incorrecte.

## Recette native

Sur chaque architecture, installer une version A, créer une chronique fictive et noter ses relevés. Vérifier la détection de B, le refus du téléchargement, la fermeture sans installation, puis l’installation confirmée. Après relance, contrôler la version, la chronique et les données témoins de la stable. Rejouer avec un accès révoqué et un téléchargement interrompu.

- Windows utilise Authenticode puis l’installateur NSIS. Vérifier la signature de l’éditeur, la relance et le nettoyage du fichier temporaire au démarrage suivant.
- macOS utilise Squirrel après confirmation. Un serveur temporaire lié à la boucle locale lui transmet uniquement le ZIP vérifié. Vérifier la signature Developer ID, la notarisation et la relance depuis Applications. L’API locale reste active jusqu’au signal natif de préparation.
- Les essais automatisés avec fonctions natives simulées complètent cette recette. Ils ne valident pas la signature des paquets ou leur installation effective sur les trois systèmes.
