# Options générales du graphe et profil « Parcours »

| | |
|---|---|
| Date | 21 décembre 2026 |
| Branche | `feat/parcours-zoom-temporel`, tirée de `main` (`189776d`) |
| Origine | Demandes de Valérie Meylan du 18/12/2026 : fonction Parcours et zoom temporel par double curseur |
| Remplace | Le plan technique du 18/12/2026, dont il reprend les vérifications de code |

Ce document est la spécification commune des lots. Lire d'abord `AGENTS.md`, `docs/graph.md`, `docs/graph-engine-v2.md`, `docs/protocol.md` et `docs/reading.md`.

## 1. Principe : un cœur générique, un profil fin

Le plan du 18/12 décrivait Parcours comme une fonction à part, avec ses propres réglages (`meta.parcours.*`). Cette révision inverse la construction.

1. **Chaque capacité est une option générale** du graphe, du protocole ou des statistiques. Elle est utilisable dans toute chronique, elle est désactivée par défaut, et une chronique qui ne l'active pas garde exactement le rendu et le comportement actuels.
2. **« Parcours » est un profil** : `observation.meta.profile = 'parcours'`. Le profil ne porte aucune logique de rendu. Il fait trois choses : il applique des valeurs par défaut à la création, il change quelques libellés, et il affiche par défaut les vues orientées plages.
3. **Aucune clé de donnée ne contient le mot « parcours »**, sauf `profile`. Aucun `if (profile === 'parcours')` dans `packages/graph` ni dans `packages/core/src/statistics`. Le moteur ne connaît que des options.

Conséquence pour l'interface : aucun écran « Parcours ». Les réglages vivent là où l'utilisateur règle déjà la même famille de choses.

| Capacité | Générique ou profil | Où dans l'interface |
|---|---|---|
| Plage de temps visible (double curseur) | Générique, toutes chroniques | Réglette sous le graphe d'analyse |
| Unité d'axe calendaire (année, mois, semaine ISO, jour) et origine d'axe | Générique, chroniques en mode calendrier | Menu existant « Format d'affichage du temps » et menu « Axes » |
| Fin explicite d'un état | Générique, catégories continues | Option de la catégorie dans le protocole ; bouton « Fin » dans la saisie |
| Groupes de catégories | Générique | Page Protocole (champ Groupe) ; écart et titre sur l'axe Y |
| Hauteur des frises | Générique | Menu « Axes » du graphe |
| Étiquettes dans les frises | Générique | Tiroir de personnalisation, colonne par observable et réglage global |
| Arrière-plan ciblant un groupe | Générique | Sélecteur de cible existant du mode arrière-plan |
| Édition d'un état depuis le graphique | Générique, chroniques en saisie manuelle | Clic sur le graphe d'analyse |
| Vue « Plages » des relevés (début, fin, durée) | Générique, chroniques en saisie manuelle | Bascule Relevés / Plages dans la liste |
| Statistiques par groupe, durées en jours, mois, années | Générique | Page Statistiques |
| Trait vertical pour une catégorie ponctuelle | Générique | Mode d'affichage de la catégorie |
| Palettes de couleurs | Générique | Tiroir de personnalisation |
| Profil Parcours à la création | Profil | Dialogue de création, carte de la saisie manuelle |
| Vocabulaire (grande catégorie, sous-catégorie, plage) | Profil | i18n |
| Appliquer le profil à une chronique existante | Profil | Menu de la chronique |

## 2. Modèle de données

Tout tient dans les JSON existants (`observations.meta`, `protocols.items`). Aucune migration, ni SQLite ni PostgreSQL. Les clés suivent la convention à plat déjà en place (`timeDisplayFormat`, `graphXStretch`, `graphYCompact`). Toute lecture passe par un normaliseur de `packages/core` qui renvoie la valeur historique quand la clé est absente ou invalide.

