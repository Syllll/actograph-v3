# ActoGraph Recette

Plan d’implémentation et de déploiement, 17 décembre 2026.

**Statut**. Variante à réaliser. **ActoGraph Recette** devra pouvoir être installée et utilisée à côté de la version stable. Elle embarquera sa propre API NestJS et sa base SQLite, et servira à vérifier les changements du bureau ainsi que les régressions possibles des lots [ActoGraph Étudiant](../web.md). La première diffusion se fait par installation manuelle. Une deuxième livraison ajoute la recherche et l’installation de mises à jour depuis un flux privé dédié.

## Constats utiles dans le dépôt

| Sujet | Comportement actuel |
| --- | --- |
| Paquet | Les builds Electron partagent l’identité `com.symalgo.actograph-v3`, le nom de produit et le fournisseur GitHub. Le paquet embarque NestJS et `better-sqlite3`. [Configuration Quasar](../../front/quasar.config.js) · [Build Electron](../electron-desktop-build.md) |
| Données | SQLite, les préférences d’export et les autosaves dépendent de `userData`. Le dossier de chroniques par défaut est calculé séparément sous `Documents/Actograph`. L’API peut aussi recopier l’ancien `access.json` depuis le dossier historique `actograph`. [Processus Electron](../../front/src-electron/electron-main.ts) · [Reprise de licence](../../api/config/path.ts) |
| API locale | Chaque lancement choisit un port sur `127.0.0.1`, un jeton éphémère et un contrôle de disponibilité. TypeORM joue les migrations SQLite au démarrage. Le renderer packagé peut actuellement retomber sur `API_URL`. [Supervision Electron](../architecture.md) · [Résolution de l’API](../../front/src/services/utils/http.utils.ts) · [TypeORM](../../api/config/typeorm.config.ts) |
| Services distants | La licence utilise `ACTOGRAPH_API`. Le Cloud et son relais IPC ciblent aussi `actograph.io`. Le build copie `api/.env` dans le paquet, et le workflow de publication y injecte des valeurs de l’environnement `deploy`. [Licence](../../api/src/core/security/services/security/index.service.ts) · [Origines IPC](../../front/src-electron/trusted-url.ts) · [Publication](../../.github/workflows/publish.yml) |
| Publication et mise à jour | Les tags `prod-v*` et `preprod-v*` passent par `publish.yml`. Le script de publication incrémente les versions, pousse le commit et crée le tag. Une GitHub Release marquée *prerelease* conserve l’identité locale et le fournisseur de la stable. L’updater actuel recherche au démarrage et peut installer un téléchargement en quittant. [Publication](../deployment.md) · [Script de publication](../../scripts/publish.sh) · [Updater Electron](../../front/src-electron/electron-main.ts) |

## Ordre de réalisation

| Lot | Livrable | Dépendances |
| --- | --- | --- |
| R0 | Paquet de référence et résultats du parcours local en VM | Checkout propre et machine de chaque cible à qualifier |
| R1 | Variante Electron isolée et installable manuellement | R0 |
| R2 | Construction signée et diffusion privée sur les cibles qualifiées | R1, infrastructure privée et accès de signature validés par Sylvain |
| R3 | Flux de mise à jour recette validé sur deux versions successives | R2, origine HTTPS privée et accès des testeurs validés par Sylvain |

Les contrôles bureau des lots web commencent avec R0. Dès R1, ajouter les essais de coexistence pour chaque changement qui touche l’initialisation, les fichiers, l’API locale ou les migrations. R2 permet de remettre un paquet signé aux testeurs. R3 est terminé quand la mise à jour et la restauration ont été jouées sur les cibles annoncées.

### R0. Établir la référence bureau

1. Relever le SHA source et construire avec Node 20 et Yarn 1 depuis un checkout propre. Préparer des fichiers `.env` de test avec `DB_TYPE=better-sqlite3`, `DB_NAME=actograph.sqlite` et un compte local jetable. Inspecter le `.env` copié dans le paquet avant tout transfert. [Installation des dépendances](../monorepo-build.md)
2. À la racine, lancer `bash scripts/build-electron.sh`. Le script construit les packages et le paquet Electron avec `--publish never`. Relever la version, l’OS, l’architecture et le SHA-256 du paquet sous `front/dist/electron/Packaged`. [Script de build](../../scripts/build-electron.sh)
3. Créer un instantané de VM avec une session jetable, hors ligne, sans profil ActoGraph existant ni montage de l’hôte. Installer le paquet, activer l’accès étudiant sur un profil de test autorisé et jouer le parcours local de la matrice. Rejouer le même scénario avec la stable dans une autre VM ou après retour à l’instantané vierge.

