# Atelier : un écran simple sur les briques partagées

L'Atelier est **une interface**, pas un [type de chronique](types-de-chronique.md). Seul le type Parcours la propose aujourd'hui. Une chronique affichée dans l'Atelier garde les mêmes données, le même moteur de graphe, les mêmes statistiques et le même fichier `.jchronic`. Décisions : [plan des types de chronique](../plans/20261224-types-de-chronique.md) ; l'écran vient du [plan du 23 décembre 2026](../plans/20261223-atelier-parcours-Sylvain-Meylan.md), dont les règles de préférence sont remplacées.

## Ce que montre l'écran

Route `user_atelier`, page `front/src/pages/userspace/atelier/Index.vue`.

- **Création** : dans « Nouvelle chronique », avec le type Parcours, seul le nom est demandé ; la chronique s'ouvre dans l'Atelier.
- **Bandeau** : nom de la chronique, modifiable sur place (`useObservation().methods.updateObservation`), puce du type (`OpenChronicleChip`), « Interface complète ». Les statistiques sont dans le menu.
- **Barre** : celle [du graphe](ajuster-annoter-graphe.md#la-barre-du-graphe) (outils et historique), puis couleurs (dialogue des palettes), « Affichage » et exporter l'image (PNG du graphe, plage visible). « Affichage » réunit les annotations, la hauteur des bandeaux (petit 18 px, moyen 26 px, grand 40 px), les étiquettes (oui ou non ; les noms des événements restent), « Tous les réglages » (interface complète, page Graphe) et les relevés d'origine s'il y en a une copie.
- **Colonne des lignes** (260 px, à gauche) : un titre éditable par grande catégorie (groupe), une ligne par catégorie avec son nom éditable, une poignée pour la glisser et un menu court (monter, descendre, changer de grande catégorie, supprimer). Un nom neuf (ligne ou titre) est mis en saisie, texte sélectionné ; le focus sur un nom sélectionne tout, Entrée valide. Monter et descendre suivent les voisines réelles de la section (`categoryNeighborIndex`). Supprimer une ligne sans plage ne demande rien ; avec des plages, la confirmation les compte (« La ligne « Formation » et ses 3 plages seront supprimées. »). Le menu du titre d'un groupe propose aussi « Supprimer la grande catégorie » (les lignes restent, sans groupe) ; renommer un groupe vers le nom d'un autre demande la fusion. « + » sur le titre d'un groupe ajoute une ligne dans ce groupe ; « Ajouter une grande catégorie » crée un groupe et sa première ligne. Chaque ligne est posée à la hauteur de son bandeau d'après `PixiApp.getRowLayout()` et suit l'événement `layout`. La molette sur la colonne est transmise au graphe. Des pointillés repèrent les lignes sur le tracé, même vides. Les ajouts ne sont pas notifiés (ils se voient), les erreurs le sont.
- **Graphe** (`GraphCore`, sans la barre d'outils de la page Graphe), ancré en haut de sa zone : dans l'outil Ajuster (celui par défaut), un clic dans une ligne vide ouvre le panneau de plage en création, un clic sur une plage l'ouvre en modification. La molette resserre ou élargit la plage de temps autour du pointeur (les champs « Du / Au » suivent) ; « Tout afficher » s'active dès que la vue diffère de la vue d'origine et la rétablit. Un bord, une plage entière ou un événement se déplace en le faisant glisser. Le bandeau de l'outil Ajuster rappelle les gestes, au-dessus de la colonne et du graphe. Sans relevé Fin, le bandeau dit la date où le graphe s'arrête et propose « Prolonger jusqu'à aujourd'hui » (axe en dates).
- **Panneau de plage ancré** (`front/src/components/ranges/RangeEditPanel.vue`) : intitulé libre ; les suggestions sont les intitulés portés par une plage de la ligne, retrouvés sans tenir compte de la casse ; un intitulé d'une autre ligne est refusé sous le champ. Début, fin facultative : une année seule (`2008`) vaut le 01/01 pour un début et le 31/12 pour une fin, un mois (`03/2014`) son premier ou son dernier jour. Fin vide : texte fantôme « jusqu'au JJ/MM/AAAA » si une plage suit, sinon « en cours ». Couleur de l'intitulé (hors de l'ordre de tabulation), supprimer (Suppr hors d'un champ ; la confirmation nomme la plage). Rien n'est écrit avant l'accord : l'intitulé nouveau et sa couleur sont écrits juste avant les relevés. Un chevauchement montre une phrase par plage touchée (« CHU de Rennes commencera le 31/12/2013 (au lieu du 01/01/2013). »), titre « Chevauchement », bouton « Raccourcir » ou « Couper en deux ». Une date avant le début recule le début sans question. Entrée valide, Échap annule ; un geste ailleurs referme, sauf si un champ a été modifié ; un clic juste après un changement d'étape est ignoré.
- **Événements** : « Ajouter une ligne d'événements » crée une catégorie ponctuelle en trait vertical sur tout le graphe. La ligne paraît au pied de la colonne comme les autres : nom modifiable, « + » pour poser un événement, menu pour la supprimer. Un clic sur un trait ou son nom rouvre le petit panneau (intitulé, date, « Supprimer »).
- **Sans ligne sur le graphe** : les catégories sans bandeau (arrière-plan, masquées, normales sans observable) sont listées au pied de la colonne ; une catégorie continue y reçoit une plage par le même panneau quand l'édition est disponible.
- **Pied de la colonne** : à côté de la réglette de temps, dont la zone s'agrandit pour qu'il reste entier (`footer-height`) ; au-delà de 160 px, il défile.
- **État vide** : trois phrases, « Ajouter une grande catégorie » et « Partir de l'exemple » (copie de l'exemple Parcours, comme depuis l'accueil).

Un Parcours est toujours en dates et en saisie manuelle : les deux premiers cas qui suivent ne se présentent pas aujourd'hui, mais l'écran les traite, sans condition sur le type, pour le jour où un autre type proposerait l'Atelier. Au chronomètre, les champs et la réglette sont en durées ; enregistrée en direct, plages et événements s'écrivent après l'avertissement de l'outil Ajuster, jamais pendant l'enregistrement (règle de `usePlotEditingAvailability`, appliquée dans `useRangeEditing` et `useEventEditing`) : les entrées correspondantes sont alors masquées et une ligne « Un enregistrement est en cours : les relevés se saisissent dans la page Observation. » ouvre l'interface complète sur cette page ; en lecture seule, colonne et barre ne sont pas modifiables.

## Outils du graphe

Les outils Consulter, Ajuster et Annoter de la page Graphe valent aussi dans l'Atelier, avec la même barre, le même historique et les mêmes règles : [ajuster et annoter](ajuster-annoter-graphe.md). Un Parcours est un type « libre » : Ajuster est l'outil par défaut, sans avertissement ni relevés d'origine, et un toucher sur une plage ouvre le panneau de plage ou d'événement de l'Atelier, comme avant.

## Type, interface et navigation

Le **type** de la chronique ([types de chronique](types-de-chronique.md)) dit quelles **interfaces** elle propose : `atelier` et `full` pour un Parcours, `full` seule pour les autres. `observation.meta.interface` retient l'interface choisie ; sans effet si le type ne la propose pas. Elle choisit l'écran et le menu, rien d'autre.

1. **Seul core lit et écrit ces clés.** Le front interroge `resolveChronicleInterface`, `chronicleOffersInterface` et `chronicleInterfaceMetaPatch` ; les pages de chaque interface sont dans `CHRONICLE_INTERFACE_ROUTES` (`front/src/composables/use-chronicle-interface/routes.ts`). L'interface n'est lue que par la navigation. Test : `front/src/chronicle-types/chronicle-type-guard.test.ts`.
2. **La bascule est réversible et ne change pas le type** : entrée « Atelier » en tête du menu d'un Parcours en interface complète, bouton « Interface complète » dans l'Atelier. Seule la clé `interface` est écrite (avec le type, pour un Parcours des versions 3.1.12 et 3.1.13 qui ne le déclare pas encore). Si l'enregistrement échoue, l'état local est rétabli et une notification le dit.
3. **Arriver sur une page vaut choix de l'interface** (`use-chronicle-navigation`), entre celles que le type propose : le bouton Précédent ou une adresse tapée gardent menu et page en accord. Une page d'une interface que le type ne propose pas (l'Atelier pour une observation) renvoie à la page habituelle, sans rien écrire ; de même si la chronique est ouverte ou convertie depuis cette page. Depuis « Mes chroniques », une chronique dont l'interface est l'Atelier s'y ouvre (`openPreferredScreen`).
4. **L'Atelier n'appelle que des briques partagées** et ne mentionne ni type ni interface : tests `front/src/pages/userspace/atelier/atelier-guard.test.ts` (liste blanche des imports) et `chronicle-type-guard.test.ts`.

Ouvrir l'Atelier à un autre type : ajouter `'atelier'` à ses `interfaces` dans `CHRONICLE_TYPES`. Menu, bascule et redirections suivent.

## L'étendre sans condition dans les briques

Quand l'Atelier a besoin d'une variante, la brique reçoit une **option générale nommée pour ce qu'elle fait**, jamais un « mode atelier ». Options ajoutées pour cet écran :

| Brique | Option | Défaut | Rôle |
|---|---|---|---|
| Moteur (`PixiApp`), `GraphCore` | `setWheelZoomsTimeRange` / `wheel-zooms-time` | faux (zoom caméra) | La molette émet `wheelTimeRange` : plage de temps resserrée autour du pointeur, appliquée par `setTimeRange` |
| Moteur, `GraphCore`, `TimeRangeSlider` | événement `viewMoved`, `fitView()`, prop `viewChanged`, événement `show-all` | | « Tout afficher » actif quand la vue a bougé à la main et la recadre (vaut aussi pour la page Graphe) |
| Moteur, `GraphCore` | `setVerticalAlign('top')` / `align-top` | centré | Graphe moins haut que sa zone ancré en haut |
| Moteur, `GraphCore` | `setVerticalLineLabelsAlways` / `event-labels-always` | faux | Noms des traits verticaux gardés sans étiquettes de frise |
| Moteur | `hitTestEventAt` | | Événement sous un point : trait vertical ou son nom (utilisé par `adjust-tap`) |
| `useProtocolEditing` | `notifySuccess` | vrai | Notifications de succès des ajouts (les erreurs restent) ; `removeCategory`, `ungroupCategories` partagés |
| `useEventEditing` | `notifySuccess`, `confirmStartMove` | vrai, question | Mêmes rôles ; `updateEvent`, `deleteEvent`, `eventsOf`, `discreteLines` |
| `useRangeEditPanel`, `RangeEditingPresenter` | `confirmStartMove` | `confirm` | Réponse à « reculer le début ? » sans demander |
| `RemoveCategoryModal` | `title`, `message`, `warning`, `okLabel`, `cancelLabel` | libellés de la page Protocole | Dire « ligne » et le nombre de plages |
| `FullInterfaceButton` | `no-tooltip` | info-bulle | Sans info-bulle |
| `useChronicleNavigation` | `openPreferredScreen` | | Ouvre l'Atelier après le choix, dans une liste, d'une chronique dont c'est l'interface |
| Moteur (`IGraphRenderOptions`), `GraphCore` | `hideCategoryLabels` | `false` | Ne dessine pas les noms des catégories (frises) ni les titres de groupe à l'écran ; les noms des observables des lignes normales restent ; l'export dessine tout. Option d'écran : jamais lue dans `meta` |
| `useRangeEditing` | `presenter` (option, ou `provide(RANGE_EDITING_PRESENTER, …)`) | dialogues existants | Présentation de l'éditeur, de l'ajustement et des confirmations ; `createsObservables` propose les catégories sans observable |
| `useChronicleStart` | `confirm` | dialogue existant | Présentation de la question « reculer le début ? » |
| `useProtocolEditing` | `updateCategory`, `graphPreferences` à la création | | Renommer, changer de groupe ; créer une ligne d'événements |
| `FullInterfaceButton` | `label`, `icon` | « Interface complète » | Même bascule, autre libellé (Tous les réglages, page Observation) |

Briques extraites pour être partagées : `use-graph-palette` (palettes et couleur d'un observable, depuis le tiroir de personnalisation), `use-observable-color` (couleur d'un seul observable, sans le graphe), `use-range-time-fields` (champs de dates du dialogue et du panneau, saisies abrégées), `use-event-editing`, `use-plot-editing-availability` (disponibilité de l'écriture des plages et des événements, et sa raison), `range-adjustment-text` (phrases d'un ajustement).

Changements visibles hors de l'Atelier, voulus : « Tout afficher » de la page Graphe s'active aussi après un zoom à la molette et recadre la vue ; les champs « Du / Au » acceptent les chiffres seuls (`01012010`) ; la confirmation de suppression d'une plage (vue Plages comprise) nomme la plage ; le bandeau « Pas de relevé Fin » dit la date et propose « Prolonger jusqu'à aujourd'hui » ; « Atelier » est en tête du menu d'un Parcours en interface complète ; une page de l'interface complète ouverte par Précédent sur un Parcours enregistre l'interface complète.

Pour ajouter un élément à l'Atelier : écrire ou réutiliser la brique dans `composables/`, `components/` ou `utils/`, la tester seule, puis l'appeler depuis l'écran. Si le test de garde de la règle 3 refuse un import, c'est que la logique est encore propre à une autre page : l'extraire d'abord.
