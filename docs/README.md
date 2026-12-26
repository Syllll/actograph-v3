# Documentation ActoGraph

**Commencer par [le produit](product.md)** : ce que fait ActoGraph, écran par écran, ce qui est disponible et ce qui est en test. Pour une présentation rapide, voir le [README](../README.md).

## Utiliser ActoGraph

| Guide | Contenu |
|---|---|
| [Le produit](product.md) | Toutes les fonctionnalités, les applications, les versions et les limites |
| [Parcours bureau](desktop.md) | De la création d'une chronique à son export, pas à pas |
| [Chroniques et fichiers](chronic.md) | `.jchronic`, import `.chronic` V1, duplication, fusion et sauvegarde automatique |
| [Types de chronique](features/types-de-chronique.md) | Les cinq types, les interfaces, les conversions et la compatibilité |
| [Protocoles](protocol.md) | Catégories, observables, ordre, copie, CSV et Excel |
| [Relevés](reading.md) | Types, horodatage, édition, synchronisation et API |
| [Pauses](pauses.md) | Calendrier, chronomètre, vidéo, graphe et statistiques |
| [Graphiques](graph.md) | Axes, zoom, période affichée, mise en forme et export |
| [Ajuster et annoter](features/ajuster-annoter-graphe.md) | Corriger les relevés et commenter depuis le graphe : gestes, format et limites |
| [Projets](features/projets.md) | Comparer des chroniques, rapprochements, calculs, routes et fichier de projet |
| [Statistiques](statistics.md) | Vues, règles de calcul et exports |
| [Parcours](features/parcours.md) et [Atelier](features/atelier.md) | Raconter plusieurs années en frises, sur un seul écran |
| [Historique des versions](features/historique-des-versions.md) | Nouveautés par version, fenêtre de mise à jour et flux public |
| [Assistants IA (MCP)](features/mcp.md) | Accès d'une application d'IA aux chroniques : portes bureau et web, outils, confirmations, annulation |

## Comptes, licences et site

| Question | Où regarder |
|---|---|
| Qui paie, combien, et quel compte utiliser ? | [Comptes, droits et licences](comptes-et-licences.md) |
| Pourquoi une activation échoue-t-elle ? | [Validation des licences](license-validation.md) |
| Comment fonctionnent la connexion locale et le cloud ? | [Authentification](authentification.md) |

## Développer, construire et publier

| Guide | Contenu |
|---|---|
| [Développer ActoGraph](developpement.md) | Préparer un clone, lancer Electron, tester, construire |
| [Architecture](architecture.md) | Electron, preload, superviseur, API locale, SQLite et packages |
| [Moteur de graphe](graph-engine-v2.md) | Architecture interne du moteur de rendu PixiJS |
| [Monorepo et builds](monorepo-build.md) | Installations indépendantes, alias et ordre de compilation |
| [Build Electron](electron-desktop-build.md) | esbuild, SQLite natif, démarrage supervisé, mises à jour |
| [Publication et déploiement](deployment.md) | Tags, canaux, plateformes, signature et reprise de CI |
| [Changelog](../changelog/README.md) | Le fichier obligatoire de chaque version bureau ou web : format et écriture |
| [Recette du bureau](plans/20261217-recette-bureau.md) | Tester avec ActoGraph Test, sans toucher aux installations existantes |
| Mises à jour d'ActoGraph Test : [natives](test-native-updates.md), [Linux](test-linux-updates.md) | Publier et vérifier les mises à jour de la version de test |

Chaque sous-projet a son README : [frontend](../front/README.md), [API](../api/README.md), [mobile](../mobile/README.md), [core](../packages/core/README.md) et [graph](../packages/graph/README.md). Les règles pour les agents sont dans [AGENTS.md](../AGENTS.md).

### Version web, en développement

| Guide | Contenu |
|---|---|
| [ActoGraph Web](web.md) | Lancer le service en local et connaître les parcours disponibles |
| [PostgreSQL](web-postgresql.md) | Migrations et maintenance |
| [Reprise des données](migration-donnees-web.md) | Passer de SQLite à PostgreSQL |
| [Exploitation](web-postgres-ops.md) | Sauvegarder et restaurer |
| [Revue du plan et décisions](plans/20261217-version-web-etudiante-revue.md) | Ordre des lots et choix retenus |

## Documents datés

Ils gardent le contexte d'un travail passé et ne décrivent pas forcément l'interface actuelle.

- [`plans/`](plans/) : plans de réalisation.
- [`reviews/`](reviews/) : revues et comptes rendus, dont le [cycle de vie Electron](reviews/2026-10-01-electron-lifecycle.md) et l'[UX du bureau](reviews/20260922172700-cr-ux-desktop-Morgane-Le-Moal.md).
- [`audits/`](audits/) : audits, dont celui du [mobile](audits/2026-09-09-mobile/rapport.md).
- [`archives/`](archives/) : anciennes notes de fonctionnalités et anciens états des tickets. L'état courant est sur le [board GitHub](https://github.com/users/Syllll/projects/2).

## Tenir la documentation à jour

- **Une fonctionnalité change** : mettre à jour son guide et la [page produit](product.md). Marquer 🧪 ce qui n'est pas encore dans la version officielle.
- **Une version est publiée** : écrire d'abord son [entrée de changelog](deployment.md#changelog-obligatoire).
- **Une version officielle sort** : retirer les marques 🧪 concernées, corriger les numéros de version et refaire les captures de [`images/`](images/) si l'écran a changé.
- **Un prix ou une offre change** : corriger le [README](../README.md) et [comptes et licences](comptes-et-licences.md).
- **Un document est périmé** : le déplacer dans `archives/` en gardant son nom, puis corriger les liens.

Les guides vivent directement dans `docs/`, les documents de fonctionnalité dans `features/`. Les documents datés se nomment `{YYYYMMDDhhmmss}-{ticket éventuel}-{nom}-{auteur}.md`. `docs/temp/` sert aux notes temporaires, que Git ignore. Les captures n'emploient que des données fictives.
