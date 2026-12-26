# Parcours

Parcours est l'un des cinq [types de chronique](types-de-chronique.md). Il raconte un parcours sur plusieurs années (emplois, formations, lieux de vie) sous forme de frises datées : dates sans heures, saisie manuelle, pas de vidéo. Il propose deux interfaces, l'[Atelier](atelier.md) (par défaut) et l'interface complète. Pour le reste, c'est une chronique comme les autres : mêmes données, même moteur de graphe, mêmes statistiques, même fichier `.jchronic`.

## Ce qu'il règle à la création

`buildChronicleCreation('parcours')` (`packages/core/src/chronicle-types/`) donne le mode calendrier et les valeurs de départ suivantes dans `observation.meta` :

| Clé | Valeur | Effet |
|---|---|---|
| `chronicleType` | `parcours` | Type de la chronique |
| `entryMode` | `manual` | Saisie manuelle, sans enregistrement en direct |
| `endRequired` | `true` | Sans relevé Fin, pas de statistiques, et le graphe s'arrête au dernier relevé |
| `timeDisplayFormat` | `dateOnly` | Relevés saisis et affichés en dates seules, enregistrés à midi |
| `graphFriezeLabels` | `auto` | Nom de l'état dans la frise, ou à côté s'il n'y tient pas |
| `graphFriezeHeight` | `26` | Frises plus basses |
| `readingsView` | `ranges` | La liste des relevés s'ouvre sur la vue Plages |
| `newCategoryDefaults` | `{ explicitEnd: true, displayMode: 'frieze' }` | Une nouvelle catégorie continue est une frise avec une fin explicite |

La chronique s'ouvre dans l'Atelier. Toutes les options générales restent modifiables. L'unité de l'axe n'est pas imposée : l'axe automatique s'adapte à la durée visible.

Convertir une chronique existante en Parcours ne pose que `newCategoryDefaults`, et `endRequired` si la saisie devient manuelle, chacune seulement si elle est absente. Les autres réglages (dates sans heures, frises, vue Plages) ne sont pas modifiés ; ils se règlent un à un. À l'inverse, convertir un Parcours vers un type en saisie directe, possible seulement sans relevé, retire `newCategoryDefaults` ; les réglages d'affichage restent.

Le reste est commun à toutes les chroniques : le START fixe le début du graphe et des statistiques (voir [Relevés](../reading.md#parcours-de-saisie-manuelle)), et une nouvelle catégorie ou un nouvel observable reçoit une couleur encore libre (voir [Protocoles](../protocol.md)).

## Créer une chronique

Dans **Nouvelle chronique**, choisir le type **Parcours** : seul le nom est demandé, et la chronique s'ouvre dans l'Atelier.

L'accueil permet aussi de copier la chronique d'exemple, un parcours fictif de 2009 à 2024 dont les dates et le fuseau `Europe/Paris` sont conservés. Cet exemple est défini dans `api/src/core/observations/services/observation/example.ts` ; c'est un Parcours déclaré comme ceux du dialogue.

## Interface

Le menu présente « Atelier » et « Statistiques » sur toutes les pages, que la chronique ait été créée en Parcours ou convertie. Protocole, Observation et Graphe s'ouvrent depuis l'Atelier (« Interface complète », « Tous les réglages ») : une barre sous le bandeau permet de passer de l'une à l'autre et de revenir à l'Atelier. Une nouvelle ouverture ramène toujours à l'Atelier. Règles de navigation et contenu de l'écran : [Atelier](atelier.md).

Les Parcours créés avec les versions de test 3.1.12 et 3.1.13 n'ont que `meta.interface = 'parcours'` : voir [Compatibilité](types-de-chronique.md#compatibilité).
