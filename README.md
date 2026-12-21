# ActoGraph v3

ActoGraph v3 est une application d'observation comportementale : création de chroniques, protocoles, collecte de relevés, graphe d'activité et statistiques. **L'application bureau Electron est le mode principal** sur Windows, macOS et Linux. Elle embarque une API NestJS et une base SQLite, et permet de travailler hors ligne après activation. Le cloud actograph.io sert à la connexion et aux échanges de chroniques ; il reste facultatif pour le travail local.

Ce dépôt contient aussi l’application mobile Capacitor et la [version web en développement](docs/web.md). Le site actograph.io, l’espace client et le serveur cloud sont développés dans un dépôt distinct. La [référence produit](docs/reference-produit.md) précise les versions, les capacités et les offres.

## Téléchargement

La [page officielle de téléchargement](https://actograph.io/fr/download) propose l'installeur adapté au système, y compris macOS Intel ou Apple Silicon. Les binaires officiels sont distribués par les [GitHub Releases](https://github.com/Syllll/actograph-v3/releases).

- **Étudiants** : accès académique non commercial sans clé sur le bureau, selon la [licence](LICENSE).
- **Professionnels** : activation avec une licence achetée sur [actograph.io](https://actograph.io/fr/).

Voir [comptes et licences](docs/comptes-et-licences.md) pour distinguer accès local, activation et compte cloud.

## Commencer par la documentation

- **[Index de la documentation](docs/README.md)** : tous les guides et les archives.
- **[Parcours dans l'application bureau](docs/desktop.md)** : créer, observer, analyser, enregistrer et retrouver ses chroniques.
- **[Architecture](docs/architecture.md)** : Electron, API locale, SQLite, packages partagés et cloud.
- **[Build Electron](docs/electron-desktop-build.md)** et **[publication](docs/deployment.md)** : compilation, modules natifs, signature et releases.

## Développer l'application bureau

### Prérequis

- **Node.js 20**, comme le script de développement et la CI bureau.
- **Yarn Classic 1.22**, avec des installations indépendantes par sous-projet, sans workspaces.
- Une session graphique pour Electron. Sur Linux, le script assisté utilise `gnome-terminal` ; sur macOS, Terminal via `osascript`. Le lancement manuel ci-dessous permet de garder deux terminaux séparés.
- Pour construire les modules natifs, la chaîne de compilation requise par `better-sqlite3` et `electron-rebuild` sur le système cible.

### Préparer le clone

Depuis la racine du dépôt, copier les exemples si les fichiers `.env` n'existent pas encore :

```bash
cp api/.env.example api/.env
cp front/.env.example front/.env
```

Dans `api/.env`, remplacer la configuration PostgreSQL de l'exemple par :

```dotenv
DB_TYPE=better-sqlite3
DB_NAME=data_dev/actograph.db
DB_HOST=
DB_PORT=
DB_USERNAME=
DB_PASSWORD=
```

Configurer également `JWT_SECRET`, `ADMINUSER_LOGIN` et `ADMINUSER_PASSWORD` pour ce clone. Dans `front/.env`, garder `API_URL=http://localhost:3236` si le port API est celui de l'exemple (`BACKEND_DOCKER_APP_PORT_EXPOSED=3236`). Le serveur Quasar utilise `FRONT_DOCKER_PORT_EXPOSED=8481` dans l'exemple frontend.

Installer les dépendances bureau et construire les packages :

```bash
(cd packages/core && yarn install)
(cd packages/graph && yarn install)
(cd api && yarn install)
(cd front && yarn install)
mkdir -p api/data_dev
yarn build:packages
```

`yarn install:all` installe aussi les dépendances mobiles. Voir [le guide monorepo](docs/monorepo-build.md) pour les alias et l'ordre de compilation.

### Lancer Electron

Le script assisté sélectionne Node 20, installe les dépendances API/frontend, exécute les migrations, ouvre un terminal API et lance Electron :

```bash
bash scripts/dev-electron.sh
```

Il suppose que les fichiers `.env` et le build `packages/core/dist` ont été préparés. Pour un lancement manuel, avec Node 20 actif dans chaque terminal :

```bash
# Terminal 1, depuis la racine
cd api
yarn start:dev-electron
```

```bash
# Terminal 2, depuis la racine
cd front
yarn quasar dev -m electron
```

L'API utilise SQLite et applique les migrations au démarrage (`migrationsRun: true`). En développement, Electron utilise cette API séparée ; dans l'installeur, il démarre et supervise l'API embarquée automatiquement. Une VM sans affichage nécessite un serveur graphique, puis un `DISPLAY` adapté.

Si Electron affiche `ERR_CONNECTION_REFUSED`, consulter aussi le terminal Quasar : le serveur frontend peut avoir quitté avant le chargement de la fenêtre. Une erreur `SyntaxError: Unexpected end of input` dans `vite-plugin-checker/.../typescript-vue-tsc/lib/typescript.js` signale un cache TypeScript tronqué. Le script assisté le détecte et le supprime avant de lancer Quasar, qui le reconstruit. Pour un lancement manuel, arrêter Quasar, supprimer uniquement `front/node_modules/vite-plugin-checker/dist/cjs/checkers/vueTsc/typescript-vue-tsc`, puis relancer Quasar.

**Après une modification de `packages/core/src`, reconstruire `core` pour l'API.** Les alias Vite frontend et mobile pointent vers les sources, y compris lors de leurs builds ; le mapping TypeScript de l'API pointe vers `packages/core/dist`.

### Développer ActoGraph Étudiant en ligne

Le même frontend Quasar se construit en SPA pour le navigateur. Consulter le [guide web](docs/web.md) pour lancer le build local et savoir quels parcours sont disponibles. Avec Docker Compose v2, lancer `bash scripts/web/local.sh up` puis ouvrir [ActoGraph web en local](http://127.0.0.1:18481/). Cliquer sur **Utiliser ces identifiants**. Le site de comptes est simulé. Employer uniquement des données fictives.

Pour qualifier les mêmes écrans avec un profil bureau distinct, voir [ActoGraph Test](docs/plans/20261217-recette-bureau.md). Le [guide des tags](docs/deployment.md#choisir-une-cible-et-un-canal) indique comment préparer une livraison sans la lancer.

La cible retenue est `v3.actograph.io`, avec une API NestJS et une base PostgreSQL 18 propres au service. Voir les [règles de migration et de maintenance](docs/web-postgresql.md). Les [anciens scripts Docker avec PostgreSQL](docs/deployment.md#ancien-montage-docker) ne préparent pas cette cible.

## Structure du dépôt

```text
actograph-v3/
├── api/                 # NestJS, TypeORM, migrations, bundle esbuild
├── front/               # Quasar/Vue 3, frontend web et Electron
│   ├── src/             # Pages, services, composables et i18n
│   ├── src-electron/     # Main, preload et superviseur de l'API
│   └── lib-improba/      # Composants et utilitaires UI
├── mobile/              # Quasar + Capacitor Android/iOS
├── packages/
│   ├── core/            # Types, statistiques, validation et import v1
│   └── graph/           # Moteur PixiJS partagé bureau/mobile
├── scripts/             # Développement, build et publication
└── docs/                # Guides actuels et documents historiques
```

## Vérifications de développement

Exécuter les commandes depuis le sous-projet indiqué :

| Sous-projet | Commandes |
|---|---|
| `front/` | `yarn lint`, `yarn typecheck`, `yarn test --runInBand` |
| `api/` | `yarn test --runInBand`, `yarn build` |
| `packages/core/` | `yarn test --runInBand`, `yarn build` |
| `packages/graph/` | `yarn test --runInBand`, `yarn build` |
| Racine | `node --test scripts/inject-key-validator.test.cjs` |

Le succès d'une ancienne revue ne valide pas les changements du clone courant. Les tests Electron de `front/` couvrent notamment le superviseur et les URLs autorisées ; les guides métier renvoient aux tests de leurs modules.

## Construire et publier le bureau

Pour construire localement, avec Node 20 et les `.env` bureau préparés :

```bash
bash scripts/build-electron.sh
```

Le résultat se trouve dans `front/dist/electron/Packaged/`. Le script construit `core`, puis `graph`, puis Electron avec son API bundlée et son driver SQLite reconstruit pour Electron. Un build local utilise les bouchons publics du validateur PKV ; les builds officiels injectent le validateur privé en CI. Voir [validation des licences](docs/license-validation.md).

Pour tester une version bureau, suivre le [plan de recette isolée](docs/plans/20261217-recette-bureau.md). Le canal `preprod` publie une préversion qui conserve l’identité de la stable. L’installer sur un profil de travail risque d’affecter les données de l’utilisateur.

Depuis `main`, [sélectionner les cibles dans un seul tag](docs/deployment.md#choisir-une-cible-et-un-canal). Par exemple, `v3.1.6_mobile_desktop_web` livre les trois en production. `v3.1.6_desktop-test` sélectionne seulement le bureau Test. La commande `bash scripts/publish.sh v3.1.6_desktop-test` prévisualise le tag. Ajouter `--push` pour le créer et le pousser.

Pour incrémenter et publier immédiatement la version officielle du bureau avec le script historique

```bash
bash scripts/publish.sh prod desktop patch
```

`prod` seul équivaut à `prod desktop`. Le script incrémente les versions bureau (`api` et `front`), committe, pousse et crée le tag `prod-vX.Y.Z`. Le workflow de publication produit les installeurs, les signatures et les fichiers de mise à jour. Un simple push de documentation sur `main` ne déclenche pas de nouvelle release bureau.

Les cibles `mobile`, `android`, `ios` et `desktop-mobile`, ainsi que le canal `preprod`, sont décrits dans [deployment.md](docs/deployment.md). Les versions bureau et mobile évoluent séparément ; la version du `package.json` racine et des packages partagés n'est pas la version distribuée de l'application.

## Contribution

Créer normalement une branche depuis `main`, vérifier les changements, puis ouvrir une pull request. Une intervention directement sur `main` peut être autorisée explicitement par le mainteneur.

## Licence

ActoGraph v3 appartient à SymAlgo Technologies. La publication du code ne dispense pas de respecter la [licence du dépôt](LICENSE). Elle précise les conditions d’usage académique non commercial pour les étudiants et les établissements publics d’enseignement, ainsi que l’obligation d’une licence commerciale par utilisateur pour les usages professionnels concernés. Le [guide des comptes](docs/comptes-et-licences.md) explique l’activation et les affectations.

Pour une demande de licence ou d’assistance, consulter [actograph.io](https://actograph.io/fr/).
