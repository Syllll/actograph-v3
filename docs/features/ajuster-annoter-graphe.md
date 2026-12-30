# Ajuster les relevés et annoter sur le graphe

Référence pour développer sur les trois outils du graphe, les mêmes sur la page Graphe et dans l'Atelier. Décisions et contexte : [plan du 24 décembre 2026](../plans/20261224-ajuster-annoter-graphe.md).

## Les trois outils

| Outil | Ce qu'il fait |
|---|---|
| **Consulter** | Le graphe habituel : survol, déplacement, zoom. |
| **Ajuster** | Déplace un changement d'état, un segment ou un événement ponctuel, change l'observable d'un segment, en ajoute ou en supprime. Chaque geste écrit dans les relevés : graphe, statistiques et exports suivent. |
| **Annoter** | Pose des bulles avec flèche et des zones. |

L'outil courant est un état partagé par chronique ouverte (`use-graph-tools.ts`), remis à sa valeur par défaut à chaque changement de chronique : Consulter pour un type « gardé », Ajuster pour un type « libre ».

La politique vient du registre des types (`graphEditing` dans `packages/core/src/chronicle-types/registry.ts`, lue par `resolveGraphEditingPolicy`), jamais d'un test sur l'identifiant du type :

| `graphEditing` | Types | Avertissement et copie d'origine | Toucher un segment | Outil par défaut |
|---|---|---|---|---|
| `guarded` | En direct, Chronomètre, Vidéo | oui | menu | Consulter |
| `free` | Saisie manuelle, Parcours | non | éditeur de l'écran | Ajuster |