**Acceptation.** La comparaison repose sur des copies indépendantes des mêmes fichiers synthétiques. Le paquet installé démarre avec son API et préserve la chronique après fermeture et réouverture. Le relevé de test identifie les deux builds.

### R1. Isoler l’installation et l’exécution

1. **Identité du paquet.** Introduire dans `front/quasar.config.js` un choix explicite `recette`, figé dans le paquet et refusé s’il est invalide. Centraliser l’identité et les noms dérivés. Proposition d’identifiant `com.symalgo.actograph-v3.recette`. Afficher « ActoGraph Recette », la version et le SHA dans le bureau. Vérifier le bundle ID macOS, l’exécutable et les raccourcis, l’entrée NSIS et l’intégration AppImage. La variante utilise le mode Quasar `electron` et l’API en mode bureau. Sans sélection de variante, le build Electron conserve sa configuration stable.
2. **Profil et dossiers.** Dans `front/src-electron/electron-main.ts`, fixer `userData`, `sessionData` et les journaux avant tout accès au profil, initialisation de Chromium et prise du verrou d’instance. Les préférences, sessions, caches, exports mémorisés et autosaves utilisent ce profil. Faire pointer la création initiale, `get-actograph-folder` et les dialogues de fichiers vers le même dossier recette, par exemple `Documents/ActoGraph Recette`. Prévoir un repli sous le profil recette quand ce dossier est indisponible. Pour les dialogues où l’utilisateur choisit un chemin, effectuer les campagnes dans une VM ou un compte jetable avec des répertoires de test.
3. **API et SQLite.** Transmettre la variante et le chemin du profil au sous-processus. En recette packagée, exiger un profil valide, une configuration recette et `better-sqlite3`. Vérifier que la base et les répertoires d’écriture de l’API restent sous ce profil après résolution des chemins. Dans `api/config/path.ts`, sauter la recherche et la copie des anciens `access.json` pour la recette. Conserver le port dynamique, le jeton éphémère, le contrôle d’origine du renderer et l’arrêt supervisé. En l’absence de port valide transmis par Electron, afficher une erreur de démarrage et bloquer l’accès à l’API. [Vérification HTTP bureau](../../api/src/desktop-http.ts) · [Test de reprise de licence](../../api/src/desktop-path.spec.ts)
4. **Réseau et configuration.** Désactiver le Cloud et la validation distante de licence professionnelle dans l’interface et aux points d’appel effectifs, y compris le relais IPC. Garder l’accès étudiant et les fonctions locales. Générer un `.env` de recette avec uniquement des paramètres distribuables et des valeurs locales jetables. Une campagne future qui exerce le Cloud ou la licence demandera des services de test avec des comptes factices.
5. **Installation manuelle.** Pour R1 et R2, retirer le fournisseur de mises à jour et le fichier de configuration correspondant du paquet recette. Masquer les commandes de mise à jour dans l’interface et refuser les IPC de recherche, de téléchargement et d’installation dans le processus principal. Désactiver l’installation à la fermeture. Tester le refus d’une surcharge locale de configuration qui tenterait d’activer un fournisseur.

**Acceptation.** Stable et recette coexistent et démarrent simultanément dans la même session, chacune avec son verrou, son API et ses fichiers. La recette démarre hors ligne, garde son accès étudiant et ignore une ancienne licence factice. La variante manuelle et ses IPC de mise à jour ne font aucune requête distante, y compris à la fermeture. Les tests de migration de licence et le démarrage de la stable continuent de passer.

### R2. Construire, signer et diffuser les paquets

