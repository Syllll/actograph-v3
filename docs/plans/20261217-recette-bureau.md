# ActoGraph Test

État du 21 décembre 2026. **ActoGraph Test** est le nom de la version de test du bureau. Elle sert à comparer les mêmes parcours avec [ActoGraph Étudiant en ligne](../web.md). La première installation est manuelle et réservée aux données fictives. Les paquets Linux x64 configurés pour le [canal privé](../test-linux-updates.md) proposent les mises à jour au lancement. Le bureau stable, sa préversion historique et le mobile conservent leurs circuits de distribution.

## Ordre et état de réalisation

| Lot | Réalisation locale | Vérifications avant diffusion |
|---|---|---|
| R0. Référence | Compilation du bureau stable, tests du cycle de vie de l’API native et de son bundle | Rejouer le parcours sur les OS et architectures distribués |
| R1. Isolation | Nom, identifiant, stockage, API, accès étudiant, désactivation du réseau distant et des mises à jour automatiques, paquet Linux | Tester la coexistence et les installations successives avec la stable sur chaque système |
| R2. Distribution | Tag dédié, construction, contrôles et remise privée préparés dans le [workflow](../../.github/workflows/publish.yml) | Fournir signature et stockage privé, tester une vraie livraison limitée à des testeurs habilités |
| R3. Mise à jour privée | Linux x64, transition 3.1.4 vers 3.1.5 vérifiée avec une chronique fictive | [Windows x64, Mac Intel et Apple Silicon](../test-native-updates.md) implémentés, qualification native en attente |

## R0 et R1. Construire localement

Depuis un clone propre avec les prérequis du [build Electron](../electron-desktop-build.md), lancer les deux commandes dans des copies de travail distinctes si les deux sorties doivent être conservées. Quasar réutilise `front/dist/electron`. Les scripts exécutent la construction sans publication. Une distribution de test traçable demande une révision enregistrée et un arbre de sources propre.

```bash
bash scripts/build-electron.sh
bash scripts/build-desktop-test.sh
```

Le [script Test](../../scripts/build-desktop-test.sh) sélectionne `ACTOGRAPH_DESKTOP_CHANNEL=test`, utilise le SHA Git complet et contrôle le résultat avec [desktop-test.mjs](../../scripts/desktop-test.mjs). L’installateur `ActoGraph-Test-<architecture>` et son manifeste `.json` sont dans `front/dist/electron/Packaged/`. Comparer le SHA-256, la version, le SHA source, la taille et la plateforme. Le champ `tag` du manifeste local indique le nom prévu, sa présence ne crée aucune référence Git.

| Point de contrôle | ActoGraph Test |
|---|---|
| Produit | `com.symalgo.actograph-v3.test`, paquet `actograph-test`, titre Test, version et révision visibles. [Configuration](../../front/quasar.config.js) |
| Données | Profil Chromium, session, préférences, journaux, accès, autosaves et base SQLite dédiés. Dossier `Documents/ActoGraph Test` avec repli sous le profil. [Chemins](../../front/src-electron/test-desktop-paths.ts) et [processus principal](../../front/src-electron/electron-main.ts) |
| API | Port dynamique sur la boucle locale, jeton éphémère, validation des chemins, aucun import de l’ancien accès. Le fichier embarqué contient le canal et les deux paramètres SQLite. [Contrôles](../../api/config/desktop-test.ts) |
| Services | Accès étudiant local. Commandes Cloud, activation professionnelle et recherche, téléchargement et installation de mises à jour désactivés. Le paquet ne contient aucun fournisseur de mise à jour. Utiliser uniquement des fichiers de test dans les dialogues natifs. |

Le [test Linux hors ligne](../../e2e/web/desktop-test.cjs) utilise Playwright, Xvfb et un espace réseau limité à la boucle locale. Il prépare un profil temporaire et des fichiers témoins stables. Après installation des dépendances de `e2e/web`, l’exécuter depuis la racine sur le paquet décompressé.

```bash
unshare -Urn sh -c 'ip link set lo up && exec node e2e/web/desktop-test.cjs "$1"' actograph-test front/dist/electron/Packaged/linux-unpacked
```

## R2. Construire, signer et distribuer

