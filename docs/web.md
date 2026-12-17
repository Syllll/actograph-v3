# ActoGraph Étudiant en ligne

**État du lot 1, 17 décembre 2026.** La V3 démarre en SPA et affiche le formulaire existant. L’intégration des comptes actograph.io reste prévue aux lots 3 et 4. Utiliser uniquement des données fictives. Pour travailler aujourd’hui, installer le [bureau](desktop.md).

L’objectif est de retrouver les écrans du bureau en accès étudiant sur `https://v3.actograph.io`. Les chroniques seront rattachées au compte du site, sur une instance NestJS avec SQLite. La vidéo restera sur le poste. Les panneaux détachés utiliseront des onglets. Voir la [revue du plan et les critères de passage](plans/20261217-version-web-etudiante-revue.md).

## Ouvrir la SPA en local

Utiliser Node 20 et Yarn Classic 1.22. Installer les dépendances des packages partagés et du frontend comme décrit dans [monorepo et builds](monorepo-build.md). Avec un profil navigateur vierge, le contrôle du démarrage ne demande ni serveur de comptes ni API. Depuis la racine du dépôt, lancer les commandes suivantes.

```bash
(cd front && VUE_ROUTER_MODE=hash API_URL=http://localhost:3236 yarn quasar build -m spa)
python3 -m http.server 8481 --bind 127.0.0.1 --directory front/dist/spa
```

Ouvrir [la racine](http://127.0.0.1:8481/), puis [l’analyse](http://127.0.0.1:8481/#/userspace/analyse). Les deux URL doivent afficher la connexion. Le paramètre `r` conserve la destination demandée. Essayer aussi `#/gateway/loading` et `#/popup/video?observationId=12`. Le démarrage sans session ne doit appeler aucune route `/security/electron/*`. Le panneau réseau et la console permettent de vérifier les appels et les erreurs. Arrêter le serveur avec Ctrl+C.

Pour le développement avec rechargement, utiliser `(cd front && FRONT_DOCKER_PORT_EXPOSED=8481 API_URL=http://localhost:3236 yarn dev)` à la place du serveur statique. Le serveur de développement et les scripts Docker historiques ne constituent pas une procédure de déploiement.

## Paramètres

| Variable | Rôle |
|---|---|
| `API_URL` | URL publique de l’API métier. En développement, prendre le port de l’API de test. L’adresse de production proposée est `https://v3.actograph.io/api`. |
| `VUE_ROUTER_MODE` | Le [build SPA](../front/quasar.config.js) impose `hash`, même si un ancien fichier contient `history`. Les URL des panneaux utilisent `#/popup/...`. |
| `SITE_URL` | Origine publique du site pour les liens de compte, vide par défaut. Réservée au lot 4. |
| `SITE_API_URL` | Adresse publique de l’API d’authentification du site, vide par défaut. Réservée au lot 4. |
| `FRONT_DOCKER_PORT_EXPOSED` | Port du serveur de développement Quasar, par exemple `8481`. |

Les paramètres du frontend sont lisibles dans le navigateur. N’y mettre aucun secret. Pour les essais avec API, utiliser une copie de développement isolée et une base SQLite jetable, distincte du profil bureau. Le mode [web de NestJS](../api/config/mode.ts) est sélectionné hors sous-processus si `DEV_ELECTRON` est absente. La chaîne `false` reste une valeur non vide et active le mode bureau.

Dans cet environnement isolé, construire `packages/core` puis installer l’API. Régler `DB_TYPE=better-sqlite3`, `DB_NAME=data_dev/actograph-web.db`, vider les paramètres réseau de base de données, définir `BACKEND_DOCKER_APP_PORT_EXPOSED=3236`, `FRONTEND_URL=http://localhost:8481`, un `JWT_SECRET` jetable et, au besoin, `ADMINUSER_LOGIN` et `ADMINUSER_PASSWORD` de test. Lancer `(cd api && yarn start:dev)`. L’API web actuelle peut écouter sur toutes les interfaces. Ne pas l’exposer à un réseau partagé. Ne jamais réutiliser sa configuration pour le paquet Electron, qui peut copier `api/.env`.

## Contrat et limites

- La [plateforme](../front/src/boot/platform.ts) installe le [pont navigateur](../front/src/platform/web-bridge/index.ts) avant l’initialisation de l’application. Les commandes IPC ne sont pas exécutées. Les liens externes acceptent uniquement HTTP ou HTTPS.
- Le [routeur](../front/src/router/routes.ts) réutilise le garde de session. La SPA redirige la racine et la passerelle bureau vers l’espace utilisateur. Les panneaux détachés exigent eux aussi une session en web. Le bureau garde sa passerelle et le preload Electron.
- Le formulaire vise encore l’API de développement. Ne pas y entrer un mot de passe du site. L’inscription, la récupération du compte, le cloisonnement des sessions et l’accès étudiant systématique restent à qualifier. Les échanges de fichiers, la vidéo et la synchronisation des onglets ne sont pas encore pris en charge dans le navigateur.
- Le [workflow de pull request](../.github/workflows/web-ci.yml) vérifie les packages, l’API et le frontend puis construit la SPA. Compléter localement avec le build Electron et la [recette bureau](plans/20261217-recette-bureau.md). Le workflow ne publie aucun artefact.

Pour exécuter uniquement les tests du démarrage, lancer `(cd front && yarn test --runInBand src/router src/platform)`. Les [tests du routeur](../front/src/router/__tests__/routes.test.ts) vérifient les deux cibles, avec et sans session. Les [tests du pont](../front/src/platform/__tests__/web-bridge.test.ts) couvrent les commandes natives et l’ouverture de liens.

## Vérifications du lot 1 le 17 décembre 2026

Les 1 277 tests Jest des quatre sous-projets passent sous Node 20, dont 22 nouveaux tests du routeur et du pont. Les contrôles ESLint du front et de l’API, le contrôle TypeScript du front et les builds SPA et Electron Linux x64 passent également. Le pont web est absent de l’archive Electron.

Dans Chromium, sur les ressources compilées servies par interception locale, sept entrées sans session ont affiché le formulaire sans erreur de console ni appel API. Les deux tests de cycle de vie du bureau, en mode source puis avec l’API compilée, ont vérifié l’accès étudiant, la reprise après panne et l’arrêt. Cette vérification utilise le module SQLite pour Node 20 dans l’environnement de test. L’installation du paquet en machine virtuelle, la CI distante, les autres systèmes et la connexion avec un compte du site restent à vérifier.