1. Mettre la construction recette dans un workflow lancé à la demande sur une infrastructure privée. Le workflow résout une révision revue en SHA, impose la variante dans chaque job et ne donne accès à la signature qu’après approbation de cette révision. Réutiliser les étapes compatibles du build stable. Garder le checkout en lecture seule et les ressources de signature dans l’environnement CI autorisé. L’accès aux journaux, fichiers intermédiaires et paquets est limité aux personnes autorisées.
2. Construire les cibles effectivement qualifiées. Viser NSIS sous Windows x64, un ZIP macOS par architecture (x64 et arm64) et AppImage sous Linux x64. Vérifier Authenticode sous Windows et, sur macOS, Developer ID, hardened runtime, notarisation et Gatekeeper sur les fichiers remis. [Contrôles existants](../../.github/workflows/publish.yml#L354)
3. Ajouter un manifeste avec le SHA source, les versions front et API, un identifiant de build, les OS et architectures et le SHA-256 de chaque fichier. Vérifier les métadonnées et le `.env` embarqués avant la remise. Distribuer le paquet et son manifeste dans un emplacement HTTPS privé à durée de rétention définie, avec le scénario, les fichiers synthétiques à utiliser et la procédure de retour arrière.
4. Contrôler que la sortie du workflow est exclusivement une distribution bureau privée. Laisser les tags, GitHub Releases publiques, pages de téléchargement et publications mobiles au pipeline existant. Ajouter à ce dernier un contrôle d’identité des paquets bureau avant la GitHub Release pour empêcher l’ajout d’un artefact recette.

**Acceptation.** Pour chaque cible annoncée, un testeur installe le paquet réellement distribué et vérifie au premier démarrage l’identité, la version, le SHA et la signature applicable. Un compte sans accès ne peut récupérer ni paquet ni manifeste. Le workflow recette ne déclenche aucune publication existante et le contrôle de publication stable rejette un paquet recette.

### R3. Déployer le flux de mise à jour recette

1. **Préparer le serveur.** Choisir une origine HTTPS privée et indépendante du web étudiant et des Releases GitHub. Protéger les métadonnées, les binaires et les blockmaps par le même contrôle d’accès. Valider sur les postes de test le mécanisme d’accès de l’updater, par exemple une autorisation à durée limitée obtenue par le poste. Garder tout secret de publication dans la CI.
2. **Figer le fournisseur dans le paquet.** Configurer le fournisseur générique et son origine dans la variante recette avec mises à jour. Séparer le cache de téléchargement et fixer `allowDowngrade = false` après la configuration du canal. Limiter les requêtes à l’origine et au chemin recette autorisés, y compris pour les URL issues des métadonnées et les redirections. En cas d’échec, afficher une erreur et garder la version installée.
3. **Versionner et publier.** Allouer une séquence de versions numériques croissantes propre à la recette. Appliquer la version aux deux manifestes uniquement dans le checkout de build. Préparer un dossier immuable par version avec artefacts signés, empreintes, blockmaps utilisés et YAML par plateforme. Vérifier le ciblage OS et architecture, dont les deux architectures macOS. Tester les URL et les droits en zone de préparation. Promouvoir les métadonnées après avoir rendu tous leurs fichiers disponibles, en conservant le dernier paquet validé pour le retour manuel.
4. **Réutiliser le parcours d’installation.** La recette recherche les mises à jour sur son flux et demande l’accord avant téléchargement et installation. Le contrôleur attend la préparation native sur macOS et l’arrêt propre de NestJS avant installation. Un téléchargement seul laisse la version en place à la fermeture. Vérifier l’intégrité du fichier et la signature native applicable avant l’installation. [Contrôleur](../../front/src-electron/update-controller.ts) · [Essais du mécanisme natif](../reviews/2026-10-12-desktop-updater.md)

**Acceptation.** Installer manuellement une recette A avec flux, puis publier B et vérifier la mise à jour sur chaque cible. Après relance, B retrouve le profil et les chroniques de A, la stable témoin conserve ses données et les deux produits proposent uniquement leur propre flux. Vérifier aussi un accès expiré, un fichier corrompu ou incomplet, une URL hors flux, une version inférieure, l’arrêt après téléchargement et la reprise après une interruption. Le dernier paquet valide continue de démarrer. Les mécanismes de distribution manuelle de R2 permettent d’amorcer la première installation avec flux.

## Non-régression avec les lots web

Sur le même SHA, construire le front partagé avec `quasar build -m spa` (routeur hash) et avec `quasar build -m electron --publish never`. La SPA utilise le pont navigateur `window.api` et l’API NestJS en mode web sur une base SQLite de test. Le bureau packagé utilise le preload, son API locale et sa propre base. Rejouer les tests des modules partagés et les scénarios touchés sur les deux cibles, sur des copies indépendantes des mêmes fichiers synthétiques. Utiliser R0 tant que la variante recette n’est pas disponible. [Guide web](../web.md) · [Parcours bureau](../desktop.md)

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
| 7. Habillage étudiant | Vérifier les libellés, le bandeau et le filigrane du bureau dans les deux langues. Le titre recette s’affiche sur cette seule variante. |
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