```jsonc
// observations.meta
{
  "profile": "parcours",                    // absent = chronique classique
  "entryMode": "manual",
  "timeZone": "Europe/Paris",
  "timeDisplayFormat": "dateOnly",
  "graphTimeRange": { "start": "2010-01-01T00:00:00.000Z", "end": "2024-12-31T00:00:00.000Z" }, // absent ou null = tout
  "graphAxisUnit": "year",                  // auto (défaut) | year | month | isoWeek | day ; mode calendrier seulement
  "graphAxisOrigin": "2006-01-01",          // absent = borne de début actuelle (START)
  "graphFriezeHeight": 26,                  // 12 à 80, défaut 40
  "graphFriezeLabels": "auto",              // off (défaut) | auto | inside
  "categoryGroups": [ { "name": "Emploi", "showTitle": true } ]   // ordre d'affichage des groupes
}
// protocols.items, catégorie
{ "type": "category", "name": "Poste", "action": "continuous",
  "meta": { "group": "Emploi", "explicitEnd": true },
  "graphPreferences": { "displayMode": "frieze", "supportGroupName": null } }
// observable réservé de fin, créé quand explicitEnd passe à true
{ "type": "observable", "name": "Fin · Poste", "meta": { "role": "stateEnd" } }
// observable ordinaire
{ "type": "observable", "name": "Cheffe d'équipe", "graphPreferences": { "color": "#60a5fa", "showLabel": true } }
```

Règles :

- **Relevés inchangés.** Un état est un relevé `DATA` à sa date de début. Sa fin explicite est un relevé `DATA` portant le nom de l'observable de fin de sa catégorie. Un relevé ne désigne un observable que par son nom : le nom de l'observable de fin est donc unique dans le protocole (« Fin · <catégorie> », suffixé en cas de collision) et suit le renommage de la catégorie, relevés compris.
- **Observable de fin** (`meta.role = 'stateEnd'`) : jamais dessiné, absent de la légende, des statistiques et des exports de légende ; présenté dans la saisie comme un bouton « Fin » et non comme un observable. Les helpers `isStateEndObservable` et `getStateEndObservable(category)` vivent dans `packages/core`.
- **`meta` d'un item** : l'API le remplace en entier. Le front fusionne toujours avec l'existant (notamment `meta.position`).
- **API** : `main.ts` refuse les champs inconnus. Déclarer `showLabel` et `supportGroupName` dans `protocol-item-graph-preferences.dto.ts` et les nouvelles options de statistiques dans leurs DTO.
- **Dates sans heure** : en saisie date seule, l'instant enregistré est midi dans le fuseau de la chronique.
- **Compatibilité** : une version antérieure ou le mobile lit une chronique calendaire ordinaire ; l'observable de fin y apparaît comme un observable sans couleur. `convertMobileProtocolItems` transmet `meta`. Le `.jchronic`, l'échange tabulaire, la copie de protocole et la fusion conservent `meta` et les références par nom.

## 3. Interface, écran par écran

Écarts par rapport aux maquettes du 18/12 : pas de tiroir ni de dialogue propres à Parcours, pas de troisième type de chronique.

1. **Création** (`CreateObservationDialog.vue`). L'entrée « Saisie manuelle » propose déjà calendrier ou chronomètre. On y ajoute un choix de modèle : « Chronique classique » ou « Parcours (frise sur plusieurs années) ». Parcours force le calendrier et pose : `profile`, `timeDisplayFormat = dateOnly`, `graphAxisUnit = year`, `graphFriezeLabels = auto`, `graphFriezeHeight = 26`, et, pour les catégories créées ensuite, `displayMode = frieze` et `explicitEnd = true`.
2. **Réglette de temps** (`TimeRangeSlider.vue`, sous le graphe). Deux poignées, déplacement de la fenêtre entière, champs « Du » et « Au », bouton « Tout afficher », utilisable au clavier. Elle ne change pas les données : statistiques et relevés restent complets. L'export propose « plage visible » (défaut quand une plage est active) ou « chronique entière ». Le zoom molette existant reste une loupe.
3. **Menu du temps et des axes** (`graph/Index.vue`). En mode calendrier, le menu de format gagne l'unité d'axe. Le menu « Axes » gagne l'origine d'axe (date, bouton « Automatique ») et la hauteur des frises.
4. **Protocole**. Chaque catégorie a un champ « Groupe » (choix ou création) et, si elle est continue, une case « Fin explicite ». La page affiche les catégories par groupe, avec renommage et réordonnancement des groupes. L'observable de fin n'apparaît pas dans la liste des observables.
5. **Saisie** (`buttons-side`). Une catégorie à fin explicite affiche un bouton « Fin » distinct des observables.
6. **Liste des relevés**. En saisie manuelle : bascule « Relevés / Plages ». La vue Plages affiche catégorie, observable, début, fin, durée, et permet d'ajouter ou de modifier une plage. En `dateOnly`, la saisie et l'affichage se font en dates seules.
7. **Édition depuis le graphique**. En saisie manuelle, un clic sur un état ou sur une zone vide d'une ligne ouvre l'éditeur de plage (catégorie, observable existant ou nouveau, début, fin facultative). Un conflit ouvre le dialogue d'ajustement : aperçu avant et après, « Appliquer l'ajustement » ou « Annuler ». Rien n'est écrit avant l'accord.
8. **Tiroir de personnalisation**. Colonne « Étiquette » pour les observables des catégories en frise ; cible « groupe » pour un arrière-plan ; palettes.
9. **Statistiques**. Bascule « par catégorie / par groupe » quand des groupes existent ; durées exprimées en années, mois et jours quand la chronique dépasse 60 jours.
10. **Vocabulaire du profil**. Avec `profile = 'parcours'` : groupe → « grande catégorie », catégorie → « sous-catégorie », état → « plage ». Un seul helper i18n (`useChronicleVocabulary`) choisit la clé.

