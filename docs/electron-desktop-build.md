# Build Electron / Application Desktop

Ce document décrit l'architecture du build de l'application ActoGraph v3 pour la distribution desktop (Windows, macOS, Linux).

La séparation entre code public et validateur privé de licences, ainsi que son
injection dans les builds CI, est décrite dans [Validation des licences](./license-validation.md).

## Vue d'ensemble

L'application desktop embarque une API NestJS bundlée qui s'exécute en arrière-plan. Cette architecture permet :

- **Moins de fichiers API** : bundle JavaScript unique et dépendances natives, plutôt que tout le `node_modules` backend.
- **Pas d'extraction ZIP de l'API au premier lancement** : l'API est prête dans les ressources installées.
- **Démarrage supervisé** : la fenêtre attend la disponibilité réelle de NestJS et SQLite.

Ces propriétés concernent l'API embarquée. La taille totale de l'installeur inclut Electron et varie selon la plateforme ; les anciennes estimations de taille ou de temps ne sont pas des mesures des releases actuelles.

## Architecture du bundling

### Schéma global

```
┌─────────────────────────────────────────────────────────────────┐
│                        BUILD PROCESS                            │
├─────────────────────────────────────────────────────────────────┤
│                                                                 │
│  api/src/**/*.ts                                                │
│       │                                                         │
│       ▼                                                         │
│  ┌────────────────┐    ┌─────────────────────┐                 │
│  │  nest build    │───▶│  dist/src/**/*.js   │                 │
│  └────────────────┘    └─────────────────────┘                 │
│                                   │                             │
│                                   ▼                             │
│                        ┌─────────────────────┐                 │
│                        │  esbuild bundle     │                 │
│                        └─────────────────────┘                 │
│                                   │                             │
│                                   ▼                             │
│                        ┌─────────────────────┐                 │
│                        │  api.bundle.js      │ (~5-10 MB)      │
│                        └─────────────────────┘                 │
│                                                                 │
│  + node_modules/better-sqlite3 (prebuilds natifs)              │
│                                                                 │
└─────────────────────────────────────────────────────────────────┘

┌─────────────────────────────────────────────────────────────────┐
│                    STRUCTURE FINALE                             │
├─────────────────────────────────────────────────────────────────┤
│                                                                 │
│  resources/src-electron/extra-resources/api/                    │
│  ├── api.bundle.js          # Bundle unique de l'API           │
│  ├── .env                   # Configuration                     │
│  └── node_modules/                                              │
│      └── better-sqlite3/    # Module natif avec prebuilds      │
│                                                                 │
└─────────────────────────────────────────────────────────────────┘
```

### Choix techniques

| Problème | Solution |
|----------|----------|
| Packages natifs lents à installer | Remplacé `bcrypt` par `bcryptjs` (pur JS) |
| Driver SQLite natif | Remplacé `sqlite3` par `better-sqlite3` (prebuilds inclus) |
| 50 000+ fichiers à installer | Bundle esbuild → 1 fichier + modules natifs |
| Glob patterns cassés après bundling | Index explicites (all-entities.ts, all-migrations.ts) |
| Extraction ZIP de l’API au premier lancement | Bundle présent dans les ressources installées |

## Flux de build

### Étapes du build (quasar.config.js)

```
1. yarn install (api/)
   └─▶ Installation des dépendances

2. generate-indexes.js
   └─▶ Génère all-entities.ts et all-migrations.ts

3. nest build
   └─▶ Compile TypeScript → JavaScript

4. esbuild (api.bundle.js)
   └─▶ Bundle tout en un fichier, externalise better-sqlite3

5. Copie du bundle
   └─▶ front/src-electron/extra-resources/api/api.bundle.js

6. Installation production et rebuild des modules natifs
   └─▶ better-sqlite3 et dépendances, puis electron-rebuild pour Electron

7. Copie des node_modules natifs
   └─▶ front/src-electron/extra-resources/api/node_modules/
```

### Commandes de build

```bash
# Build complet depuis la racine, avec Node 20 et les .env préparés
bash scripts/build-electron.sh

# Variante manuelle après installation et build des packages
# yarn build:packages, puis depuis front/ :
# yarn quasar build -m electron --publish never

# Build manuel de l'API bundlée
cd api
yarn generate:indexes    # Génère les index d'entités/migrations
yarn build              # Compile TypeScript
yarn build:bundle       # esbuild depuis dist, ne compile pas TypeScript
```