Blocages (`usePlotEditingAvailability`) : `none` (pas de chronique, ou pas de relevé de début), `locked` (lecture seule ou opération en cours), `recording` (session d'enregistrement ouverte : le minuteur écrit dans les mêmes relevés), `consent` (type gardé, avertissement pas encore accepté), `null`. Annoter n'est bloqué que par `locked`.

**Avertissement.** Choisir Ajuster sur un type gardé sans acceptation ouvre un dialogue : ajuster, ajuster une copie de la chronique, ou ne rien changer. L'acceptation est écrite dans `meta.readingsAdjustment`. Créer la copie et l'ouvrir sont deux étapes : si l'ouverture échoue, le message le dit et un nouvel essai ouvre la copie déjà faite.

## Gestes et constantes

Les constantes sont dans `packages/graph/src/interaction/constants.ts`.

| Constante | Valeur | Rôle |
|---|---|---|
| `GRAB_HOLD_MS` | 1000 | Appui maintenu au doigt et au stylet |
| `GRAB_HOLD_TOLERANCE_PX` | 12 | Tremblement toléré pendant l'appui |
| `GRAB_MOUSE_THRESHOLD_PX` | 4 | Seuil de glisser à la souris (pas d'attente) |
| `GRAB_RADIUS_TOUCH_PX` / `GRAB_RADIUS_MOUSE_PX` | 22 / 4,5 | Demi-largeur réservée à une cible |
| `GRAB_STILL_TOUCH_PX` / `GRAB_STILL_MOUSE_PX` | 4 / 1 | Retour au point de prise : rien n'est écrit |
| `GRAB_DIRECTION_PX` | 8 | Un segment pris part à l'horizontale ou à la verticale |
| `GRAB_SEGMENT_MIN_TOUCH_PX` / `GRAB_SEGMENT_MIN_MOUSE_PX` | 20 / 8 | Largeur libre pour saisir le corps d'un segment |
| `DENSE_ZOOM_FACTOR` | 4 | « Agrandir ici » |
| `ANNOTATION_HIT_RADIUS_*` | 10 / 22 | Portée dans l'outil Annoter (souris / doigt) |
| `TOOLTIP_HIT_RADIUS_*` | 8 / 14 | Portée d'une pastille d'infobulle hors d'Annoter |

**Prendre la main** (Ajuster et Annoter). Au doigt, l'appui maintenu remplit un anneau qui dépasse du doigt ; plein, il passe au vert, l'appareil vibre s'il le permet, la cible suit le doigt. Bouger avant la fin : le graphe se déplace, rien n'est modifié. Deux doigts : toujours zoom ou déplacement, et un second doigt pendant un glisser l'annule. À la souris, le survol montre la cible, et appuyer puis glisser la déplace. Lâcher vaut une action. Échap, ou revenir au départ, n'écrit rien. Un toucher court n'écrit jamais dans les relevés.

### La barre du graphe

La même sur la page Graphe (`GraphToolbar.vue`) et dans l'Atelier (`AtelierDisplayBar.vue`), sur une seule rangée, dans cet ordre :

1. **Ce que je fais** (`GraphToolsBar.vue`) : Consulter, Ajuster, Annoter, puis annuler, rétablir et la liste des actions (`HistoryMenu.vue`).
2. **Ce que je vois** : zoom (page Graphe) ou couleurs (Atelier), puis « Affichage » (`GraphDisplayMenu.vue`), sur une colonne : annotations, réglages propres à l'écran (sur la page Graphe, l'essentiel puis « Réglages fins », replié ; dans l'Atelier, hauteur, étiquettes et « Tous les réglages »), relevés d'origine s'il y en a une copie.
3. **Ce que je sors** : exporter.

Ce qui ne sert qu'à un outil va dans le bandeau de l'outil, ce qui change l'aspect du graphe sans toucher aux relevés va dans « Affichage ». La barre ne passe jamais à la ligne : `useBarDensity` mesure sa largeur (pas celle de la fenêtre, que le menu et le panneau de droite réduisent aussi) et rend `large` (icônes et libellés), `medium` (outils sans icône) ou `small` (icônes seules ; le zoom, ou les couleurs de l'Atelier, passent dans « Affichage »).

### Règles d'Ajuster

**Cibles** : une poignée par changement d'état et par fin explicite, un cercle par événement ponctuel. Un segment est le corps d'un état entre deux changements. Début, Fin et pauses ne sont pas des cibles. Les catégories en arrière-plan n'ont pas de cibles ; en traits verticaux, les poignées seulement.

**Zones jamais superposées.** À chaque dessin et à chaque zoom, deux cibles dont les zones se toucheraient sont désactivées toutes les deux (grises). Un toucher propose « Agrandir ici » et un bandeau donne le nombre de points désactivés (`disabledCount` d'`adjustDensity`). La molette et le pincement ne changent pas.

| Geste | Résultat | Relevés écrits |
|---|---|---|
| Glisser une poignée | Le changement se déplace, borné par ses voisins | 1 modifié |
| Glisser un segment à l'horizontale | Déplacé en entier ; un seul bout s'il n'y en a qu'un de déplaçable | 2 (ou 1) modifiés |
| Glisser un segment à la verticale (traits) | Il change d'observable | 1 modifié, état répété fondu dans son voisin |
| Glisser un événement ponctuel | Il se déplace | 1 modifié |
| Toucher un segment ou sa poignée, type gardé | Menu : Remplacer par, À partir de cet instant passer à (absent sur une poignée), Supprimer cet état, Dates exactes | selon le choix |
| Toucher un segment, type libre | L'éditeur de l'écran | selon la saisie |
| Toucher une ligne ou un bandeau vide | Gardé : menu « Ajouter ici ». Libre : éditeur en création | 1 créé |
| Toucher un événement ponctuel, ou son trait vertical | Gardé : menu Supprimer, Date exacte. Libre : panneau d'événement | selon le choix |
| Toucher un point désactivé (gris) | Menu « Agrandir ici », pour tous les types | aucun |

**Bornes d'un déplacement** : strictement entre le relevé précédent et le suivant de la même catégorie (1 ms au moins), dans la séance, jamais dans une pause. **Accrochage** : midi du jour civil si la chronique affiche des dates seules et que le relevé est lui-même daté au jour (un relevé pris à une heure réelle garde une heure), sinon le plus grand pas rond inférieur à la durée d'un pixel, avec un aimant à 6 px sur les relevés des autres catégories. En dates seules, un segment change de jours civils (`civilDays` de `move-segment`) : chaque bout garde son heure, même si l'heure légale change entre les deux positions. Règles pures : `snapAdjustTime` et `planAdjust` (`@actograph/core`).

**Menu d'un toucher** (`AdjustSegmentMenu.vue`) : près du point touché, en bas d'écran sous 600 px. Il n'écrit rien, il rend un choix. Il ne propose que les observables pour lesquels `planAdjust` accepte l'action ; sans aucun choix possible (hors séance, pendant une pause), la raison est affichée à la place. Il reste inerte 350 ms après l'ouverture : un double toucher ne choisit rien. Fermer sans choisir ne change rien. « Dates exactes » ouvre l'éditeur de l'écran. L'instant proposé suit l'accrochage du glisser.

**« Agrandir ici »** divise la période visible par `DENSE_ZOOM_FACTOR` autour du point, par le même chemin que la réglette de temps (les champs « Du / Au » suivent), et remet la loupe à zéro. Deux points au même instant exact peuvent rester trop proches quel que soit l'agrandissement : le menu propose alors aussi leurs dates exactes.

**Bandeau de l'outil** (`GraphToolStrip.vue`), sur toute la largeur de l'écran, entre la barre et le graphe ; absent avec Consulter. Avec Ajuster : les gestes en une phrase (le détail selon la politique, menu ou éditeur, est dans l'infobulle), « N points trop rapprochés : agrandissez. » s'il y en a, et le menu « Relevés d'origine » (superposer au graphe, voir, rétablir). Avec Annoter : le choix Bulle ou Zone, la forme et la couleur de la prochaine annotation, le geste correspondant et la liste des annotations. Les gestes sont dits pour le pointeur du dernier appui (`use-pointer-kind`) ; avant tout appui, le doigt sur un appareil mobile, la souris ailleurs. Sous 600 px (`NARROW_WINDOW_PX`), une seule ligne : le nombre de points trop rapprochés, sinon les gestes en bref.

**Refus.** Un geste refusé n'écrit rien : l'aperçu est effacé et un message court en donne la raison (`graphTools.refused.*`, une par motif de `planAdjust`).

Après chaque action, un message dit pendant six secondes ce qui a été écrit, avec « Annuler ». Il prend la place des conseils dans le bandeau de l'outil, pour ne couvrir ni la barre du graphe ni la réglette de temps ; sans ce bandeau à l'écran (éditeurs hors du graphe), c'est une notification (`use-adjust-feedback.ts`). Une heure ou une durée s'y dit « de 04:28 à 05:10 », une date « du 24/12/2026 au 25/12/2026 » : `use-adjust-summary-text` choisit la variante `-date` du texte. Une annotation posée exactement sur le changement ou l'événement déplacé le suit dans la même action ; une annotation d'un segment qui change d'observable change de ligne.

## Annoter

- Deux sortes : **note** (bulle reliée à un point par une flèche) et **zone** (intervalle teinté avec un libellé). Texte brut, 500 caractères (`ANNOTATION_TEXT_MAX_LENGTH`), 500 annotations par chronique (`ANNOTATIONS_MAX_ITEMS`).
- Note en **bulle** (par défaut) ou, avec la case « Réduire à une pastille », en **infobulle** (`display: 'hover'`) : une pastille, le texte au survol ou au toucher, dans les trois outils. L'interface et l'export Excel disent « Pastille ». À l'export et sur mobile, elle est dessinée comme une bulle.
- Sous-outil « Bulle » : toucher un point vide pose la note. « Zone » : prendre la main puis glisser (largeur minimale `ZONE_MIN_WIDTH_PX`, 6 px). L'éditeur (`AnnotationEditor.vue`) s'ouvre près du point, en bas d'écran en fenêtre étroite. Le bouton principal est « Valider ». Toute autre fermeture (Échap, clic à côté, Ctrl+Entrée) valide aussi, pour ne jamais perdre un texte. Si l'enregistrement échoue, l'éditeur se rouvre avec le texte saisi.
- **Sans texte, pas d'annotation** : une création fermée vide n'est pas écrite ; vider le texte d'une annotation existante la supprime (annulable).
- On déplace la bulle (décalage), la pointe (nouvel ancrage), les bords et les coins d'une zone avec la même prise en main que dans Ajuster.
- Une note neuve est décalée de 56 px au-dessus de sa pointe.
- Dans Consulter et Ajuster, les annotations sont affichées et ne se modifient pas. L'interrupteur du menu « Affichage » les affiche ou les masque ; choisir Annoter les affiche. Sur une chronique en lecture seule, ce choix reste local à la session.

### Formes et couleurs

Une annotation a une forme et une couleur, choisies avant de la poser (menu du bandeau) ou à tout moment (éditeur, liste). **ActoGraph ne leur donne aucun sens** : il propose « Bulle de parole » et « Violet », jamais « Verbatim » ou « Interruption ». C'est l'utilisateur qui nomme une forme ou une couleur, s'il le veut, dans la liste. La prochaine annotation de la même sorte reprend le dernier choix, le temps que la chronique est ouverte.

| Sorte | Formes (la première est celle par défaut) |
|---|---|
| Note | `frame` cadre et flèche, `speech` bulle de parole, `cloud` nuage, `burst` éclat, `text` texte sans cadre |
| Zone | `band` zone colorée, `arrow` flèche, `span` double flèche |

Huit couleurs (`ANNOTATION_COLORS`), `yellow` par défaut : une chronique d'avant garde le même aspect.

- Le titre d'une bande garde les retours à la ligne saisis. Il revient aussi à la ligne par mots selon la largeur visible. Aucun mot n'est réparti sur deux lignes : si un mot est plus large que la bande, le titre déborde à droite jusqu'à la zone suivante, et s'il n'y a pas la place, il monte le long de la bande (`bandTextRooms`). Si la hauteur manque, des points de suspension terminent la dernière ligne disponible. Le texte enregistré reste entier.
- Le texte d'une flèche est dedans s'il y tient, à côté sinon. Si la flèche couvre des lignes, son corps prend toute leur hauteur. Seule la pointe dépasse légèrement en haut et en bas.
- Dans le graphe d'un projet, une chronique réserve la place des bulles et des flèches posées sous son tracé (`annotation-extent.ts`) : elles ne couvrent pas la chronique suivante.
- Une note au texte long s'élargit (340 px, 14 lignes) pour rester lisible en entier. C'est le seul changement d'aspect d'une chronique d'avant : une note qui se terminait par « … » montre désormais la suite.
- Pendant la saisie, le graphe montre l'annotation telle qu'elle sera.
- Ajouter une forme : `ANNOTATION_SHAPES` (core), son tracé dans `annotation-shapes.ts` (moteur), son icône dans `use-annotation-names.ts` et ses noms dans les deux langues.

### Hauteur d'une zone

Une zone, quelle que soit sa forme, **couvre des lignes** : une catégorie, plusieurs, ou une partie de leurs observables. Elle va de la plus haute à la plus basse et suit le graphe quand l'ordre, la hauteur ou le mode des catégories change.

| Geste | Résultat |
|---|---|
| Tracer sur une ou plusieurs catégories | La zone couvre ces catégories en entier |
| Glisser le bord haut ou bas, ou un coin | Il s'arrête aux limites des observables ; une catégorie en frise compte en entier |
| Glisser la zone par son texte | Elle change de lignes : par catégories si elle en couvre d'entières, par observables sinon |
| Emmener une flèche hors du tracé | Elle quitte ses lignes et prend une hauteur libre |

- **Hauteur libre** : flèche commencée au-dessus ou au-dessous du tracé, double flèche tracée sur une seule catégorie (un simple trait) et flèche tracée avant la 3.8.0. Une bande de la 3.7 changée ensuite en flèche prend, elle, la hauteur de sa catégorie. Tirer son bord haut ou bas lui fait couvrir des lignes.
- Une bande tracée hors des lignes prend tout le tracé.
- Une ligne masquée ou supprimée est ignorée et gardée, même si la zone change ensuite de hauteur : la zone la retrouve si elle revient. Si plus aucune n'est affichée, la zone ne l'est pas non plus.
- Avec le sous-outil « Bulle », toucher le bord haut ou bas d'une zone y pose une bulle : ce bord suit une ligne du graphe.
- Règles pures : `zone-rows.ts` ; lignes à l'écran : `plot-rows.ts` (`getPlotRows`).

### Masquer et liste des annotations

**Masquer** retire une annotation du graphe et des images exportées sans la supprimer : la même chronique sert au travail, où l'on garde tout, et à la publication, où l'on n'en montre que quelques-unes. L'interrupteur « Affichage » montre ou cache l'ensemble, il ne change pas ce choix.

La **liste** (`AnnotationsPanel.vue`), ouverte depuis le bandeau d'Annoter ou le menu « Affichage », se place à droite du graphe, qui reste utilisable ; elle prend tout l'écran sous 600 px. Elle range les annotations par heure, forme ou couleur, permet de nommer chaque forme et couleur, de corriger un texte, de changer l'aspect, de masquer ou montrer une annotation (menu à trois points de la ligne, avec la suppression) ou tout un groupe. Survoler une ligne met l'annotation en évidence sur le graphe.

En haut, **« Votre synthèse »** est un texte libre de 5 000 caractères, écrit par l'utilisateur : ActoGraph n'en rédige aucune partie. « Copier » met la synthèse et la liste, dans le rangement affiché, dans le presse-papiers (texte simple et mise en forme pour un traitement de texte). Les annotations masquées sont copiées aussi, avec la mention.

Un champ de la liste est enregistré quand on le quitte. Si l'enregistrement échoue, le champ garde ce qui a été saisi, même si la liste est fermée puis rouverte (`use-saved-draft.ts`) ; le nouvel essai a lieu en le quittant à nouveau.

En lecture seule, la liste se range et se copie, rien ne s'y modifie.

**Ancrage.** Un instant, plus une ligne (catégorie et, si possible, observable) ou, à défaut, une hauteur relative. La position verticale suit le mode d'affichage du moment : ligne de l'observable, bandeau, haut de la zone, haut du trait. Catégorie masquée ou supprimée : l'annotation n'est pas affichée et reste dans le fichier. La ligne est désignée par identifiant **et** par nom : `.jchronic` retire les identifiants, `reconcileAnnotationRows` les retrouve par le nom et met à jour les noms après un renommage, pour la ligne d'ancrage comme pour les lignes couvertes par une zone.

## Format de `meta`

L'API fusionne `meta` au premier niveau : chaque clé est toujours réécrite en entier, par la file `observationGraphMetaPersistQueue` (`applyObservationMetaPatch`).

```jsonc
"annotations": {
  "v": 1,
  "visible": true,
  "items": [
    { "id": "a_k3f9x2", "kind": "note", "at": 1798120000000,
      "row": { "categoryId": "12", "category": "Lieu", "observableId": "31", "observable": "Salon" },
      "text": "Pause au salon", "show": "always", "offset": { "dx": 0, "dy": -56 } },
    { "id": "a_p0q1r7", "kind": "zone", "at": 1798120000000, "to": 1798120600000,
      "row": { "categoryId": "12", "category": "Lieu" }, "text": "Préparation",
      "shape": "arrow", "color": "green", "hidden": true, "offset": { "dx": 0, "dy": 40 } },
    { "id": "a_r4", "kind": "zone", "at": 1798120000000, "to": 1798120600000,
      "row": { "categoryId": "12", "category": "Lieu" },
      "rows": [{ "categoryId": "12", "category": "Lieu" }, { "categoryId": "14", "category": "Posture" }],
      "text": "Deux catégories" },
    { "id": "a_z8", "kind": "note", "at": 1798120000000, "y": 0.4, "text": "Sans ligne" }
  ],
  "summary": "Texte écrit par l'utilisateur",
  "legend": { "shapes": { "arrow": "Épisodes" }, "colors": { "green": "Fournisseurs" } }
},
"readingsAdjustment": { "v": 1, "acceptedAt": "2026-12-24T14:42:00.000Z" },
"originalReadings": {
  "v": 1, "frozenAt": "2026-12-24T14:42:10.000Z", "count": 214,
  "readings": "{\"names\":[...],\"rows\":[[type, index du nom, ms, description, ordre], ...]}"
}
```

- `at`, `to` : millisecondes dans le repère des relevés. `offset` : décalage du centre de la bulle par rapport à la pointe, en pixels écran ; pour une flèche ou une double flèche, seul `dy` compte : il donne sa hauteur libre, une flèche sans `offset` prend la hauteur de ses lignes.
- `rows` : lignes couvertes par une zone, chacune une catégorie entière ou un observable (`coveredRows`). Absent : toute la catégorie de `row`. `row` est toujours la première de la liste, la seule que lit une version antérieure à la 3.8.0.
- `shape`, `color`, `hidden`, `summary` et `legend` sont facultatifs et n'ont pas changé `v` : une version antérieure les ignore, les garde à l'écriture, et montre toutes les annotations avec l'aspect d'origine, masquées comprises.
- Lecture tolérante : champs, sortes et valeurs facultatives non compris sont conservés à l'écriture, un identifiant en double en reçoit un autre ; `v` supérieur à 1 met les annotations en lecture seule. Les valeurs par défaut (`show`, `offset`) ne sont pas écrites à la lecture ; `resolveAnnotationsForGraph` les applique.
- Les listes de chroniques de l'API retirent `meta.originalReadings` ; l'ouverture d'une chronique la renvoie. L'API refuse de remplacer une copie déjà enregistrée.
- La fusion de chroniques reprend toutes les annotations des sources, chacune sur sa ligne du protocole fusionné (`mergeAnnotations`), avec les synthèses à la suite et les noms donnés aux formes et couleurs (le premier l'emporte), pas l'accord ni les relevés d'origine.

## Architecture

Les règles sont dans `@actograph/core` (pures, Jest), la géométrie et les gestes dans `@actograph/graph`, l'orchestration dans le front. Le moteur ne connaît ni les types de chronique ni les règles d'édition : il reçoit des cibles avec leurs bornes et rend des intentions.

| Couche | Fichiers |
|---|---|
| Core | `annotations/`, `graph-adjust/` (modèle, plan, accrochage, historique), `original-readings/` |
| Moteur | `interaction/` (contrôleur, prise en main, zones de saisie, constantes), `adjust/`, `annotations/`, `ghost/` ; voir [moteur de graphe](../graph-engine-v2.md#outils-du-graphe) |
| Front | `composables/graph-tools/` (`use-graph-tools`, `use-graph-history`, `use-history-shortcuts`, `use-readings-batch`, `use-graph-adjusting`, `adjust-engine-binding`, `adjust-tap`, `use-adjust-consent`, `use-original-readings`, `use-graph-annotations`, `use-annotations-panel`, `use-annotation-names`, `use-saved-draft`, `meta-patch`), `components/graph-tools/` |

`use-graph-tools-attachment` branche chaque partie sur le moteur prêt de `GraphCore`, donc de la même façon sur la page Graphe et dans l'Atelier. `use-graph-adjusting` réunit trois parties : `adjust-engine-binding` (cibles et accrochage donnés au moteur, événements `adjustDrop`, `adjustTap` et `adjustDensity` reçus), `adjust-tap` (menu ou éditeur) et l'écriture par `commit`. Les cibles ne sont redonnées que si elles ont changé, juste avant un redessin complet (`onBeforeRedraw` de `use-graph`) : les redonner annule un geste en cours. L'aperçu d'un glisser reste jusqu'au redessin ; si rien n'est écrit, `clearAdjustPreview()` l'efface. Les événements s'éditent dans `EventEditPanel`, piloté par `use-event-panel` et affiché par `EventPanelHost` (un seul panneau ouvert à la fois). Menu, panneaux et éditeur d'annotation se placent par `utils/anchored-position.ts`.

**Une seule file d'écriture** (`runGraphWrite`). `commit(planifier)` reçoit une fonction, appelée à son tour dans la file : les saisies en attente sont d'abord enregistrées, puis le lot est calculé sur les relevés du moment. Un geste fait pendant une écriture lente part donc de son résultat, et les éditeurs de plage et d'événement refont leur plan à ce moment. `commit` rend l'identifiant de l'action inscrite : un recul du Début s'y rattache si elle est encore la dernière, sinon il devient une action à part (`start-move`). Chaque attente (question, copie, écriture) vérifie ensuite que la même chronique est ouverte.

`use-graph-annotations` ne copie pas l'état : il le lit dans `observation.meta.annotations`, pousse `resolveAnnotationsForGraph` vers le moteur à chaque changement et traite `annotationCreate`, `annotationTap` et `annotationChange` (ignorés hors de l'outil Annoter). Annuler réécrit `meta.annotations`, et le graphe suit.

## Relevés d'origine

Pour un type gardé, juste avant le premier ajustement écrit, tous les relevés sont copiés dans `meta.originalReadings`. Si cette écriture échoue, l'ajustement n'est pas écrit ; l'essai suivant relit d'abord la chronique sur le serveur, qui a pu recevoir la copie sans que sa réponse arrive. La copie n'est jamais mise à jour ensuite, et elle ne sert qu'à « Voir » (interrupteur « Avant ajustement » en pointillé, dialogue en lecture seule avec les différences) et à « Rétablir ». Rétablir est un lot transactionnel : les relevés absents de la copie sont supprimés (ceux saisis dans le tableau depuis aussi, la confirmation les compte), les absents sont recréés, les autres ne bougent pas, sauf leur rang au même instant quand l'ordre d'origine le demande. La comparaison porte sur le contenu (type, nom, instant, description), les identifiants changeant au passage par un fichier ; l'ordre au même instant ne compte que s'il change les plages (`reordered`). Dans la barre, la place des deux commandes est réservée avant la première copie : sa hauteur ne change pas pendant un geste.

## Historique

Une pile d'actions par chronique ouverte, en mémoire et propre à la fenêtre, 100 au plus (`HISTORY_LIMIT`). Une action : un geste d'ajustement, une création, modification, suppression ou un masquage d'annotation, une synthèse ou un nom de forme ou de couleur enregistré, un « Rétablir les relevés d'origine ». Annuler et rétablir (Ctrl+Z, Ctrl+Maj+Z ou Ctrl+Y, hors champ de saisie et sans éditeur, dialogue ni menu ouvert : `utils/open-editors.ts`), revenir à une action, « Tout annuler ». Avant chaque pas, l'état attendu est comparé à l'état courant ; s'il a changé ailleurs, l'action est refusée et la pile vidée. Un relevé recréé reprend sa place parmi ceux du même instant. L'interrupteur « Affichage » n'est pas une action.

Un pas écrit les relevés, puis les annotations. Si la seconde écriture échoue, le message le dit et elle est gardée : rejouée toutes les cinq secondes, au retour du réseau et avant toute autre écriture du graphe, qui ne part pas tant qu'elle n'a pas réussi.

## Exports et conversion

- **PNG, JPEG, SVG** : case « Avec les annotations », cochée si elles sont affichées, absente s'il n'y en a pas. Cochée alors qu'elles sont masquées, elles sont affichées le temps de la capture. Une annotation masquée une par une n'est jamais dans l'image. Les calques d'outil (poignées, aperçu, tracé d'origine) ne sont jamais exportés.
- **Excel** (export des relevés) : feuille « Annotations » (Instant, Fin, Sorte, Catégorie, Observable, Texte, Affichage, Forme, Couleur, Sur le graphe), masquées comprises, avec les noms donnés aux formes et couleurs, titres dans la langue affichée, instants au format des relevés du fichier (millisecondes en durées, date ISO sinon). Le CSV ne change pas. À l'import, cette feuille (reconnue à son nom et à ses titres, en français ou en anglais) est ignorée sans question.
- **`.jchronic`**, sauvegarde automatique, cloud, duplication : `meta` passe tel quel.
- **Dates ↔ durées** (`useChronicleType().convertTo`) : les annotations sont décalées par `shiftAnnotations`, dans la même requête. Vers des durées, l'origine est le Début automatique retiré, à défaut la première annotation ; vers des dates, l'instant de la conversion, qui est aussi celui du Début posé ensuite. Une chronique qui a des relevés ne se convertit toujours pas.

## Mobile

Le mobile dessine avec le même `PixiApp` et appelle `setAnnotations(..., { interactive: false })` : annotations affichées si `visible`, infobulles en bulles, rien à modifier. `meta` est conservé à l'import, à l'enregistrement et à l'export. La copie « nouvelle séance » (sans relevés) ne reprend ni les annotations, ni l'accord d'ajustement, ni les relevés d'origine.

## Essais de bout en bout

`e2e/web/ajuster-annoter.spec.cjs` ajuste à la souris sur la page Graphe et dans l'Atelier, et au doigt sur 412 px (Chromium seulement : Playwright n'y simule un doigt que par le protocole du navigateur). Il annule, rétablit, revient aux relevés d'origine, annote, choisit une forme, masque et retrouve une annotation dans la liste, recharge, exporte et réimporte. Le canevas ne disant pas ce qu'il montre, deux crochets l'exposent, seulement si la page a posé `window.__ACTOGRAPH_E2E__ = true` avant le montage du graphe (`e2e-hooks.ts`). `window.__ACTOGRAPH_ANNOTATIONS__()` rend les textes des annotations montrées. `window.__ACTOGRAPH_ADJUST_TARGETS__()` rend les poignées et les centres des segments (`{ kind, id, categoryId, observableName, x, y, offered }`, en coordonnées de la fenêtre ; `offered` est faux pour un point désactivé). Lecture seule, retirés au débranchement.

## Limites connues

- Pas de dessin à main levée ; pas de déplacement de Début, Fin ou des pauses sur le graphe ; pas d'ajustement des catégories en arrière-plan.
- Pas de création d'annotations sur mobile, ni de liste.
- La légende des formes et couleurs n'est pas dessinée dans l'image exportée.
- Deux annotations proches peuvent se recouvrir : c'est l'utilisateur qui les écarte.
- L'historique ne survit pas à la fermeture de la chronique.
- La conversion dates ↔ durées d'une chronique avec relevés reste refusée.
