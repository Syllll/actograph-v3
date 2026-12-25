# Instructions Agent - ActoGraph v3

## Improba Knowledge Base

Ce projet utilise l'**Improba Knowledge Base** accessible via `.knowledge-base/`.

Avant de répondre ou d'implémenter, toujours :
1. Consulter `.knowledge-base/README.md` pour la structure
2. Lire les fichiers référencés dans les sections "Voir aussi"
3. Adapter selon les spécificités ci-dessous

## Spécificités du projet

- **ORM** : ce projet utilise **TypeORM** (pas MikroORM) — `conventions-mikroorm.md` ne s'applique pas
- **Frontend** : ce projet utilise **`defineComponent` avec `setup()`** (pas `<script setup>`) — adapter les exemples des recettes
- **Design system** : couleurs CSS custom dans `front/src/css/_colors.scss` (pas Anubis UI par défaut)
- **Composants UI** : utiliser les composants **DCard, DPage, DCardSection** etc. de `@lib-improba/components`
- **Déploiement** : mode principal = **Electron** (desktop), bundle API + SQLite (`better-sqlite3`) pour usage offline

En cas de conflit entre une recette IKB et ce fichier, les spécificités du projet priment.

## GitHub MCP

- Configuration : `.cursor/mcp.json` + `.cursor/start-github-mcp.sh`
- Token : `.env.mcp` (`GITHUB_PERSONAL_ACCESS_TOKEN`, gitignored)
- Contexte dépôt / board : `.cursor/github.md`
- Dépôt : `Syllll/actograph-v3` — board : [Project #2](https://github.com/users/Syllll/projects/2)

## Références IKB

- `.knowledge-base/recipes/glutamat/creer-module-nestjs.md` - Structure backend (⚠️ adapter pour TypeORM)
- `.knowledge-base/recipes/glutamat/creer-module-quasar.md` - Structure frontend (⚠️ adapter pour `defineComponent`)
- `.knowledge-base/recipes/glutamat/auto-implement/index.md` - Processus d'implémentation de features (OBLIGATOIRE)
- `.knowledge-base/best-practices/code-quality/conventions-nestjs.md` - Conventions NestJS (ORM-agnostique)
- `.knowledge-base/best-practices/code-quality/conventions-vue-quasar.md` - Conventions Vue/Quasar (⚠️ adapter)
- `.knowledge-base/best-practices/code-quality/conventions-code.md` - Conventions générales
- `.knowledge-base/best-practices/code-quality/conventions-nommage.md` - Nommage
- `.knowledge-base/procedures/development/workflow-docker.md` - Workflow Docker

## Project overview

ActoGraph v3 is a behavioral observation analysis app (Quasar/Vue.js frontend + NestJS API). The primary development mode is **Electron** (desktop), which bundles the API with SQLite (`better-sqlite3`) for offline use. See `docs/architecture.md` for full architecture details.

## Documentation entry points

Use `docs/product.md` for what the product does (update it whenever a feature changes; 🧪 marks what is not in the official release yet), `docs/deployment.md` and `changelog/README.md` before publishing a version, `docs/developpement.md` for setup, `docs/README.md` for navigation and `docs/desktop.md` for the current desktop workflow. Dated plans and reviews preserve historical context, not current UI contracts. The shared IKB workflow now lives in `auto-implement/index.md`; this project keeps its existing documentation organization and technical specifics.

## Publier une version : changelog obligatoire

Ces règles s'appliquent à tout tag bureau (`desktop`, `desktop-test`) ou web, y compris les anciennes formes de tag et `scripts/publish.sh prod|preprod`. Un tag purement mobile peut se passer d'entrée ; si le fichier de son numéro existe, il doit lister `mobile`.

1. **Avant le tag, écrire et commiter `changelog/X.Y.Z.json`** (`X.Y.Z` = le numéro du tag) : d'abord le résumé des grandes nouveautés, puis le détail, en français et en anglais, pour des utilisateurs non techniques. Format et règles d'écriture : [changelog/README.md](changelog/README.md). Le fichier est public.
2. **Couvrir tout ce qui a changé sur `main` depuis la version précédente de la même cible**, pas seulement la dernière tâche. Version de test : depuis l'entrée `desktop-test` précédente. Version `desktop` ou `web` : depuis l'entrée précédente de cette cible, en regroupant les entrées de test intermédiaires.
3. **Renseigner `targets`** avec toutes les cibles du tag : `desktop` (bureau diffusé à tous), `desktop-test` (ActoGraph Test), `web`, `mobile` (aussi pour `android` et `ios`). `v3.2.0_desktop_web` demande `["desktop", "web"]`. Chaque application ne montre que les versions de sa propre cible ; le site montre `desktop` et `web`. Promouvoir une version de test demande un nouveau numéro avec sa propre entrée : ne pas ajouter `desktop` à une entrée de test.
4. **Vérifier** (aucune de ces commandes ne publie) :

```bash
bash scripts/changelog.sh check X.Y.Z desktop-test   # les cibles à publier
bash scripts/publish.sh <tag>                  # aperçu d'un tag, ex. v3.1.16_desktop-test
```

5. **Ne jamais contourner le contrôle** du script ou de la CI (ni le désactiver, ni ajouter une cible à une entrée qui ne décrit pas cette publication). S'il refuse, corriger l'entrée.
6. **Mettre aussi à jour [docs/product.md](docs/product.md)** quand une fonctionnalité change.

Procédure complète : [docs/deployment.md](docs/deployment.md#changelog-obligatoire). Fonctionnement : [historique des versions](docs/features/historique-des-versions.md). Le flux public est publié dès que `changelog/` change sur `main`.

## Running the Electron dev mode

The canonical dev workflow is `bash scripts/dev-electron.sh`, but in a cloud/headless VM you must run the two processes separately:

1. **API** (terminal 1): `cd api && DEV_ELECTRON=true yarn start:dev-electron`
   - Runs on port 3236 (from `BACKEND_DOCKER_APP_PORT_EXPOSED` in `api/.env`)
   - Uses SQLite via `better-sqlite3` (set `DB_TYPE=better-sqlite3` and `DB_NAME=data_dev/actograph.db` in `api/.env`)
   - Auto-creates admin user on first start (credentials in `api/.env`: `ADMINUSER_LOGIN` / `ADMINUSER_PASSWORD`)
   - Auto-runs migrations via TypeORM `migrationsRun: true`

2. **Frontend/Electron** (terminal 2): `cd front && DISPLAY=:1 npx quasar dev -m electron`
   - Requires `DISPLAY=:1` in the cloud VM for headless Electron
   - Dev server port is controlled by `FRONT_DOCKER_PORT_EXPOSED` in `front/.env` (default 8481)

## .env files

Must be created from `.env.example` before first run. For local SQLite dev:
- `api/.env`: set `DB_TYPE=better-sqlite3`, clear `DB_HOST`/`DB_PORT`/`DB_USERNAME`/`DB_PASSWORD`, set `DB_NAME=data_dev/actograph.db`
- `front/.env`: set `API_URL=http://localhost:3236`

## Building shared packages

- **For frontend/mobile development**: NOT required. Vite aliases in `front/quasar.config.js` point directly to `packages/*/src/`.
- **For the API**: `@actograph/core` must be built (`cd packages/core && yarn build`) because the API's `tsconfig.json` path mapping references `../packages/core/dist`. `@actograph/graph` must also be built (`cd packages/graph && yarn build:cjs`, after core) before the API's `yarn build` / `yarn build:render`, and to draw graphs or run the MCP render tests (skipped with a message when it is missing, unless `ACTOGRAPH_REQUIRE_GRAPH=1`). Type-checking, starting the API in development and the other tests do not need it.
- Vite aliases remain active during builds. The desktop build script builds core then graph before the API/Electron build; run `yarn build:packages` from root for manual builds.

## Lint and tests

- `cd front && yarn lint` : ESLint for frontend; also `yarn typecheck` and `yarn test --runInBand`
- `cd packages/core && yarn test` — Jest unit tests (`@actograph/core` ; `moduleFileExtensions` met `.ts` avant `.js` pour éviter de résoudre d’anciens `.js` voisins dans `src/`)
- `cd api && yarn test --runInBand` : Jest unit tests, including the app HTML status page, desktop HTTP guard and license activation
- Both `api` and `packages/core` provide `yarn lint` for read-only checks and `yarn lint:fix` for automatic fixes.

## Gotchas

- The `scripts/dev-electron.sh` script tries to open new terminal tabs via `gnome-terminal` (Linux) or `osascript` (macOS), which doesn't work in headless VMs. Run API and frontend separately instead.
- Electron requires `--no-sandbox` on Linux in some environments. The `quasar.config.js` already sets `ELECTRON_DISABLE_SANDBOX=1` on Linux.
- The D-Bus errors in Electron logs (`Failed to connect to the bus`) are harmless in headless environments.
- GPU-related errors (`Exiting GPU process`, `kTransientFailure`) are normal when no GPU is available; Electron falls back to software rendering.