## Flux d'exécution en production

### Séquence de démarrage

```
┌─────────────────────────────────────────────────────────────────┐
│                    DÉMARRAGE APPLICATION                        │
├─────────────────────────────────────────────────────────────────┤
│                                                                 │
│  1. Utilisateur lance ActoGraph-v3                              │
│     └─▶ Electron démarre                                        │
│                                                                 │
│  2. electron-main.ts                                            │
│     └─▶ fork('api.bundle.js', args)                            │
│         args: ['--subprocess', port, envPath, dbPath]           │
│                                                                 │
│  3. api.bundle.js s'exécute                                     │
│     ├─▶ mode.ts: détecte '--subprocess' → mode 'electron'      │
│     ├─▶ typeorm.config.ts: charge .env                         │
│     ├─▶ DB_TYPE=better-sqlite3                                 │
│     └─▶ require('better-sqlite3') résolu localement            │
│                                                                 │
│  4. TypeORM se connecte                                         │
│     └─▶ Base: {userData}/actograph.sqlite                      │
│                                                                 │
│  5. NestJS termine son initialisation et écoute sur 127.0.0.1   │
│     └─▶ IPC: { type: 'backend-ready', port }                   │
│                                                                 │
│  6. Le superviseur vérifie la santé HTTP du même processus      │
│     └─▶ Application prête !                                    │
│                                                                 │
└─────────────────────────────────────────────────────────────────┘
```

La ligne de console `*** App server starting... ***` est uniquement un log :
elle ne confirme pas que Nest écoute. Le superviseur sérialise le démarrage,
les trois essais et la récupération après un crash. Avant de relancer, il
attend la fermeture du processus précédent pour éviter deux accès concurrents
à la même base SQLite. Electron refuse aussi une seconde instance de l'app.

À la fermeture, Electron demande un arrêt par IPC, attend la fermeture de Nest
et de SQLite, puis utilise SIGTERM et SIGKILL si les délais sont dépassés.
L'API exige un secret de session transmis par `ACTOGRAPH_DESKTOP_TOKEN` ;
le renderer obtient la connexion par le preload. La page de chargement peut
reprendre après un statut d'erreur si le serveur redevient disponible.

### Arguments de ligne de commande

| Index | Valeur | Description |
|-------|--------|-------------|
| `process.argv[0]` | node | Exécutable Node.js |
| `process.argv[1]` | serverPath | Chemin vers api.bundle.js |
| `process.argv[2]` | `--subprocess` | Flag de détection mode Electron |
| `process.argv[3]` | port | Port du serveur (ex: 3044) |
| `process.argv[4]` | envPath | Chemin vers .env |
| `process.argv[5]` | dbPath | Chemin vers le dossier userData |

### Chemins en production

| Variable | Valeur |
|----------|--------|
| `process.resourcesPath` | `{app}/resources/` |
| `serverPath` | `{resources}/src-electron/extra-resources/api/api.bundle.js` |
| `envPath` | `{resources}/src-electron/extra-resources/api/.env` |
| `dbPath` | `app.getPath('userData')` (ex: `~/.config/ActoGraph-v3/`) |
| `database` | `{dbPath}/actograph.sqlite` |

## Génération automatique des index

### Problème

Après bundling avec esbuild, les glob patterns de TypeORM ne fonctionnent plus :

```typescript
// ❌ Ne fonctionne pas après bundling
entities: [__dirname + '/../src/**/*.entity.{js,ts}']
```

### Solution

Un script génère automatiquement les fichiers d'index avec des imports explicites :

```bash
# api/scripts/generate-indexes.js
yarn generate:indexes
```

Génère :
- `api/src/database/all-entities.ts` - Toutes les entités
- `api/src/database/all-migrations.ts` - Toutes les migrations

### Exemple de fichier généré

```typescript
// api/src/database/all-entities.ts (généré automatiquement)
import { License } from '../core/licenses/entities/license.entity';
import { Observation } from '../core/observations/entities/observation.entity';
// ... autres imports

export const AllEntities = [
  License,
  Observation,
  // ... autres entités
];
```

### Intégration au build

Le script est exécuté automatiquement :
- Dans `yarn build:bundle` (package.json)
- Dans `beforeBuild` (quasar.config.js)

**Important** : Ne pas modifier manuellement ces fichiers, ils seront régénérés au prochain build.

## Configuration esbuild

