# Architecture du bureau et de l’application web

ActoGraph bureau associe Electron, le frontend Quasar/Vue 3, une API NestJS et une base SQLite TypeORM locale. La [version web](#application-web) réutilise le frontend et l’API du bureau. Le mobile possède son propre parcours.

## Processus et données

```text
Fenêtre Quasar/Vue (renderer)
        | bridge window.api via electron-preload.ts
        v
Processus principal Electron
        | superviseur + IPC de disponibilité/arrêt
        v
API NestJS embarquée (api.bundle.js)
        | TypeORM + better-sqlite3
        v
Base locale dans userData/actograph.sqlite
```

Le renderer appelle aussi l'API HTTP locale pour les opérations métier. En production, l'API écoute sur `127.0.0.1` avec un port disponible choisi au lancement. Le secret de session `ACTOGRAPH_DESKTOP_TOKEN` est transmis au sous-processus et la connexion est fournie au renderer par le preload. Le JWT local s'ajoute pour les routes métier. Ce secret n'est pas le token cloud.

Le processus principal maintient une seule instance de l'application. Le superviseur attend le message IPC `backend-ready`, puis une réponse HTTP de santé du même processus, avant de déclarer l'API prête. Il sérialise les essais, la reprise après crash et l'arrêt pour éviter des processus concurrents sur SQLite. À la fermeture, il demande un arrêt IPC, attend Nest/SQLite, puis applique les signaux de terminaison si nécessaire.

En développement Electron, l'API est lancée séparément avec `yarn start:dev-electron`, son port vient de `api/.env` et `API_URL` configure le frontend. Le mode `DEV_ELECTRON` active le comportement bureau de l'API. Voir [le guide de développement](developpement.md) pour les commandes.

La variante de recette [ActoGraph Test](plans/20261217-recette-bureau.md) conserve Electron et l’API embarquée. Elle utilise un [profil isolé](../api/config/desktop-test.ts), sans activation professionnelle ; le cloud et le dossier `Documents/Actograph` sont communs avec le bureau standard. Les paragraphes sur la licence et la distribution concernent le bureau standard.

## Stockage et accès

- SQLite conserve chroniques, protocoles, relevés, utilisateurs locaux et licences.
- Les [projets](features/projets.md) référencent les chroniques par `project_members`. Le module `ProjectsModule` produit les périodes compactes. Le code partagé dans `packages/core/src/projects` calcule les groupes et statistiques et valide les fichiers `.jproject`.
- TypeORM applique automatiquement les migrations. `synchronize` est désactivé.
- `access.json` conserve le choix étudiant ou la clé pro. Le compte local Electron est créé et connecté automatiquement. Il est distinct du compte actograph.io.
- Les fichiers `.jchronic` permettent d'exporter/importer une chronique indépendamment des IDs de la base. L'autosave écrit des fichiers de récupération via Electron.
- La vidéo est référencée par un chemin local. Elle n'est pas incorporée au fichier `.jchronic`.

L'activation d'une nouvelle licence pro contacte le serveur de licences. Une licence déjà enregistrée peut fonctionner hors ligne si la copie locale reste valide. L'accès étudiant ne nécessite pas de clé. Voir [validation des licences](license-validation.md).

## Projets de comparaison

Le [contexte Vue](../front/src/composables/use-projects/data.ts) charge les résumés pour la liste, puis une analyse à l’ouverture. Il conserve les périodes hors de la réactivité profonde. **Comparer par** réutilise les lignes préparées. Les réglages de temps et les rapprochements déclenchent un nouveau calcul local. Le [graphe de projet](../front/src/pages/userspace/project/graph/) dessine en SVG les lignes visibles. Les annotations des graphes individuels ne font pas partie des données d’analyse.

Le [service NestJS](../api/src/core/projects/projects.service.ts) vérifie le propriétaire du projet et de ses membres. HTTP ouvre une transaction. Les [outils MCP](../api/src/mcp/domain/projects/projects.ts) passent leur gestionnaire de transaction au même service, y compris pour simuler une édition. Les deux utilisent les fonctions de [core](../packages/core/src/projects/) pour rapprocher les protocoles et préparer les périodes par lots avec le moteur des statistiques individuelles. La page et les outils calculent les mêmes indicateurs sur ces périodes.

- Les deux registres de migrations ajoutent `projects`, `project_members` et le journal séparé `mcp_project_interventions`. Les associations utilisent le couple chronique et identifiant stable de l’élément de protocole. Une mise en corbeille masque le lien. Une restauration le rend visible.
- SQLite sérialise les transactions. PostgreSQL verrouille le propriétaire puis les chroniques dans l’ordre des identifiants. Une révision périmée provoque un conflit HTTP 409. L’écran recharge la version courante et demande confirmation avant de réappliquer la modification.
- La copie réutilise les membres. L’[import de projet](features/projets.md#fichier-et-transactions) réserve le quota web en une fois et recrée les chroniques et leurs liens dans une transaction. Les références du fichier utilisent des positions et des noms. Le format individuel reste inchangé.

## Packages et applications

| Partie | Responsabilité |
|---|---|
| `api/` | API NestJS, TypeORM, contrôles d'accès et import/export |
| `front/` | Interface web/bureau, shell Electron et bridges natifs |
| `packages/core/` | Types, statistiques, correction des relevés, validation et parser `.chronic` v1 |
| `packages/graph/` | Façade `PixiApp`, moteur v2, axes et rendu PixiJS partagé |
| `mobile/` | Application Capacitor Android/iOS, stockage et synchronisation propres au mobile |

Le dépôt utilise des références `file:` sans workspaces. Vite consomme les sources partagées. L'API dépend de core compilé dans `dist`. Voir [monorepo et builds](monorepo-build.md).

## Le bandeau de la chronique et la marge des pages

`ChronicleHeader` (`front/src/components/chronicle-identity/`) est le même en haut de Protocole, Observation, Graphe, Statistiques et Atelier : nom complet (deux lignes au plus, une sur un écran bas, le reste dans l'info-bulle), puce du type et « Faire une copie ». Une page le place dans l'emplacement `header` de `DPage` : la page prend alors la hauteur de la fenêtre et défile sous lui. Une commande propre à la page va dans son emplacement par défaut (« Interface complète » dans l'Atelier). Dessous, sur une page qui n'est pas au menu de la chronique, une barre donne le retour et les pages voisines ([Atelier](features/atelier.md#type-interface-et-navigation)). Ses libellés deviennent des icônes selon la largeur du bandeau, pas celle de la fenêtre. Les fenêtres détachées ne l'ont pas : le nom est dans leur titre, le type dans la barre de session.

Le contenu d'une page commence à 16 px du menu de gauche : bandeau, titre, barre d'outils, cartes. Les étapes de ce menu dépendent du type de la chronique, jamais de la page affichée ; la barre du bas, sur téléphone, montre les mêmes. Dans ce menu, icônes et libellés sont alignés d'une section à l'autre ; quand la fenêtre est trop basse, « Voir la suite » signale les entrées cachées.

## Application web

La [SPA](web.md) réutilise le routeur, les écrans et les packages du bureau. Quasar choisit la cible au build. En SPA, le routeur conserve le hash, le démarrage installe une implémentation navigateur de `window.api` et les routes de la passerelle bureau renvoient à l’espace utilisateur protégé. Electron conserve son preload natif, son superviseur et ses fichiers locaux. Le mode [de l’API](../api/config/mode.ts) dépend du sous-processus ou de `DEV_ELECTRON`, indépendamment du build du front.

### Frontend et sessions

Le [pont navigateur](../front/src/platform/web-bridge/index.ts) utilise les sélecteurs de fichiers et les téléchargements. Il ne dispose pas du dossier de récupération d’Electron. Le [registre vidéo](../front/src/platform/web-bridge/file-registry.ts) garde le fichier en mémoire et permet de le partager entre les panneaux de la même session pour la même chronique. La vidéo reste sur le poste. Si le navigateur perd l’accès au fichier, l’utilisateur doit le sélectionner de nouveau.

Les boutons, la vidéo et le mini-graphe utilisent des panneaux détachés et `BroadcastChannel`. Le [verrou de la chronique](../front/src/composables/use-observation/owner-lock.ts) repose sur Web Locks. Un autre onglet qui ne peut pas obtenir le verrou reste en lecture seule. La coordination entre postes repose sur la session unique du serveur. Une nouvelle connexion avec le même compte invalide la précédente.

### API et stockage

1. Le navigateur envoie les identifiants à l’API du site, simulée pour la recette locale. L’API métier vérifie le jeton du site et consulte les droits professionnels avant d’émettre son propre JWT. Voir le [contrat des sessions web](authentification.md#version-web).
2. Une instance NestJS dessert les utilisateurs de la SPA. Elle charge les contrôleurs métier et le [contrôleur web](../api/src/core/security/controllers/web-session.controller.ts). Le mode web exclut les contrôleurs de comptes locaux, d’administration et de licences. Le [middleware HTTP](../api/src/web-http.ts) applique les limites par IP et les plafonds de requête. Le [service de session](../api/src/core/security/services/web-session.service.ts) distingue les comptes derrière une IP commune.
3. PostgreSQL 18 conserve profils, associations avec le site, sessions, projets et chroniques dans une base dédiée. Le [registre de migrations web](../api/migrations/postgres/index.ts) est distinct de celui du bureau. Les services métier partagent les mêmes entités. Les [verrous de transaction](../api/src/core/observations/services/observation-write-lock.ts) portent sur le propriétaire pour les quotas, puis sur la chronique pour les écritures. Les [opérations de session](../api/src/core/security/repositories/web-account.repository.ts) coordonnent les connexions par identifiant de site.
4. Le [garde global](../api/src/core/users/guards/web-route.guard.ts) réserve les routes sans JWT à la santé, à l’échange de jeton et au renouvellement. Les requêtes métier utilisent l’identité vérifiée côté serveur. Voir les [contrôles et règles de maintenance](web-postgresql.md).

L’API web ignore `api/.env`. Les variables du processus suffisent en test et en production. En développement, `api/.env.web` peut les compléter. Le [guide web](web.md) distingue les essais locaux du déploiement prévu dans le [plan de réalisation](plans/20261217-version-web-etudiante-revue.md).

## Cloud et site

Le site actograph.io, son espace client et son serveur de licences/cloud vivent dans un dépôt séparé. La connexion cloud du bureau appelle `/api/auth-tokens`, obtient un token opaque et utilise le contrat `X-Auth-Token`. Elle permet les transferts de chroniques et ne remplace pas la session JWT de l'API locale. Le travail local ne dépend pas d'une connexion cloud.

## Distribution

Le build compile NestJS, bundle l'API avec esbuild, copie la configuration et reconstruit `better-sqlite3` pour Electron. Les index d'entités et de migrations sont générés explicitement pour fonctionner dans le bundle. La CI officielle injecte aussi le validateur PKV privé et produit les installeurs signés ainsi que les métadonnées de mise à jour GitHub.

Voir [build Electron](electron-desktop-build.md), [publication](deployment.md), [authentification](authentification.md) et [parcours bureau](desktop.md).