## 4. Lots, dans l'ordre

Chaque lot se termine avec lint, typecheck et tests verts sur les paquets touchés, et un commit. Chaque lot ajoute un test de non-régression prouvant qu'une chronique sans option garde le rendu actuel.

| Lot | Contenu | Paquets |
|---|---|---|
| G0 | Normaliseurs et helpers de `meta` dans `packages/core`, types, DTO API, transmission mobile | core, api |
| G1 | Plage de temps visible : `xAxis` à bornes visibles, `PixiApp.setTimeRange`, découpe des couches, réglette, persistance, export | graph, front |
| G2 | Graduations calendaires réelles, unité d'axe, origine d'axe | graph, front |
| G3 | Fin explicite d'un état, groupes de catégories, hauteur des frises ; protocole et saisie | core, graph, front, api |
| G4 | Statistiques : exclusion des fins, agrégation par groupe, durées longues | core, api, front |
| G5 | Plages : utilitaire pur plages ↔ relevés, conflits et ajustement ; vue Plages ; dates seules | core, front |
| G6 | Édition depuis le graphique : test de position, événements du moteur, éditeur et dialogue de conflit | graph, front |
| G7 | Étiquettes dans les frises (couche en espace écran, anti-collision, export SVG) ; arrière-plan de groupe | graph, front, api |
| P1 | Profil Parcours : création, valeurs par défaut, vocabulaire, application à une chronique existante | front, core |
| G8 | Trait vertical pour catégorie ponctuelle, palettes, chronique d'exemple Parcours | graph, front |
| V | Revue, recette à l'écran (web SPA), mise à jour de `docs/graph.md`, `docs/protocol.md`, `docs/reading.md` | tous |

Hors de cette branche : le journal complet des téléchargements étudiants (dépôt `website`, branche à part).

## 5. Garde-fous contre les régressions

- `x-axis.ts` : le calcul actuel des graduations reste le chemin par défaut. Le chemin calendaire ne s'exécute que si `graphAxisUnit` vaut autre chose que `auto`. Les bornes visibles valent les bornes de données quand `graphTimeRange` est absent.
- `iterContinuousDataPairs` : comportement inchangé sans observable de fin dans la catégorie.
- Axe Y : sans groupe ni hauteur réglée, mêmes positions au pixel près (test sur les valeurs de `y-axis`).
- Mini-graphe et mobile : mêmes options ignorées par défaut ; le mini-graphe n'applique pas `graphTimeRange`.
- Mesure de performance sur une chronique de plus de 5 000 relevés avant et après G1 et G7.

## 6. Questions encore ouvertes pour Valérie

Elles ne bloquent pas l'implémentation, chaque choix par défaut est réversible : précision au jour (retenue) ou dates incomplètes ; plage sans fin prolongée jusqu'à la fin de l'axe (retenu) ; ajustement qui raccourcit ou découpe la voisine (les deux proposés) ; statistiques de groupe par durée couverte (retenu) ou par somme ; noms définitifs.