### Fichier : `api/esbuild.config.js`

```javascript
const esbuild = require('esbuild');

const externalModules = [
  'better-sqlite3',  // Module natif avec prebuilds
  // Modules optionnels non utilisés
  'mysql2', 'pg', 'oracledb', 'tedious', 'sql.js',
  // ... autres
];

esbuild.build({
  entryPoints: ['./dist/src/main.js'],
  bundle: true,
  platform: 'node',
  target: 'node20',
  outfile: './dist/api.bundle.js',
  external: externalModules,
  keepNames: true,
  plugins: [
    // Plugin pour externaliser les fichiers .node
    {
      name: 'native-modules',
      setup(build) {
        build.onResolve({ filter: /\.node$/ }, args => ({
          path: args.path,
          external: true
        }));
      }
    }
  ]
});
```

### Modules externalisés

| Module | Raison |
|--------|--------|
| `better-sqlite3` | Module natif (prebuilds) |
| `mysql2`, `pg`, etc. | Non utilisés, optionnels pour TypeORM |
| Fichiers `.node` | Binaires natifs |

## Configuration TypeORM

### Fichier : `api/config/typeorm.config.ts`

```typescript
import { AllEntities } from '../src/database/all-entities';
import { AllMigrations } from '../src/database/all-migrations';

export const typeOrmConfig: TypeOrmModuleOptions = {
  type: process.env.DB_TYPE as any,  // 'better-sqlite3'
  database: `${dbPath}${process.env.DB_NAME}`,
  entities: AllEntities,      // Import explicite
  migrations: AllMigrations,  // Import explicite
  migrationsRun: true,
};
```

### Variable d'environnement

```env
# .env
DB_TYPE=better-sqlite3
DB_NAME=actograph.sqlite
```

## CI/CD (GitHub Actions)

### Workflow : `.github/workflows/publish.yml`