Prévisualiser avec `bash scripts/publish.sh test desktop 3.1.4`. Le [guide des tags](../deployment.md#choisir-une-cible-et-un-canal) explique la publication. Le tag `desktop-vX.Y.Z-test` ne passe par aucun magasin mobile, service web ou GitHub Release. Le workflow applique la version aux manifestes de la copie de compilation. Les secrets du validateur de licences et les fichiers de configuration habituels du bureau sont exclus de ce canal.

1. Protéger les tags et l’environnement GitHub `desktop-test`, limiter les approbations et placer les accès de signature dans l’environnement approprié. Le dépôt étant public, ne jamais écrire de données privées dans les journaux ou fichiers suivis.
2. Préparer les certificats et contrôles de signature de Windows x64, de notarisation et de Gatekeeper sur macOS x64 et arm64. Contrôler aussi le paquet AppImage Linux x64. Ne diffuser que les cibles qualifiées.
3. Définir `DESKTOP_TEST_UPLOAD_URL` comme variable et `DESKTOP_TEST_UPLOAD_TOKEN` comme secret de cet environnement. Le stockage privé doit accepter un PUT HTTPS avec authentification Bearer et `If-None-Match: *`, refuser les réécritures et protéger aussi les lectures. Chaque installateur et son manifeste sont déposés sous `<base>/<tag>/<sha>/<nom>`. Tester le refus d’accès anonyme, la rétention et le retrait d’une version.
4. Promouvoir la version auprès des testeurs une fois toutes les architectures validées. La présence d’un fichier dans le stockage ne suffit pas à valider la livraison. Le workflow Test n’expose aucun paquet par les artefacts publics Actions. Il ne distribue pas de mise à jour automatique.

## R3. Canal Linux x64 et extension aux autres plateformes

Le [guide du canal Linux](../test-linux-updates.md) décrit le flux déployé. Les contrôles R1 sans réseau restent valides par défaut. La variante Linux activée utilise le contrôleur d’installation existant et un transport HTTPS Node distinct du navigateur. Le manifeste signé couvre l’empreinte du fichier. Le téléchargement est intégral, sans blockmap. Le [guide Windows et macOS](../test-native-updates.md) détaille les contrôles natifs des trois autres cibles. Leur première diffusion et la recette de bout en bout restent à réaliser.

1. **Préparer le serveur.** Choisir une origine HTTPS privée et indépendante du web étudiant et des Releases GitHub. Protéger les métadonnées, les binaires et les blockmaps par le même contrôle d’accès. Valider sur les postes de test le mécanisme d’accès de l’updater, par exemple une autorisation à durée limitée obtenue par le poste. Garder tout secret de publication dans la CI.
2. **Figer le fournisseur dans le paquet.** Configurer le fournisseur générique et son origine dans la variante recette avec mises à jour. Séparer le cache de téléchargement et fixer `allowDowngrade = false` après la configuration du canal. Limiter les requêtes à l’origine et au chemin recette autorisés, y compris pour les URL issues des métadonnées et les redirections. En cas d’échec, afficher une erreur et garder la version installée.
3. **Versionner et publier.** Allouer une séquence de versions numériques croissantes propre à la recette. Appliquer la version aux deux manifestes uniquement dans le checkout de build. Préparer un dossier immuable par version avec artefacts signés, empreintes, blockmaps utilisés et YAML par plateforme. Vérifier le ciblage OS et architecture, dont les deux architectures macOS. Tester les URL et les droits en zone de préparation. Promouvoir les métadonnées après avoir rendu tous leurs fichiers disponibles, en conservant le dernier paquet validé pour le retour manuel.
4. **Réutiliser le parcours d’installation.** La recette recherche les mises à jour sur son flux et demande l’accord avant téléchargement et installation. Le contrôleur attend la préparation native sur macOS et l’arrêt propre de NestJS avant installation. Un téléchargement seul laisse la version en place à la fermeture. Vérifier l’intégrité du fichier et la signature native applicable avant l’installation. [Contrôleur](../../front/src-electron/update-controller.ts) · [Essais du mécanisme natif](../reviews/2026-10-12-desktop-updater.md)

**Acceptation.** Installer manuellement une recette A avec flux, puis publier B et vérifier la mise à jour sur chaque cible. Après relance, B retrouve le profil et les chroniques de A, la stable témoin conserve ses données et les deux produits proposent uniquement leur propre flux. Vérifier aussi un accès expiré, un fichier corrompu ou incomplet, une URL hors flux, une version inférieure, l’arrêt après téléchargement et la reprise après une interruption. Le dernier paquet valide continue de démarrer. Les mécanismes de distribution manuelle de R2 permettent d’amorcer la première installation avec flux.

## Non-régression avec les lots web

Sur le même SHA, construire le front partagé avec `quasar build -m spa` (routeur hash) et avec `quasar build -m electron --publish never`. La SPA utilise le pont navigateur `window.api` et l’API NestJS en mode web sur une base SQLite de test. Le bureau packagé utilise le preload, son API locale et sa propre base. Rejouer les tests des modules partagés et les scénarios touchés sur les deux cibles, sur des copies indépendantes des mêmes fichiers synthétiques. [Guide web](../web.md) · [Parcours bureau](../desktop.md)

```bash
yarn build:packages
(cd packages/core && yarn test --runInBand)
(cd packages/graph && yarn test --runInBand)
(cd api && yarn lint && yarn test --runInBand)
(cd front && yarn lint && yarn typecheck && yarn test --runInBand)
(cd front && VUE_ROUTER_MODE=hash API_URL=http://localhost:3236 npx quasar build -m spa)
(cd front && npx quasar build -m electron --publish never)
```

| Lots web | Contrôle du bureau packagé |
| --- | --- |
| 1 et 4. Démarrage, routes et session | Ouvrir la passerelle bureau, activer l’accès étudiant local, fermer et relancer, puis contrôler le filigrane. Le bureau utilise son preload sans pont web ni échange de jeton du site. |
| 2. Pont de fichiers | Ouvrir et enregistrer avec les dialogues natifs. Rejouer l’import et l’export `.jchronic`, les échanges tabulaires et l’export du graphe touchés. |
| 3 et 9. API, quotas, compte et migrations | Vérifier le mode bureau, la limite d’import du bureau et les routes locales. Exécuter `yarn test:desktop` dans `api` pour le lot 3. Qualifier les migrations SQLite en création et depuis l’état précédent dans les deux modes. Les quotas web et la purge des comptes restent réservés au mode web. |
| 5 et 6. Vidéo et multi-onglets | Lire une vidéo locale en `file://`, ouvrir les fenêtres détachées vidéo, boutons et mini-graphe, puis vérifier leur synchronisation, leur fermeture et l’horodatage des relevés. |
| 7. Habillage étudiant | Vérifier les libellés, le bandeau et le filigrane du bureau dans les deux langues. Le titre Test s’affiche sur cette seule variante. |
| 8 et 10. Déploiement et recette de bout en bout | Simuler les déclencheurs et vérifier que `web-v*` active uniquement la livraison web. Au même SHA que le test navigateur, rejouer démarrage, création, protocole, relevés, import/export, graphe et statistiques sur le paquet Electron. |

## Matrice avant diffusion

| Parcours | Résultat attendu |
| --- | --- |
| Bureau hors ligne | Sur un profil vierge, démarrer, activer l’accès étudiant, créer une chronique, saisir des relevés ponctuels et continus, enregistrer, fermer et rouvrir. Rejouer la reprise de veille, une erreur récupérable du backend et la restauration d’un autosave. L’API écoute uniquement sur loopback, le contrôle de santé réussit et une requête locale sans jeton est refusée. |
| Coexistence | Sur des données synthétiques, installer stable puis recette et recommencer dans l’ordre inverse. Lancer les deux dans la même session, réinstaller et désinstaller la recette. Vérifier les raccourcis, les ports, les verrous, les sessions, les dossiers, les préférences et les autosaves. Une ancienne licence factice reste ignorée en recette. Comparer les fichiers témoins stables avant et après, application stable arrêtée. |
| Données et migrations | Créer un profil neuf et préparer séparément un profil recette de la version précédente. Démarrer le candidat sur une copie de la base arrêtée, contrôler l’historique des migrations, ouvrir et modifier les chroniques, puis exporter. Simuler un échec et appliquer la restauration. |
| Distribution et mises à jour | Vérifier le premier lancement natif de chaque paquet distribué, son SHA-256 et la signature applicable. En installation manuelle, observer l’absence d’appel à un fournisseur au démarrage et à la fermeture. Avec le flux, jouer la transition A vers B et contrôler la séparation des flux dans les deux sens. |

Consigner l’OS, l’architecture, les versions, le SHA, les fichiers de test et le résultat. Garder des preuves dépourvues de données client ou d’identifiants. Bloquer la diffusion en cas de contact de la recette avec les services de production, de lecture ou d’écriture de données stables par la recette, d’échec d’installation, de perte de données ou de régression du parcours bureau concerné. Conserver le dernier paquet recette validé pour chacune des cibles.

## Retrait et restauration

1. Suspendre la diffusion du candidat dans l’espace privé et retirer ses métadonnées du flux. Demander aux testeurs concernés de fermer la recette. Prévoir un retour manuel pour les installations existantes et les téléchargements gardés en cache.
2. Confirmer l’arrêt d’Electron et de NestJS. Conserver à part le profil en échec et les exports synthétiques utiles au diagnostic. Restaurer l’instantané de VM ou le profil complet pris avant migration, avec le paquet correspondant. Prendre l’instantané SQLite à l’arrêt ou utiliser une sauvegarde cohérente qui tient compte du journal. Associer la restauration du paquet à celle des données dès que le schéma a changé.
3. Sans instantané, réinstaller le dernier paquet recette validé sur un profil recette vierge et réimporter les exports compatibles. Vérifier la version, le démarrage hors ligne, l’ouverture d’une chronique et l’intégrité des fichiers témoins stables. En cas de collision lors d’un essai, préserver les deux profils et restaurer la stable depuis sa propre sauvegarde.
