# Modèle Parcours

Le modèle Parcours prépare une chronique qui raconte un parcours sur plusieurs années (emplois, formations, lieux de vie) sous forme de frises datées. Ce n'est qu'un point de départ : il est proposé à la création, il règle des options générales que toute chronique peut régler elle-même, et son nom n'est pas enregistré. Une chronique créée avec ce modèle est une chronique en saisie manuelle comme une autre.

## Ce que le modèle règle

Le modèle est décrit par `buildManualChronicleMeta('parcours')` dans `packages/core/src/utils/chronicle-templates.ts`. À la création, il écrit dans `observation.meta` :

| Clé | Valeur | Effet |
|---|---|---|
| `entryMode` | `manual` | Saisie manuelle, sans enregistrement en direct |
| `openStateEnd` | `axisEnd` | Sans relevé Fin, un état encore ouvert se prolonge jusqu'à maintenant, sur le graphe et dans les statistiques |
| `timeDisplayFormat` | `dateOnly` | Relevés saisis et affichés en dates seules, enregistrés à midi |
| `graphFriezeLabels` | `auto` | Nom de l'état dans la frise, ou à côté s'il n'y tient pas |
| `graphFriezeHeight` | `26` | Frises plus basses |
| `readingsView` | `ranges` | La liste des relevés s'ouvre sur la vue Plages |
| `newCategoryDefaults` | `{ explicitEnd: true, displayMode: 'frieze' }` | Une nouvelle catégorie continue est une frise avec une fin explicite |

Les deux premières clés sont écrites pour toute chronique en saisie manuelle. L'unité de l'axe n'est pas imposée : l'axe automatique s'adapte à la durée visible.

Le reste est commun à toutes les chroniques : le START fixe le début du graphe et des statistiques (voir [Relevés](../reading.md#parcours-de-saisie-manuelle)), et une nouvelle catégorie ou un nouvel observable reçoit une couleur encore libre (voir [Protocoles](../protocol.md)).

## Créer une chronique

Dans **Nouvelle chronique**, l'entrée **Saisie manuelle** propose « Chronique classique » ou « Parcours (frise sur plusieurs années) ». Parcours impose le mode calendrier. L'accueil permet aussi de copier la chronique d'exemple, un parcours fictif de 2009 à 2024 dont les dates et le fuseau sont conservés.

Pour donner le même aspect à une chronique existante, régler les options une à une : format des dates et axes sur le graphe, mode « Frise » dans la personnalisation, vue Plages dans les relevés, fin explicite et groupe dans chaque catégorie.