Le workflow part sur les tags `vX.Y.Z_cible…` (voir [deployment.md](deployment.md#lire-un-tag)), `desktop-v*-test` et sur les anciens `prod-v*` et `preprod-v*`, décrits ici. Un job `parse` lit le tag. Un tag sans suffixe, ou suffixé `-desktop`, ne lance que le bureau. `-mobile` lance Android et iOS ; `-android` et `-ios` sélectionnent une seule plateforme mobile. `-desktop-mobile` lance le bureau et les deux plateformes mobiles. `preprod` publie la release GitHub en prerelease. Le job `parse` refuse un tag bureau ou web sans [entrée de changelog](deployment.md#changelog-obligatoire). Le détail Android est dans [deployment.md](deployment.md).

Le job bureau, lancé seulement si le tag contient le bureau, build pour 3 plateformes en parallèle (4 runners) :

| Plateforme | Runner | Architecture | Artifact |
|------------|--------|--------------|----------|
| Windows | `windows-latest` | x64 | `ActoGraph-v3-x64.exe` |
| macOS | `macos-15-intel` | x64 | `ActoGraph-v3-x64.zip` |
| macOS | `macos-26` (cible nommée `macos-15`) | arm64 | `ActoGraph-v3-arm64.zip` |
| Linux | `ubuntu-latest` | x64 | `ActoGraph-v3-x86_64.AppImage` |

> **Note** : macOS utilise le format `zip` (pas `dmg`) pour éviter les erreurs `hdiutil "Resource busy"` sur les runners CI GitHub.

### Étapes du workflow

**Job 1 : `build-and-upload`** (parallèle sur 4 runners)

1. Checkout du code
2. Setup Node.js 20
3. Injection des secrets (certificat Windows, fonctions de sécurité)
4. Mise à jour des versions dans `package.json`
5. Création des fichiers `.env` avec `DB_TYPE=better-sqlite3`
6. Installation des dépendances (yarn) avec cache par OS/architecture
7. Build Electron (`quasar build -m electron --publish never`)
8. Upload des artifacts (`.exe`, `.zip`, `.AppImage`, `latest*.yml`, `.blockmap`)

**Job mobile : `build-mobile`** (si le tag contient `mobile`)

1. Build de l'AAB signé (`scripts/build-android.sh release --aab`)
2. Envoi sur le Play Store (production ou test ouvert selon le canal)
3. Conservation de l'AAB comme artefact

**Job `create-release`** (après les builds demandés)

1. Téléchargement de tous les artifacts
2. Normalisation des fichiers YAML macOS (`latest-mac.yml` → `latest-mac-arm64.yml` / `latest-mac-x64.yml`)
3. Préparation du bundle release (copie des fichiers dans `artifacts/release/`)
4. Merge des YAML macOS en un seul `latest-mac.yml` contenant les deux architectures
5. Création de la release GitHub avec tous les assets ; son texte vient de `changelog/X.Y.Z.json`

### Auto-update (electron-updater)

L'application utilise `electron-updater` avec le provider GitHub pour la mise à jour automatique. Rien n'est téléchargé sans action de l'utilisateur : la fenêtre de mise à jour présente d'abord les nouveautés, lues dans le [flux public](features/historique-des-versions.md#le-trajet-des-données). Le build embarque aussi les fichiers `changelog/` et s'arrête si le dossier manque ou si l'un d'eux n'est pas un JSON lisible.

Le fichier `latest-mac.yml` mergé contient les entrées pour les deux architectures :

```yaml
version: X.Y.Z
files:
  - url: ActoGraph-v3-x64.zip
    sha512: ...
  - url: ActoGraph-v3-arm64.zip
    sha512: ...
```

`electron-updater` sélectionne automatiquement le bon fichier en comparant `process.arch` avec les noms de fichiers dans l'URL. Les fichiers `latest.yml` (Windows) et `latest-linux.yml` (Linux) ne nécessitent pas de merge car il n'y a qu'un seul build par plateforme.

## Dépannage

### Le serveur ne démarre pas

1. Vérifier les logs Electron : `electron-log`
2. Vérifier que `api.bundle.js` existe dans les resources
3. Vérifier que `.env` contient `DB_TYPE=better-sqlite3`

### Erreur "Cannot find module 'better-sqlite3'"

Le dossier `node_modules/better-sqlite3` n'a pas été copié correctement.

```bash
# Vérifier la structure
ls -la resources/src-electron/extra-resources/api/node_modules/
```

### Erreur de migration TypeORM

Les migrations ne sont pas incluses dans `AllMigrations`.

```bash
# Régénérer les index
cd api && yarn generate:indexes
```

### Base de données non trouvée

Le chemin `dbPath` n'est pas correct. Vérifier :
- `process.argv[5]` contient le bon chemin
- Le dossier `userData` existe et est accessible

### Mise à jour Windows : « Échec de désinstallation des anciens fichiers d'application : 2 »

Un processus d'ActoGraph est resté ouvert et retient les fichiers à remplacer : application figée, ou programme de liaison lancé par un assistant IA. Jusqu'à la 3.4.3, l'installateur ne le fermait jamais, à cause d'un défaut d'electron-builder 24.13.3. `front/build/installer.nsh` s'en charge : il demande une fermeture normale, attend, puis ferme de force ce qui reste. Si l'installateur est lancé à la main et qu'une fenêtre reste ouverte (enregistrement en cours), il demande à l'utilisateur de la fermer.

La correction est dans le nouvel installateur : elle agit dès la mise à jour vers la première version qui la contient. L'erreur peut encore apparaître dans deux cas : un ActoGraph lancé en tant qu'administrateur, ou un assistant IA qui relance aussitôt son programme de liaison. Fermer alors ce programme, ou redémarrer Windows.

## Différence avec l’ancien empaquetage

L’ancien format extrayait un ZIP de l’API au lancement. Le format courant copie directement `api.bundle.js`, la configuration et les dépendances natives dans les ressources Electron. Les migrations et le handshake de santé restent nécessaires au démarrage ; aucun délai fixe n’est garanti.

## Fichiers clés

| Fichier | Rôle |
|---------|------|
| `api/esbuild.config.js` | Configuration du bundler |
| `api/scripts/generate-indexes.js` | Génération des index entités/migrations |
| `api/src/database/all-entities.ts` | Index des entités (généré) |
| `api/src/database/all-migrations.ts` | Index des migrations (généré) |
| `api/config/typeorm.config.ts` | Configuration TypeORM avec imports explicites |
| `front/quasar.config.js` | Orchestration du build (beforeBuild) |
| `front/src-electron/electron-main.ts` | Lancement du serveur en production |
| `front/src-electron/backend-supervisor.ts` | Disponibilité, reprise et arrêt sérialisés |
| `front/src-electron/electron-preload.ts` | Bridge renderer et connexion au backend |
| `api/src/desktop-http.ts` | Contrôle du secret de session et CORS de développement |
