# Modèle Parcours

Le modèle Parcours prépare une chronique qui raconte un parcours sur plusieurs années (emplois, formations, lieux de vie) sous forme de frises datées. Ce n'est qu'un point de départ : il est proposé à la création, il règle des options générales que toute chronique peut régler elle-même, et son nom n'est pas enregistré. Une chronique créée avec ce modèle est une chronique en saisie manuelle comme une autre.

## Ce que le modèle règle

Le modèle est décrit par `buildManualChronicleMeta('parcours')` dans `packages/core/src/utils/chronicle-templates.ts`. À la création, il écrit dans `observation.meta` :

| Clé | Valeur | Effet |
|---|---|---|
| `entryMode` | `manual` | Saisie manuelle, sans enregistrement en direct |
| `endRequired` | `true` | Sans relevé Fin, pas de statistiques, et le graphe s'arrête au dernier relevé |
| `timeDisplayFormat` | `dateOnly` | Relevés saisis et affichés en dates seules, enregistrés à midi |
| `graphFriezeLabels` | `auto` | Nom de l'état dans la frise, ou à côté s'il n'y tient pas |
| `graphFriezeHeight` | `26` | Frises plus basses |
| `readingsView` | `ranges` | La liste des relevés s'ouvre sur la vue Plages |
| `newCategoryDefaults` | `{ explicitEnd: true, displayMode: 'frieze' }` | Une nouvelle catégorie continue est une frise avec une fin explicite |
| `interface` | `parcours` | La chronique s'ouvre dans l'Atelier ; le menu présente « Atelier » et « Statistiques ». Ne change que l'écran (voir ci-dessous) |

Les deux premières clés sont écrites pour toute chronique en saisie manuelle. L'unité de l'axe n'est pas imposée : l'axe automatique s'adapte à la durée visible.

Le reste est commun à toutes les chroniques : le START fixe le début du graphe et des statistiques (voir [Relevés](../reading.md#parcours-de-saisie-manuelle)), et une nouvelle catégorie ou un nouvel observable reçoit une couleur encore libre (voir [Protocoles](../protocol.md)).

## Créer une chronique

Dans **Nouvelle chronique**, l'entrée **Saisie manuelle** propose « Chronique classique » ou « Parcours (frise sur plusieurs années) ». Parcours impose le mode calendrier. L'accueil permet aussi de copier la chronique d'exemple, un parcours fictif de 2009 à 2024 dont les dates et le fuseau sont conservés.

Pour donner le même aspect à une chronique existante, régler les options une à une : format des dates et axes sur le graphe, mode « Frise » dans la personnalisation, vue Plages dans les relevés, fin explicite et groupe dans chaque catégorie.

## Écran Atelier

Parcours est un type de chronique (`packages/core/src/chronicle-types/`) qui propose deux interfaces : l'Atelier, par défaut, et l'interface complète. `meta.interface` retient l'interface choisie ; elle choisit l'écran et le menu, rien d'autre (ni valeur par défaut, ni calcul, ni rendu). Dans l'Atelier, le menu présente « Atelier » et « Statistiques » ; en interface complète, les étapes habituelles précédées d'une entrée « Atelier ». Les autres types n'ont que l'interface complète. Une chronique 3.1.12 ou 3.1.13 avec `meta.interface` à `parcours`, en saisie manuelle, en dates et sans vidéo, est lue comme un Parcours. Règles de navigation, contenu de l'écran et manière de l'étendre : [Atelier](atelier.md). Voir aussi [le plan](../plans/20261223-atelier-parcours-Sylvain-Meylan.md).
