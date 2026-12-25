# Historique des versions

Référence de l'historique des versions (changelog) : ce que voit l'utilisateur, le format, le trajet des données et le code. Pour publier une version, suivre [Changelog obligatoire](../deployment.md#changelog-obligatoire).

## Ce que voit l'utilisateur

**Quand une mise à jour est détectée** (bureau seulement) :

- la fenêtre « Version X.Y.Z disponible » (« ActoGraph Test X.Y.Z est disponible » en test) s'ouvre directement ;
- elle montre, avant le téléchargement, toutes les versions de la même cible plus récentes que celle installée, jusqu'à la version proposée : date, titre, résumé, et détail derrière « Voir le détail » ;
- pendant la lecture, « Lecture des nouveautés… » ; les boutons restent utilisables ;
- sans entrée à montrer, « Le détail de cette version n'est pas encore disponible. » ;
- « Télécharger la mise à jour » ou « Plus tard ». Après « Plus tard », l'accueil affiche « Mise à jour disponible : version X.Y.Z », qui rouvre la fenêtre.

**À tout moment** (bureau et web) :

- le numéro « Version X.Y.Z » à l'accueil, en bas du Centre d'aide ;
- le lien « Historique des versions » au même endroit et dans Aide, onglet « À propos » ;
- la liste des versions **de cette application**, de la plus récente à la plus ancienne, jusqu'à la version utilisée. Une phrase le dit en tête : « Versions d'ActoGraph Test », « Versions de l'application de bureau » ou « Versions de l'application web ».

**Sur actograph.io** : la page [Historique des versions](https://actograph.io/fr/release-notes) liste les versions de production du bureau et du web, chacune avec la mention « Bureau » ou « Web ».

Le texte suit la langue de l'interface : français, sinon anglais.

## Format

Un fichier par version, `changelog/X.Y.Z.json`, avec `version`, `date`, `targets`, puis `fr` et `en` (`title`, `summary`, `details.added|improved|fixed`). Champs, bornes et règles d'écriture : [changelog/README.md](../../changelog/README.md).

## Cibles : bureau, bureau test, web, mobile

`targets` liste où la version a été publiée, d'après les cibles de son tag (`scripts/release-tag.sh`) : `desktop`, `desktop-test`, `web`, `mobile` (Android et iOS). Un même numéro peut porter plusieurs cibles, publiées par un tag ou par plusieurs.

| Qui lit | Entrées visibles |
|---|---|
| ActoGraph Test | `desktop-test` |
| Application de bureau diffusée à tous | `desktop` |
| Application web | `web` |
| Page du site | `desktop` et `web` |

Chaque application ne montre que les versions de sa propre cible, dans l'historique comme dans la fenêtre de mise à jour. Les versions `mobile` ne sont montrées nulle part pour l'instant. Une entrée `desktop` regroupe donc tout ce qui a changé depuis la version `desktop` précédente. Ce que chaque tag exige est dans [Cibles](../deployment.md#cibles).

L'application web ne liste que les versions `web` : tant qu'aucune n'est publiée (c'est le cas au 25 décembre 2026), son historique affiche « L'historique de cette version n'est pas encore disponible. ». Le premier tag web y fait entrer sa propre version, puisque son entrée doit lister `web`.

## Le trajet des données

**Entrées embarquées** (historique) :

1. `front/quasar.config.js` lit les fichiers `changelog/X.Y.Z.json` au build et les place dans la constante `CHANGELOG`. L'image web copie aussi le dossier (`docker/web/Dockerfile.front`).
2. L'application les valide, puis affiche celles de sa cible jusqu'à sa version. Aucun réseau n'est nécessaire.

**Flux public** (nouveautés d'une mise à jour, bureau) :

1. [pages.yml](../../.github/workflows/pages.yml) génère `changelog.json` avec `scripts/changelog.sh feed` quand `changelog/` change sur `main`.
2. Il est servi à l'adresse `https://syllll.github.io/actograph-v3/changelog.json`, sous la forme `{ "schema": 1, "entries": […] }`. Il contient toutes les entrées, sauf celles publiées pour ActoGraph Test seulement, dont il garde les 30 plus récentes : une application n'a besoin que des versions postérieures à la sienne. Chaque entrée y porte en plus un champ `channel` calculé (`stable` si elle liste `desktop` ou `web`, sinon `test`), que lisent les applications publiées avant les cibles. La génération échoue au-delà de 400 Kio.
3. Le processus principal Electron le télécharge (canal IPC `get-changelog-feed`, refusé quand les mises à jour sont désactivées) et transmet le texte brut à l'interface.
4. L'interface le valide, le complète avec les entrées embarquées (le flux l'emporte en cas de doublon) et garde les versions concernées. Le résultat est gardé en mémoire pour la version proposée : rouvrir la fenêtre ne relit pas le flux. Après un échec, la réouverture réessaie.

La page « Historique des versions » d'actograph.io lit le même flux (dépôt `actograph-website`, `front/src/shared/changelog/`).

## Garde-fous

- **Texte brut, jamais de HTML** : l'affichage passe par des interpolations Vue ; retours à la ligne, caractères de contrôle et marques de sens d'écriture sont refusés.
- **Bornes** : longueur et nombre des textes, 500 entrées lues au plus. Une entrée invalide est écartée, les autres restent.
- **Flux** : adresse fixe, sans cookies, redirection refusée, réponse 200 seulement, 8 secondes et 512 Kio au plus. Le téléchargement ne lève jamais d'erreur. Le contenu n'est pas signé : il est seulement affiché, après validation.
- **Repli** : flux indisponible, seules les entrées embarquées restent. Comme elles s'arrêtent normalement à la version installée, la fenêtre indique alors que le détail n'est pas disponible. La mise à jour reste proposée.
- **Build** : un dossier `changelog/` absent ou un JSON illisible arrête le build.
- **Publication** : sans entrée valide qui liste les cibles du tag, pas de tag bureau ou web ([ce qui est refusé](../deployment.md#ce-qui-est-refusé)). Les règles du script doivent rester alignées sur `validate.ts`, et sa liste de cibles sur `CHANGELOG_TARGETS`.
- **Cible inconnue** : une application écarte d'une entrée du flux les cibles qu'elle ne connaît pas, sans écarter l'entrée.

## Où est le code

| Rôle | Fichiers |
|---|---|
| Format, validation, sélection, typographie française | `packages/core/src/changelog/` |
| Contrôle, flux et texte de release | `scripts/changelog.sh` |
| Téléchargement du flux | `front/src-electron/changelog-feed.ts`, `electron-main.ts`, `electron-preload.ts` |
| Service de l'interface | `front/src/services/changelog/index.service.ts` |
| Écrans | `front/src/components/changelog/` |
| Fenêtre de mise à jour et rappel | `front/src/components/update-modal/Index.vue`, `front/src/composables/use-available-update.ts`, `front/src/pages/Index.vue` |
| Numéro de version web | `front/quasar.config.js`, `docker/web/` (`ACTOGRAPH_APP_VERSION`, lue pour le build web seulement) |

Tests : `packages/core/src/__tests__/changelog/`, `scripts/changelog.test.cjs`, `front/src-electron/__tests__/changelog-feed.test.ts`, `front/src/services/changelog/index.service.test.ts`, `front/src/components/changelog/*.test.ts`, `front/src/platform/build-version.test.ts`.

## Limites connues

- ActoGraph Test lit le flux sans le proxy du système, comme ses mises à jour. C'est le seul hôte tiers (GitHub Pages) qu'il contacte.
- Une mise à jour réelle, de bout en bout, avec ses nouveautés lues en ligne, n'a pas été essayée.
- Le flux est publié dès la fusion sur `main`, donc un peu avant la fin des builds. Une entrée peut être lisible avant que sa version soit téléchargeable. L'application n'est pas concernée (elle s'arrête à la version installée ou proposée) ; la page du site masque les versions plus récentes que la dernière release publiée.
- L'historique embarqué ne montre que les entrées présentes au build : une correction de texte n'y apparaît qu'à la version suivante.
- Les applications déjà installées cessent de lire un flux de plus de 512 Kio. C'est pourquoi le flux ne garde que les 30 dernières entrées réservées à ActoGraph Test et que sa génération échoue à 400 Kio (environ 35 Kio pour 18 versions aujourd'hui) : l'alerte arrive à la publication, pas chez les utilisateurs. Il faudra alors réduire le nombre d'entrées publiées.
