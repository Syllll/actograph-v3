# Atelier : un écran simple sur les briques partagées

L'Atelier est **un écran de plus**, pas un type de chronique. Une chronique affichée dans l'Atelier reste une chronique ordinaire : mêmes données, même moteur de graphe, mêmes statistiques, même fichier `.jchronic`. Plan d'origine et décisions : [plan du 23 décembre 2026](../plans/20261223-atelier-parcours-Sylvain-Meylan.md).

## Ce que montre l'écran

Route `user_atelier`, page `front/src/pages/userspace/atelier/Index.vue`.

- **Bandeau** : nom de la chronique, « Statistiques », « Interface complète ».
- **Barre Affichage** : hauteur des bandeaux (petit 18 px, moyen 26 px, grand 40 px), étiquettes (oui ou non), couleurs (dialogue des palettes), exporter l'image (PNG du graphe, plage visible), « Tous les réglages » (interface complète, page Graphe).
- **Colonne des lignes** (260 px, à gauche) : un titre éditable par grande catégorie (groupe), une ligne par catégorie avec son nom éditable, une poignée pour la glisser et un menu court (monter, descendre, changer de grande catégorie, supprimer avec la confirmation de la page Protocole). « + » sur le titre d'un groupe ajoute une ligne dans ce groupe ; « Ajouter une grande catégorie » crée un groupe et sa première ligne. Chaque ligne est posée à la hauteur de son bandeau d'après `PixiApp.getRowLayout()` et suit l'événement `layout` (zoom, déplacement, réglette, redimensionnement). La molette sur la colonne est transmise au graphe. Des pointillés repèrent les lignes sur le tracé, même vides.
- **Graphe** (`GraphCore`, sans la barre d'outils de la page Graphe) : un clic dans une ligne vide ouvre le panneau de plage en création, un clic sur une plage l'ouvre en modification.
- **Panneau de plage ancré** (`front/src/components/ranges/RangeEditPanel.vue`) : intitulé libre avec les intitulés de la ligne en suggestions (un intitulé nouveau crée l'observable), début, fin facultative (vide : en cours), couleur de l'intitulé, supprimer. Un chevauchement montre l'ajustement proposé (avant, après, une ligne chacun), sa variante s'il y en a une, « Appliquer l'ajustement » et « Annuler ». La question « reculer le début ? » s'y affiche aussi. Entrée valide, Échap annule, un geste ailleurs referme.
- **Événements** : « Ajouter une ligne d'événements » crée une catégorie ponctuelle en trait vertical sur tout le graphe ; « Ajouter un événement » ouvre un petit panneau (intitulé, date).
- **Sans ligne sur le graphe** : les catégories sans bandeau (arrière-plan, masquées, normales sans observable) sont listées au pied de la colonne ; une catégorie continue y reçoit une plage par le même panneau.
- **État vide** : trois phrases, « Ajouter une grande catégorie » et « Partir de l'exemple » (copie de l'exemple Parcours, comme depuis l'accueil).

Chroniques qui ne s'y prêtent pas, sans condition sur la préférence : au chronomètre, les champs et la réglette sont en durées ; enregistrée en direct, le clic n'édite pas (règle de `use-graph-plot-editing`) et une ligne « Les relevés de cette chronique s'enregistrent dans la page Observation » ouvre l'interface complète sur cette page ; en lecture seule, colonne et barre ne sont pas modifiables.

## La règle de la préférence

`observation.meta.interface` vaut `parcours` ou est absente (écrite `null` au retour). Elle choisit l'écran, rien d'autre.

1. **Elle n'est lue que par la navigation** : `front/src/composables/use-chronicle-interface/` (lecture et bascule), `use-chronicle-navigation`, `use-chronicle-actions`, `platform/observation-session.ts`, le routeur et les boutons de `components/chronicle-interface/`. Test : `chronicle-interface-guard.test.ts`.
2. **La bascule est possible sur toute chronique**, dans les deux sens : entrée « Atelier » du menu, bouton « Interface complète ». Seule la clé `interface` est écrite ; `meta` et protocole restent identiques (test d'aller-retour dans `chronicle-interface.test.ts`).
3. **L'Atelier n'appelle que des briques partagées** : test `front/src/pages/userspace/atelier/atelier-guard.test.ts` (liste blanche des imports, aucune lecture de la préférence).

## L'étendre sans condition dans les briques

Quand l'Atelier a besoin d'une variante, la brique reçoit une **option générale nommée pour ce qu'elle fait**, jamais un « mode atelier ». Options ajoutées pour cet écran :

| Brique | Option | Défaut | Rôle |
|---|---|---|---|
| Moteur (`IGraphRenderOptions`), `GraphCore` | `hideCategoryLabels` | `false` | Ne dessine pas les noms des catégories (frises) ni les titres de groupe à l'écran ; les noms des observables des lignes normales restent ; l'export dessine tout. Option d'écran : jamais lue dans `meta` |
| Moteur, événement `plotClick` | second argument `PlotClickPointer` | absent pour les anciens écouteurs | Position du clic, pour ancrer un éditeur |
| `useRangeEditing` | `presenter` (option, ou `provide(RANGE_EDITING_PRESENTER, …)`) | dialogues existants | Présentation de l'éditeur, de l'ajustement et des confirmations ; `createsObservables` propose les catégories sans observable |
| `useChronicleStart` | `confirm` | dialogue existant | Présentation de la question « reculer le début ? » |
| `useProtocolEditing` | `updateCategory`, `graphPreferences` à la création | | Renommer, changer de groupe ; créer une ligne d'événements |
| `FullInterfaceButton` | `label`, `icon` | « Interface complète » | Même bascule, autre libellé (Tous les réglages, page Observation) |

Briques extraites pour être partagées : `use-graph-palette` (palettes et couleur d'un observable, depuis le tiroir de personnalisation), `use-range-time-fields` (champs de dates du dialogue et du panneau), `use-event-editing`, `usePlotEditingAvailability` (disponibilité de l'édition au clic et sa raison).

Pour ajouter un élément à l'Atelier : écrire ou réutiliser la brique dans `composables/`, `components/` ou `utils/`, la tester seule, puis l'appeler depuis l'écran. Si le test de garde de la règle 3 refuse un import, c'est que la logique est encore propre à une autre page : l'extraire d'abord.

Non fait : étirer une plage par son bord à la souris (lot A4).
