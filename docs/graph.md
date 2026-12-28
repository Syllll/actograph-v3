# Graphiques d'activité

Ce document décrit les graphiques d'activité et leur moteur PixiJS. Ce guide décrit le code de `main`. Ce qui n’est pas encore dans la version officielle est signalé dans la [page produit](product.md#ce-qui-est-disponible-ce-qui-est-en-test).

## Vue d'ensemble

Les **graphiques d'activité** visualisent les données d'observation sur un axe temporel. Ils affichent :
- Les **observables** du protocole sur l'axe vertical (Y)
- Le **temps** sur l'axe horizontal (X)
- Les **readings** comme des marqueurs ou des segments sur le graphique

## Mini-graphe dans Observation

Dans la barre de la page **Observation**, cliquer sur **Mini-graphe** pour faire
apparaître un aperçu de la chronique. La fenêtre flottante se déplace par son
en-tête et se redimensionne par son angle inférieur. **Ajuster le graphe**
recadre l'ensemble. **Ouvrir dans une fenêtre séparée** détache l'aperçu et
**Réintégrer dans l’observation** le remet dans la page.

L'aperçu se met à jour lors de la collecte et de l'édition. Un repère marque
l'instant du relevé sélectionné dans la table. Pendant une session en cours,
le mini-graphe peut prolonger l'aperçu jusqu'au temps courant au moyen d'un
STOP interne au rendu. Ce marqueur n'est jamais enregistré. La fenêtre
détachée se ferme en quittant Observation. L'ouverture d'une autre chronique
ou le rechargement de la chronique réinitialise également le mini-graphe.

## Architecture

### Technologies

- **PixiJS** : Bibliothèque de rendu graphique 2D WebGL
- **Vue.js 3** : Framework pour l'intégration dans l'interface
- **TypeScript** : Typage statique

### Structure du code

Le moteur vit dans le package `@actograph/graph`. L’UI analyse consomme ce package.

```
packages/graph/src/
├── pixi-app/
│   ├── index.ts                 # PixiApp (viewport zoom/pan, draw, render)
│   ├── axis/
│   │   ├── x-axis.ts            # Axe temporel (X)
│   │   └── y-axis.ts            # Axe des observables (Y)
│   └── data-area/
│       └── index.ts             # Données regroupées et zone interactive
├── engine/                      # Préparation du rendu et exports
├── layers/                      # Séries, fonds, pauses, libellés, survol
├── utils/                       # Viewport, crosshair, pauses, etc.
└── lib/                         # BaseGraphic, BaseGroup, defaults

front/src/pages/userspace/analyse/_components/graph/
├── Index.vue                    # Shell Vue (boutons zoom, export, format temps)
└── use-graph.ts                 # Cycle de vie, coalescing des redraws
```

## Export PNG, JPEG et SVG

Dans le menu **Exporter** du graphe d'analyse, le format SVG est disponible pour le graphe, la légende et leur combinaison. PNG et JPEG restent disponibles. Les catégories masquées et les éléments de survol ne sont pas exportés.

Le SVG contient des tracés, des textes éditables et des motifs vectoriels (hachures horizontales, verticales, diagonales, grille et points). Il ne contient pas de capture bitmap. Les polices restent des polices système : un autre ordinateur peut substituer une police absente.

PixiJS est fixé à **8.18.1** dans `front`, `mobile` et `packages/graph`. `graphicsContextToSvg()` convertit les objets `Graphics` ; `engine/svg-scene-exporter.ts` assemble les couches visibles avec leurs transformations et opacités, convertit les `Text` et remplace les textures répétées par des `<pattern>`. Les motifs sont décrits dans un registre à clés faibles, qui suit la durée de vie des sprites. Les identifiants des définitions sont préfixés pour éviter les collisions.

`PixiApp.exportAsSvg()` retourne `Promise<SvgDocument | null>`, avec `markup`, `width` et `height`. L'export partage la file d'attente et la transaction `ExportPipeline.capturePreparedScene()` des images : adaptation au graphe complet, suppression du survol, capture puis restauration du zoom et de la taille, même en cas d'erreur. Le cadrage utilise les limites locales de la scène, comme l'extraction PNG, pour conserver les libellés longs et les graduations tournées. Les tailles SVG sont exprimées en unités CSS, indépendamment du facteur HiDPI.

Les lignes de légende sont communes aux trois formats. `graph-legend-export.ts` produit la légende vectorielle, `combineSvgDocuments()` assemble graphe et légende. Electron enregistre le SVG en UTF-8 avec son dialogue existant ; le navigateur télécharge un `Blob` `image/svg+xml`. Le dialogue d'enregistrement utilise le contexte `graph`, qui retient le dernier dossier choisi sur cette machine pour tous les formats du graphe, séparément des exports de chronique.

L'exporteur signale les objets ou effets non pris en charge. La conversion couvre les primitives, les textes et les motifs du graphe. Les filtres GPU, sprites arbitraires et textures intégrées aux instructions `Graphics` sont hors du périmètre de l'export SVG.

Les tests couvrent l'assemblage, les caractères XML/Unicode, les motifs, les buffers masqués, les transformations, les textes et la restauration après erreur. Les vérifications visuelles ont été réalisées dans Chrome et avec un rendu Inkscape du SVG combiné, sur des séries continues/discrètes, frises, arrière-plans, pauses, catégories masquées et étirements des axes.

Le menu d'export propose **Fond transparent** pour le PNG seulement. Le choix, désactivé par défaut, est mémorisé localement et s'applique au graphe seul, à la légende seule ou à leur combinaison. Seul le fond général est retiré : fonds de catégories, motifs et pauses restent représentés. Le JPEG reste sur fond blanc et le SVG conserve son comportement actuel. L'extraction WebGL transparente remet les composantes RGB sous forme non prémultipliée avant l'encodage pour conserver les teintes semi-transparentes.

## Réglages des axes

Le menu **Affichage** conserve les commandes d'étirement et ajoute des tailles de texte indépendantes pour X et Y, de 10 à 24 px. L'orientation des libellés X peut être **Auto**, **0°**, **+45°** ou **-45°**. Auto choisit l'horizontale quand les libellés tiennent sans collision, sinon +45°. Le placement, l'espacement et les marges prennent en compte la taille et les deux sens d'inclinaison.

Ces réglages sont conservés dans les métadonnées de la chronique, partagés avec le mini-graphe et appliqués aux exports. Les chroniques sans ces valeurs gardent les réglages historiques, 12 px et +45°. La normalisation est commune au moteur et à l'interface ; les écritures des métadonnées restent fusionnées et ordonnées par chronique.

## Options générales du graphe

Chaque option ci-dessous est utilisable dans toute chronique, désactivée par défaut, et lue par un normaliseur de `packages/core` (`observation-graph-meta.ts`) qui renvoie la valeur historique quand la clé est absente ou invalide. Une chronique qui n'en active aucune garde le rendu de `main`, à l'exception de l'axe du temps, dont les graduations et les libellés suivent désormais la durée visible dans toute chronique (voir [Calcul des graduations adaptatives](#calcul-des-graduations-adaptatives)) ; le test `axes-default-render.test.ts` fixe les positions et longueurs des graduations des deux axes, avec et sans étirement. Le [type Parcours](features/parcours.md) se contente d'en écrire quelques-unes à la création.

### Plage de temps visible

`observation.meta.graphTimeRange` (`{ start, end }` en ISO 8601, absent ou `null` pour toute la chronique) restreint l'axe X à une partie de la chronique. Le moteur l'applique par `PixiApp.setTimeRange()` : l'axe X recalcule ses bornes, ses graduations et ses conversions sur la plage, et les couches ne construisent que la géométrie visible. Les graduations et leurs libellés s'adaptent à la durée de la plage, pendant le glissement comme au relâchement : des années sur toute une vie, des heures une fois zoomé sur une journée. Elles ne sont calculées qu'une fois par image dessinée, pas à chaque événement de la réglette. Une plage qui couvre toutes les données vaut l'absence de plage. Le zoom à la molette reste une loupe posée sur cette plage.

Le front affiche sous le graphe d'analyse la réglette `TimeRangeSlider.vue` : une piste à deux poignées, les champs « Du » et « Au », les boutons « Élargir la plage » et « Tout afficher ».

**La piste** (`TimeRangeTrack.vue`, logique pure dans `utils/time-range-track.ts`) est faite pour une main réelle, qui bouge une poignée à la fois, parfois d'un coup sec :

- ce qui est saisi est décidé à l'appui, là où se trouve le pointeur, et ne change plus pendant le geste : la poignée sous le pointeur (à 12 px près à la souris, 22 px au doigt), sinon la fenêtre entre les poignées, sinon la poignée la plus proche, qui vient sous le pointeur. Le pointeur est capturé jusqu'au relâchement, même hors de la piste ou de la fenêtre ;
- la poignée suit le pointeur sans attendre le graphe et garde l'écart de saisie : un appui sans déplacement ne change rien ;
- l'autre borne reste fixe ; les poignées ne se croisent pas, l'une bute contre l'autre ; deux poignées confondues se départagent au sens du premier déplacement ;
- Échap pendant le geste revient à la plage de départ ; un relâchement perdu (capture retirée, fenêtre qui perd le focus) termine le geste ;
- au clavier, chaque poignée et la fenêtre sont des curseurs nommés (`role="slider"`, date en clair) : flèches d'un demi pour cent de la piste, Page précédente et suivante dix fois plus, Début et Fin au bout de la course ;
- au doigt, la piste garde le défilement vertical de la page (`touch-action: pan-y`).

**Changement d'échelle de la piste.** La piste couvre d'abord toute la chronique. Au relâchement, si la plage en occupe moins d'un dixième, la piste se resserre autour d'elle (la plage en occupe alors un tiers) : quelques gestes suffisent pour passer de plusieurs siècles à une journée. Pousser une poignée contre un bord qui n'est pas celui de la chronique élargit la piste, et « Élargir la plage » revient d'un cran en triplant la plage autour de son centre (`widenVisibleRange`). Les poignées glissent vers leur nouvelle place en 200 ms, et un trait sous la piste situe la portion affichée dans toute la chronique (`nextTrackWindow` dans `graph-time-range.ts`). La piste ne change jamais d'échelle pendant un geste. Elle se resserre jusqu'à 20 ms de large (`MIN_TRACK_MS`), et l'écart minimal entre les poignées vaut une milliseconde de la chronique : le zoom descend de plusieurs siècles à la milliseconde, graduations comprises.

**Champs.** Ils suivent le format de la chronique (date et heure, dates seules ou durée en chronomètre) et acceptent une date abrégée : `1789` (l'année entière), `07/1789` (le mois), `14/7/1789`. Quand la plage affichée fait moins d'une minute, les champs passent à la milliseconde (`12/03/2024 14:07:24.600`, `needsMillisecondBoundaries`) : une plage de quelques millisecondes se lit et se saisit sans perte. Une saisie invalide affiche un message court au-dessus du champ, sans changer la hauteur du graphe : format attendu, date hors de la chronique, ou bornes inversées. Quand les poignées sont proches, leurs deux bulles fusionnent en une seule bulle « début – fin ».

**Largeur.** Quand la réglette fait moins de 1 100 px, la piste prend toute la largeur sur sa propre ligne et les champs passent dessous : elle reste précise sur un écran étroit, et rien ne déborde sur un téléphone.

La plage est enregistrée dans la `meta` de la chronique, après 500 ms sans nouveau réglage pour ne pas multiplier les requêtes. Elle ne change pas les données : les statistiques et la liste des relevés restent complètes. L'export propose « plage visible » (choisi par défaut quand une plage est active) ou « chronique entière ». Le mini-graphe ignore la plage, et tant qu'il est masqué il ne surveille pas la chronique : enregistrer la plage d'une chronique de 20 000 relevés ne fige plus l'écran.

### Graduations calendaires et origine d'axe

En mode calendrier, `graphAxisUnit` (`auto` par défaut, `year`, `month`, `isoWeek`, `day`) remplace l'échelle adaptative par les graduations d'une unité choisie, calculées dans le fuseau de la chronique par `utils/calendar-ticks.utils.ts` : 1er janvier, 1er du mois, lundi des semaines ISO 8601 ou minuit. Les libellés sont `2014`, `01/2014`, `S12 2014` ou `03/01/2014`. L'unité choisie est gardée tant que ses traits restent à 14 px au moins les uns des autres (et jusqu'à dix traits sur un axe très court) : « Jour » sur un mois trace un trait par jour, « Année » sur soixante ans un trait par an, et l'anti-collision n'écrit qu'un libellé sur deux ou trois. Au-delà, l'axe monte à l'unité supérieure alignée (jour, semaine, mois, année) plutôt qu'à un multiple arbitraire de jours ou de semaines : « Jour » sur quinze ans donne des graduations au 1er janvier. Seuls les mois (tous les 2, 3 ou 6 mois, alignés sur janvier) et les années (tous les 2, 5 ou 10 ans) prennent un pas multiple. Sur une plage plus courte, choisie avec la réglette, l'unité choisie redevient effective. Avec moins de trois graduations de l'unité dans la plage (« Année » sur un mois), l'échelle adaptative reprend. Le réglage est dans le menu « Format d'affichage du temps ».

`graphAxisOrigin` (date `YYYY-MM-DD`, minuit dans le fuseau, ou instant ISO) place l'origine de l'axe X avant le premier relevé. Absente, l'origine reste la borne de début historique. Le menu « Affichage » la propose dans le champ de date masqué `JJ/MM/AAAA` de l'application, avec un calendrier et un bouton « Automatique ».

### Hauteur et étiquettes des frises

`graphFriezeHeight` règle la hauteur en pixels de toutes les frises, de 12 à 80 (40 par défaut, la hauteur historique) ; il est dans le menu « Affichage ». Les étiquettes des frises (`graphFriezeLabels`) sont décrites plus haut, dans le contrat de rendu. En mode `auto`, l'axe Y réserve au-dessus et au-dessous de chaque frise un écart d'une ligne d'étiquette (hauteur de police fois 1,2, plus 4 px de chaque côté, constant à l'écran sous étirement) : une étiquette déportée se loge dans cet intervalle sans toucher le bandeau voisin. Les étiquettes déportées et celles des traits verticaux ont un fond blanc semi-opaque, pour qu'un trait ne les barre pas. En mode `off`, les positions sont strictement celles d'avant.

### Groupes de catégories

Une catégorie porte un groupe dans `meta.group`. `observation.meta.categoryGroups` donne l'ordre des groupes et, pour chacun, l'affichage de son titre (`showTitle`). Sur l'axe Y, les catégories sans groupe viennent d'abord, puis chaque groupe dans l'ordre demandé ; un groupe absent de la liste suit les groupes connus. Un groupe ajoute un écart de 15 px avant lui et, si son titre est affiché, un bandeau de titre (taille de police plus 10 px) dans lequel le titre s'aligne à droite comme les libellés de catégories, en gras droit et dans un gris légèrement atténué. Quand le groupe du haut a un titre, 12 px de plus le séparent de la pointe de la flèche. Sans aucun groupe, l'axe Y garde ses positions au pixel près. Le tiroir de personnalisation présente les catégories dans le même ordre, avec un intertitre par groupe.

### Fin explicite d'un état

Une catégorie continue avec `meta.explicitEnd = true` possède un observable réservé « Fin · <catégorie> » (`meta.role = 'stateEnd'`). Un relevé de cet observable termine l'état en cours sans en commencer un autre : rien n'est dessiné jusqu'au relevé suivant de la catégorie, en mode normal, frise ou arrière-plan. L'observable de fin n'a pas de ligne sur l'axe Y et n'apparaît ni dans la légende ni dans les statistiques. Au même instant, le relevé de fin passe avant l'état (`compareStateEndFirst` dans `core`) ; la règle est commune au graphe, aux statistiques et aux plages, et ne s'applique pas à une catégorie sans observable de fin.

### Bornes de l'axe et état resté ouvert

Le START fixe le début de l'axe X dans toute chronique. Le STOP en fixe la fin ; sans STOP, l'axe s'arrête au dernier relevé, jamais à l'heure courante. Dans une chronique manuelle qui attend son relevé Fin (`meta.endRequired`), l'option de rendu `drawOpenStates` trace les états en cours jusqu'à ce dernier relevé (`buildOpenStateEndReading`) ; ailleurs, un état sans fin n'est pas dessiné, comme avant. Le mobile lit les mêmes réglages de `meta` avec `graphRenderOptionsFromMeta`, sauf la plage visible et l'étirement des axes, qu'aucun bouton n'y change. La vue mini d'une observation en direct suit une autre règle : `buildMiniGraphObservation` lui ajoute un STOP temporaire à l'heure courante, elle avance donc sans avertissement. En saisie manuelle, elle s'arrête au dernier relevé.

### Outils et annotations

Le graphe a trois outils : Consulter, Ajuster (déplacer, remplacer, ajouter, supprimer des états et des événements, avec historique et relevés d'origine) et Annoter (bulles et zones, enregistrées dans `meta.annotations`, exportées en image et en feuille Excel, affichées sur mobile). Gestes, format des données, architecture et limites : [ajuster et annoter](features/ajuster-annoter-graphe.md).

### Édition depuis le graphique

Pour un type « libre » (saisie manuelle, Parcours), dans l'outil Ajuster, un clic sur un état, ou sur une zone vide d'une ligne, ouvre l'éditeur de plage (catégorie, observable existant ou nouveau, début, fin facultative). Un conflit avec une plage voisine ouvre un dialogue d'ajustement qui montre l'avant et l'après ; rien n'est écrit avant l'accord, et l'écriture passe par la route groupée des relevés. Les gestes et les menus des autres types : [ajuster et annoter](features/ajuster-annoter-graphe.md).

## Classe PixiApp

### Initialisation

```typescript
import { PixiApp } from '@actograph/graph';

const pixiApp = new PixiApp();

await pixiApp.init({
  view: canvasElement, // Référence au canvas HTML
});
```

### Configuration

L'application PixiJS est configurée avec :
- **Background** : Fond blanc
- **Dimensions** : contrôlées manuellement (pas de `resizeTo` Pixi)
- **View** : Canvas HTML fourni
- **preserveDrawingBuffer** : `false` (export via `renderer.extract`, avec extraction des pixels et encodage Canvas 2D pour le PNG transparent)

### Formatage selon le mode

En chronomètre, l'axe X et le survol affichent des durées calculées à
partir du zéro du chronomètre. En calendrier, ils affichent des dates et des
heures dans le fuseau de la chronique, ou dans celui de la machine en
l'absence de fuseau enregistré. Le réglage **Format d'affichage du temps**
(bouton « Affichage ») propose le format automatique ou des formats fixes. En automatique, les
libellés de l'axe suivent la durée visible (voir
[Calcul des graduations adaptatives](#calcul-des-graduations-adaptatives)) et
le survol suit l'échelle de l'axe : le jour sur des mois ou des années, la
minute sur des jours, la seconde sur des heures, la milliseconde en dessous.
Un format fixe garde ses libellés, sur l'axe comme au survol.

**Plage de dates.** Le moteur compte en calendrier grégorien proleptique, de
l'an 1 à l'an 9999 : une date reprise d'une source en calendrier julien
(avant 1582, plus tard selon les pays) est décalée de 10 à 13 jours. Avant
1970, les fuseaux suivent la base IANA, heure solaire locale comprise (Paris
vaut UTC+00:09:21 avant 1911) : les graduations tombent sur l'heure locale de
l'époque. Les années à moins de quatre chiffres sont complétées dans une date
(`15/06/0050`) et affichées nues sur un axe d'années (`200`). Les dates avant
notre ère ne sont pas prises en charge à la saisie ; l'axe les afficherait en
années astronomiques (`-500`, `0`).

### Structure du graphique

Hiérarchie de scènes (moteur v2, voir aussi `docs/graph-engine-v2.md`) :

```
stage
  ├─ viewport (Container)   ← scale + translation (zoom / pan caméra)
  │    └─ plot
  │         ├─ xAxis
  │         ├─ yAxis
  │         ├─ worldRoot    ← Background / Frieze / Series / Pause (GraphEngine)
  │         └─ DataArea     ← hit-area + état (readings), plus de paint séries
  └─ overlayRoot            ← AxisLabelOverlay + HoverLayer (screen-space)
```

`PixiApp` reste la façade publique. Le paint monde passe par `GraphEngine.prepareWorld()`.

### Zoom, pan et contrat de rendu

**Zoom actuel = caméra**, pas zoom données :
- Molette, pinch et boutons appliquent `viewport.scale` (limites 0.1×–5×) et `viewport.x/y`.
- Les ticks, traits et données sont **dans** le viewport : ils grossissent avec le zoom.
- Les **labels d'axes** sont en screen-space (`AxisLabelOverlay`, dans `overlayRoot`) : ils ne grossissent pas avec le zoom caméra.
- `updateTimeScale()` est un stub : les graduations X ne se recalculent **pas** selon le zoom caméra (`pixelsPerMsec` reste basé sur la plage de l'axe), pour que l'export, qui recadre la caméra, montre le même axe que l'écran. Quand la vue rétrécit, les libellés sont éclaircis par rang (`priority`) : à chaque chevauchement, c'est le libellé de rang inférieur qui cède. Les rangs suivent des repères emboîtés (minutes, dizaines de minutes, demi-heures, heures, 6 h, midi, minuit ; un jour sur deux, le 1er du mois ; un mois sur deux, janvier et juillet, janvier ; années paires, décennies, siècles), si bien que les libellés gardés sont réguliers, ancrés au calendrier, et les mêmes quand la plage glisse. Le zoom sur les données est la [plage de temps visible](#plage-de-temps-visible) : c'est elle qui recalcule l'échelle et les graduations.

**Contrat build / affichage** (deux files, jamais mélangées) :
1. **Build** : `scheduleDraw` / `draw()` / `executeDrawBody()` / `prepareWorld`. Données (relevés, protocole, fonds, étirement Y, `maskPauses`, retry). Construit dans les buffers paint, `commitPaint`, puis **un** `paint('draw-complete')`.
2. **Affichage** : `requestRender()` / `paint()` partiel. Zoom, pan, réticule, format d’heure. Affiche la dernière scène committed **avec les traits d’axes**. **Ne démarre jamais un build.** Pas de present tant que `hasCommittedWorld` est faux (paint `init` vide) ou que `hasDrawnContent()` est faux sur X ou Y.
3. `draw()` coalesce via `RenderScheduler` (rAF), attend un export éventuel **hors** chaîne, puis enfile `executeDrawBody()` via `drawChain`.
4. `executeDrawBody()` est **exclusif** : `drawChain` / `enqueueDrawBody` garantissent qu’aucun second build ne démarre avant la fin du précédent.
5. Pendant le build, `drawInProgress === true` : le survol **attend** (pas d’écriture sur l’overlay). Un réticule calculé pendant `beginPaint` (ticks Y vidés, transform identité) ne doit pas se retrouver dans `paint('draw-complete')`.
6. `requestRender()` est un no-op si draw/export en cours, scène `mutating`/`failed`, `midDraw` encore posé, monde non committed, ou traits d’axes absents du display. Pas de `scheduleDraw('renderGate')`.
7. Au début du build, l’overlay hover est **annulé** (`cancelPending: true`) : on ne reprend plus automatiquement le hover après un full draw.
8. Après pan/zoom, `getGlobalTransform()` force la mise à jour des matrices monde (requis pour le réticule). Clear du hover au changement de viewport (rebouger la souris).
9. Le rendu final du build appelle **`app.render()` via `paint('draw-complete')` seulement si les deux axes ont des traits sur le display**. Sinon le draw échoue (`missing axis strokes`), `hasCommittedWorld` reste faux, autoRetry / `retryDraw`.
10. **`DirtyRegistry` / `midDraw`** : dès qu’un build commence, les layers sont `midDraw` jusqu’après `app.render()` réussi. Tant que `isAnyUnsafeToPaint()`, `requestRender` **n’affiche pas**. Après un draw **échoué**, `midDraw` reste vrai jusqu’au prochain draw réussi ; la récupération est `autoRetry` (une fois) ou `retryDraw()`, pas le hover. `redrawCategory` / `redrawObservable` restent des builds (`scheduleDraw`).
11. Pixi est initialisé avec **`autoStart: false`** (ticker stoppé) : aucun render hors de nos gardes.
12. Un `draw()` en échec **reject** sa Promise ; `invalidateAll('full')` + `midDraw` conservé.
13. Les labels Text des axes sont rendus par **`AxisLabelOverlay`** (screen-space, dans `overlayRoot`) ; les axes ne créent plus de `Text` dans le viewport. Clear overlay si draw échoue.
14. **Invariant `prepareWorld`** : toujours `axisLayer.prepare()` (donc `yAxis.draw` / `xAxis.draw`) **avant** de lire `getAxisBounds()`. Sinon le premier paint sort tôt (`axisStart` encore null) et le graphe reste vide.
15. **Géométrie safe** : strokes/rects/ellipses via `safe-graphics.utils` (no-op si NaN/Infinity) : un vertex non fini ne doit pas corrompre le batch WebGL. Séries continues : **batch strokes** (1 `stroke()` par couleur horizontale + 1 pour les verticaux), sans LOD.
16. **Pas de LOD** : tous les segments sont dessinés ; timestamps égaux → même X (pas d’offset artificiel).
17. **Erreurs de catégorie** : collectées dans `lastDrawErrors`, event `drawErrors` (tableau, éventuellement vide), `retryDraw()` pour relancer. Bannière UI desktop + mobile.
18. **Charge** : pan/zoom coalescé (rAF) ; labels axes reprojetés depuis cache (pas de re-mesure à chaque move) ; `setAxisStretch` no-op si inchangé ; `resolution` plafonnée à `min(dpr, 2)`.
19. **Fit initial** : `layoutFitPending` jusqu’à `settleInitialLayoutFit()` après stabilisation layout (splitter) : évite le canvas blanc au premier chargement (Reset n’est plus nécessaire).
20. **Axes anti-flicker** : double-buffer display/paint (`beginPaint` / `commitPaint`) ; labels `AxisLabelOverlay` en pool (pas de destroy systématique). Series/Background déjà double-bufferés.
21. **Contrat paint** : `redrawFromObservation` fait `setData` → `setAxisStretch(..., { redraw: false })` → **`draw()` toujours** (plus de paint déclenché uniquement via stretch).
22. **Format de temps** : un changement *uniquement* de `timeDisplayFormat` (scène `stable`, monde committed, **traits d’axes** + ticks déjà là) qui ne déplace aucune graduation (`xAxis.setGraphRenderOptions` renvoie `false` : mêmes instants) relabel les graduations X dessinées, à leur position, clear hover, sync `AxisLabelOverlay`, puis `paint('draw-complete')`. Si le nouveau format déplace des graduations (libellés plus larges, résolution du format), c'est un dessin complet. **Pas** de `prepareWorld` (sinon `beginPaint` vide les ticks Y et `SeriesLayer.commit` swap : axes manquants / relevés dédoublés). Options inchangées → no-op. `maskPauses`, scène `failed`, ticks vides, ou traits absents → full `scheduleDraw('renderOptions')`.

**Position sur le tracé** (lecture seule) :
1. `hitTestAtClient(clientX, clientY)` rend un `PlotHit` : `{ categoryId, continuous, observableName, timeMs, range }`. Le test est la fonction pure `hitTestPlot` (`utils/plot-hit-test.utils.ts`), qui lit le `GraphContext` : frise = dans le bandeau ; mode normal = sur la ligne d'un observable à une demi-hauteur de ligne près, état de cet observable seulement ; arrière-plan ignoré ; rien hors de la plage visible ; la fin explicite termine l'état (l'intervalle suivant est vide). `range` donne le relevé de début (`id` ou `tempId`), les bornes et ce qui termine le segment (`next`, `explicit`, `stop`).
2. `hitTestEventAt(clientX, clientY)` rend l'événement sous un point : trait vertical ou son nom.
3. Les gestes et les touchers passent par les outils du graphe : dans l'outil Ajuster, le moteur émet `adjustTap`, et `composables/graph-tools/adjust-tap.ts` ouvre un menu ou l'éditeur de plage de `use-range-editing`. La présentation de l'éditeur est celle fournie par l'écran (`RANGE_EDITING_PRESENTER`) : dialogues par défaut, panneau ancré dans l'Atelier ([Atelier](features/atelier.md)). Règles : [ajuster et annoter](features/ajuster-annoter-graphe.md).

**Lignes en pixels écran** (lecture seule, sans effet sur le rendu ; le point 3 est l'option d'écran associée) :
1. `getRowLayout(): GraphRowLayout | null` renvoie, en pixels CSS relatifs au coin haut gauche du canevas, la zone du tracé (`plot: { left, right, top, bottom }`) et les lignes de haut en bas : `{ kind: 'group-title' | 'category', categoryId?, groupName?, top, height, displayMode }`. Le zoom, le déplacement, l'étirement des axes, les groupes et la hauteur des frises sont pris en compte ; une catégorie masquée, en arrière-plan ou en trait vertical n'a pas de ligne. Une frise occupe son bandeau ; une catégorie d'observables va d'une demi-ligne au-dessus de son premier observable à une demi-ligne sous le dernier ; un titre de groupe occupe son bandeau. `null` avant le premier dessin réussi. Calcul monde dans `YAxis.getRowExtents()`.
2. `PixiApp.events` émet `layout` (avec la même valeur) après chaque dessin réussi et après chaque changement de transformation (déplacement, molette, pincement, redimensionnement), au plus une fois par image d'animation. Sans écouteur, rien n'est programmé ; pendant un export la vue temporaire n'est pas émise, la fin de l'export réémet.
3. Option de rendu `hideCategoryLabels` (`false` par défaut, option d'écran jamais lue dans `meta`) : les noms des catégories en frise et les titres de groupe ne sont pas dessinés à l'écran et la marge à gauche de l'axe ne loge plus que les noms des observables des lignes normales (48 px au moins). L'hôte affiche ces noms d'après `getRowLayout()`. Les exports PNG, JPEG et SVG les dessinent toujours (la scène d'export les rétablit le temps de la capture). Une frise sans observable garde son bandeau, que sa liste d'observables soit vide ou absente.

**Étiquettes des frises** (option `graphFriezeLabels`, `off` par défaut) :
1. `observation.meta.graphFriezeLabels` : `off` (aucun texte, rendu historique), `auto` (nom centré dans le bandeau s'il y tient, sinon déporté au-dessus ou au-dessous avec un trait de rappel), `inside` (dans le bandeau seulement, sinon omis). En `auto`, une ligne d'étiquette est réservée entre la frise du bas et l'axe X, et garde sa hauteur à l'écran quand le graphe est réduit (`YAxis.setFitScale`) ; aucune étiquette ne descend sous l'axe X, sur les dates. `graphPreferences.showLabel = false` masque l'étiquette d'un observable (héritable de la catégorie).
2. `FriezeLabelOverlay` est en espace écran dans `overlayRoot`, comme `AxisLabelOverlay` : police `yAxisFontSize`, texte noir ou blanc selon la luminance du fond, jamais à gauche de l'axe Y ni après la fin de la plage visible. Les candidats (`collectFriezeLabelCandidates`) sont relus à chaque scène ; le placement (`layoutFriezeLabels`, pur, glouton, sans chevauchement, 2 000 étiquettes au plus, les bandeaux les plus larges d'abord) est recalculé à chaque reprojection (pan, zoom), sans boucle propre.
3. Inclus dans les exports PNG, JPEG et SVG ; le mini-graphe force `off`.

**Arrière-plan ciblant un groupe** : `graphPreferences.supportGroupName` (exclusif avec `supportCategoryId`, le dernier réglé gagne ; si les deux sont présents, la catégorie l'emporte). La zone couvre de la première à la dernière catégorie dessinée du groupe et le bandeau de son titre s'il est affiché ; groupe disparu ou vide : tout le graphe. Une frise pleine est opaque et dessinée devant : l'arrière-plan d'un groupe ou d'une catégorie dépasse donc d'un demi-écart entre catégories (7,5 unités monde, coupé par l'axe X sous la frise du bas) les frises qu'il vise, sinon une frise seule le cacherait entièrement. C'est le cas courant d'une catégorie mise en arrière-plan de son propre groupe, qui n'y laisse qu'une frise. Le trait vertical, dessiné devant, garde la zone sans titre ni débord (`surround` de `getBackgroundZoneForCategory`). Plusieurs arrière-plans se dessinent du plus large au plus étroit (tout, groupe, catégorie), ordre du protocole à égalité.

**Couleurs des arrière-plans** : une zone pleine prend exactement la couleur choisie, comme dans la légende (elle était dessinée à 20 % jusqu'à la 3.4.3, et deux couleurs proches se confondaient). Là où plusieurs arrière-plans occupent la même bande au même moment, ils se partagent l'opacité à parts égales (1, 1/2, 1/3… dans l'ordre de dessin) : leurs couleurs se mélangent, un motif sur l'un d'eux les garde reconnaissables. Un arrière-plan plus étroit recouvre un plus large. Un trait, un point ou un trait vertical d'événement dont la couleur est trop proche du fond réellement vu (contraste WCAG inférieur à 2) reçoit un liseré noir ou blanc, seulement sur cette partie. Les états à motif d'une frise gardent une feuille blanche sous eux, et le nom d'une zone annotée un fond clair. Calcul dans `background-contrast.utils.ts`. Mêmes règles à l'écran, dans les exports et sur mobile.

**Palettes** : le tiroir de personnalisation applique une palette (`core/utils/graph-palettes.ts`) à une catégorie (couleurs distinctes), à un groupe ou à tout le graphe (une teinte par catégorie, en nuances). Si la cible n'a qu'une catégorie à colorer, elle reçoit les couleurs distinctes, même pour tout le graphe (`paletteUsesShades`). Les observables d'une catégorie en traits verticaux, qui se croisent sur tout le graphe, ou en arrière-plan, dont les zones sans étiquette ne se reconnaissent qu'à leur couleur, reçoivent des teintes nettement distinctes. La couleur de la catégorie, montrée dans le tiroir et le tableau, suit celle de son observable du milieu. Le dialogue s'ouvre sur la palette qui correspond aux couleurs actuelles (`detectCurrentPalette`). L'observable de fin n'est jamais coloré.

**Trait vertical pour une catégorie ponctuelle** : `graphPreferences.displayMode = 'verticalLine'`, valable seulement pour une catégorie discrète (`getEffectiveDisplayMode` le ramène à Normal pour une continue ; une discrète en arrière-plan ou frise reste en Normal). Chaque relevé DATA dessine un trait vertical à sa date, couleur et épaisseur de son observable (héritées), sur la même cible qu'un arrière-plan (tout le graphe, `supportGroupName`, `supportCategoryId`). La catégorie n'a pas de ligne sur l'axe Y et n'est pas une cible d'arrière-plan (`displayModeHasAxisRow`). `VerticalLineLayer` se place au-dessus des arrière-plans et des frises, sous les séries ; calcul pur dans `utils/vertical-line.utils.ts`, traits hors plage visible omis. Avec `graphFriezeLabels` actif, le nom de l'observable s'affiche en haut du trait, à sa droite (à gauche contre le bord), dans `FriezeLabelOverlay` (`kind: 'verticalLine'`), sauf `showLabel = false`. Légende exportée : pastille en trait vertical. Le mobile dessine aussi ce mode.

**Contrat resume / export / mutex** :
1. **Mutex draw** : les appels `draw()` externes attendent un export **hors** de `drawChain`, puis enfilent `executeDrawBody` ; l’export appelle `enqueueDrawBody()` directement (jamais `draw()`), ce qui évite un deadlock `drawChain ↔ exportQueue`.
2. **`resizeFromCanvas({ skipRender?: boolean })`** : met à jour le renderer. **Pas de present** tant qu’aucun monde n’a été committed (`hasCommittedWorld`, remount : scène `init` vide). Une fois committed, en interactif : recrée les labels (`syncAxisLabelOverlay`) puis **present** (`paint('resize')`, même si `midDraw` est posé : la dernière scène committed est encore valide). Recreate GPU des Text aussi au `draw()` suivant (`needsLabelTextureRefresh`). Le desktop planifie un `draw()` **50 ms** après le dernier tick de splitter (pas de `setData`). Si un full draw mute déjà la scène, si la scène est `failed`, si un export est en cours, ou si le monde n’est pas encore committed (interactif), le resize est différé (`pendingCanvasResize`) et appliqué hors export : **avant** `mutating` (present seulement si `stable` et committed ; une scène `failed` resize sans present puis rebuild dans le même tour), en `finally` de `executeDrawBody` (sans resize si `failed`, juste un `scheduleDraw`), ou en fin d’export. `skipRender` ne saute le present que sur le chemin non-interactif (`requestRender`).
3. **Canvas dégénéré** (`isDegenerateCanvasSize`, width ou height ≤ 2) : mémorisé via `wasDegenerateCanvas` ; au retour à une taille utile, `needsInitialFit = true`.
4. **`refreshAfterResume()`** (mobile, `webglcontextrestored`) : garde `isInitialized` + `!contextRestoring` → clear hover → marque `needsPatternTextureRefresh` + `needsLabelTextureRefresh` + `needsInitialFit` → réapplication de `lastObservation` → `resizeFromCanvas({ skipRender: true })` → `scheduleDraw('resume')`. Le cache motifs (`PatternTextureStore` par instance) est vidé au début de `executeDrawBody` seulement s'il y a des sprites motifs ou après une perte WebGL (`forcePatternTextureClear`).
5. **`refreshGraph()` desktop** (visibility resume) : retry si canvas pas encore visible → `prepareForResumeRefresh()` → `waitForIdle()` → `resizeFromCanvas({ skipRender: true })` → `redrawFromObservation()`.
6. **`webglcontextlost`** : `preventDefault()` + `contextRestoring` + clear hover + `needsPatternTextureRefresh` + `needsLabelTextureRefresh` + `forcePatternTextureClear` + `DirtyRegistry.invalidateAll('full')` + `markAllMidDraw` + `wasDegenerateCanvas`. **`webglcontextrestored`** : double rAF puis `refreshAfterResume()`.
7. **Export** : `ExportPipeline` via `renderer.extract.base64` pour le fond blanc ou `renderer.extract.pixels` puis Canvas 2D pour le PNG transparent ; hover supprimé pendant l’export. Chaque `renderer.resize` (agrandissement ou restore) passe par `resizeRenderer` (`needsLabelTextureRefresh`) puis **present immédiat** (`paint('export')`, autoritaire) avant le `enqueueDrawBody` async, pour ne pas laisser le framebuffer vidé visible sous Windows/ANGLE.
8. **`waitForIdle()`** : attend drawChain, exportQueue et `renderScheduler.flush()`.
9. **Échec de draw** : pas de reprise auto du hover ; `midDraw` + `needsInitialFit` pour un retry.
10. **Labels après resize** : present resize committed recrée les Text tout de suite (`syncAxisLabelOverlay`) ; `needsLabelTextureRefresh` force aussi `recreate: true` au prochain draw complet.
11. **Commit axes** : `commitPaint` swap si `draw()` a marqué des traits (`paintHasStrokes`) **ou** si `getLocalBounds` du paint a une géométrie. Ne pas se fier aux seuls bounds d’un Graphic invisible (Pixi peut les laisser à 0 jusqu’à un present). `hasDrawnContent()` = traits sur le **display**. `hasCommittedWorld` n’est posé qu’après ce swap des deux axes.
## Chargement des données

### Données requises

Le graphique nécessite une observation complète avec :
- **readings** : Tous les readings de l'observation
- **protocol** : Le protocole avec sa structure d'items

### Sessions prises en compte

Le graphe et les statistiques partagent le périmètre défini dans
`packages/core/src/utils/reading-graph-scope.ts`. L'affichage commence au
premier START, ou au premier relevé quand aucun START n'existe. Il se termine
au dernier STOP, ou au dernier relevé si un START a rouvert la session ou si
aucun STOP n'existe. Une chronique manuelle sans relevé Fin n'a pas de
statistiques (voir [relevés](reading.md#parcours-de-saisie-manuelle)).

Après un STOP, les relevés intermédiaires sont ignorés jusqu'au prochain
START. Le contrôle utilise l'ordre des relevés même quand START et STOP
partagent le même horodatage. Ces relevés orphelins restent modifiables dans
la table. Un bandeau les signale dans Graphe, Statistiques et Relevés.
Un autre avertissement signale les libellés sans correspondance ou ambigus
dans le protocole. Voir [relevés](reading.md#édition-dans-la-table).

La page Statistiques signale également l'absence de START ou une dernière
session sans STOP. En saisie manuelle, ces marqueurs peuvent être ajoutés
depuis la table des relevés.

### Exemple d'observation

```typescript
import {
  ObservationModeEnum,
  ObservationType,
  ProtocolItemActionEnum,
  ProtocolItemTypeEnum,
  ReadingTypeEnum,
  type IObservation,
} from '@actograph/core';

const observation: IObservation = {
  name: 'Observation',
  type: ObservationType.Normal,
  mode: ObservationModeEnum.Calendar,
  readings: [
    {
      name: 'Lecture',
      type: ReadingTypeEnum.DATA,
      dateTime: new Date('2026-10-11T09:00:00.000Z'),
    },
    {
      name: 'Fin',
      type: ReadingTypeEnum.STOP,
      dateTime: new Date('2026-10-11T09:10:00.000Z'),
    },
  ],
  protocol: {
    items: [
      {
        id: 'categorie-activite',
        name: 'Activité',
        type: ProtocolItemTypeEnum.Category,
        children: [{
          id: 'observable-lecture',
          name: 'Lecture',
          type: ProtocolItemTypeEnum.Observable,
          action: ProtocolItemActionEnum.Continuous,
        }],
      },
    ],
  },
};
```

### Configuration du graphique

```typescript
// Définir les données
pixiApp.setData(observation);

// Dessiner le graphique
await pixiApp.draw();
```

### Validation

Le système valide que les données nécessaires sont présentes :

```typescript
if (!observation.readings) {
  throw new Error('Observation must have readings');
}
if (!observation.protocol) {
  throw new Error('Observation must have protocol');
}
```

## Axe Y (Observables)

### Structure

L'axe Y (`YAxis`) affiche les observables du protocole :
- Chaque observable est une ligne horizontale (tick)
- Les observables sont organisés selon la structure du protocole
- L'ordre respecte la hiérarchie (catégories puis observables)
- L'axe est dessiné de bas en haut avec une flèche en haut

**Modes d'affichage supportés** :
- **Normal** : un tick par observable (comportement par défaut)
- **Frieze** : un bandeau unique pour toute la catégorie
- **Background** : catégorie non visible sur l'axe Y (rendu en arrière-plan)
- **VerticalLine** (catégories ponctuelles seulement) : catégorie non visible sur l'axe Y, un trait vertical par relevé

### Architecture interne

La classe `YAxis` utilise des constantes configurables pour une meilleure maintenabilité :

```typescript
// Configuration de l'axe
const AXIS_CONFIG = {
  OFFSET_X: 150,      // Offset X depuis la gauche (espace pour labels)
  OFFSET_Y: 20,       // Offset Y depuis le haut (marge supérieure)
  LINE_WIDTH: 2,      // Épaisseur de la ligne d'axe
  COLOR: 'black',     // Couleur de l'axe
};

// Configuration des ticks
const TICK_CONFIG = {
  OBSERVABLE_HEIGHT: 30,    // Hauteur par observable en mode Normal
  FRIEZE_HEIGHT: 40,        // Hauteur du bandeau en mode Frieze
  CATEGORY_SPACING: 15,     // Espacement entre catégories
  TICK_LENGTH: 10,          // Longueur du tick (de chaque côté)
  FRIEZE_TICK_LENGTH: 5,    // Longueur du tick mode Frieze
  TICK_WIDTH: 1,            // Épaisseur du tick
  COLOR: 'black',           // Couleur du tick
};

// Configuration des labels
const LABEL_CONFIG = {
  OFFSET: 12,               // Offset du label par rapport à l'axe
  FONT_SIZE: 12,            // Taille de police
  FONT_FAMILY: 'Arial',     // Police
  COLOR: 'black',           // Couleur
};
```

**Interface `ITick`** : Représente un marqueur sur l'axe Y :
```typescript
interface ITick {
  label: string;              // Nom affiché
  pos?: number;               // Position Y (relative puis absolue après draw())
  category: ProtocolItem;     // Catégorie parente
  observable: ProtocolItem;   // Observable représenté
  isFrieze?: boolean;         // Si mode bandeau
  friezeHeight?: number;      // Hauteur du bandeau
  friezeStartY?: number;      // Position Y du BAS du bandeau
  friezeEndY?: number;        // Position Y du HAUT du bandeau
}
```

### Positionnement

L'axe Y est positionné avec un décalage fixe (configuré via `AXIS_CONFIG`) :
- **X** : 150px depuis la gauche (espace pour les labels)
- **Y début** : Calculé dynamiquement selon le nombre d'observables
- **Y fin** : 20px depuis le haut (marge supérieure)

### Calcul de la hauteur

La hauteur de l'axe Y est calculée dynamiquement selon (configuré via `TICK_CONFIG`) :
- **30px par observable** : Espace pour chaque observable en mode Normal
- **40px par catégorie** : Espace pour un bandeau en mode Frieze
- **15px entre catégories** : Espacement entre les groupes d'observables
- **20px de marge supérieure** : Marge en haut de l'axe
- **20px de marge supplémentaire** : Marge de confort visuel

```typescript
const requiredHeight = this.yAxis.getRequiredHeight();
if (requiredHeight > canvas.height) {
  canvas.height = requiredHeight;
  canvas.style.height = `${requiredHeight}px`;
}
```

### Calcul des ticks

La méthode privée `computeAxisLengthAndTicks()` parcourt toutes les catégories et leurs observables :

**Mode Normal** (par défaut) :
1. Pour chaque observable : ajoute `TICK_CONFIG.OBSERVABLE_HEIGHT` (30px) et crée un tick
2. Entre chaque catégorie : ajoute `TICK_CONFIG.CATEGORY_SPACING` (15px)
3. Retourne la longueur totale et la liste des `ITick` avec leurs positions relatives

**Mode Frieze** :
1. Pour la catégorie entière : ajoute `TICK_CONFIG.FRIEZE_HEIGHT` (40px)
2. Crée un seul tick au centre du bandeau avec `isFrieze: true`
3. Les propriétés `friezeStartY`, `friezeEndY` et `friezeHeight` sont définies

**Mode Background** :
- Les catégories sont ignorées (pas d'espace alloué sur l'axe Y)
- Le rendu est géré par `DataArea`

**Conversion des positions** :
- La méthode `convertTicksToAbsolutePositions()` transforme les positions relatives en positions absolues après calcul de l'axe
- Cela garantit que `getPosFromLabel()` retourne toujours des positions absolues correctes

### Affichage

- **Ligne principale** : Ligne verticale de 2px de largeur en noir
- **Flèche** : Triangle rempli en haut de l'axe pointant vers le haut
- **Ticks** : Lignes horizontales de 1px de largeur, s'étendant de 10px à gauche à 10px à droite de l'axe
- **Labels** : Noms des observables affichés à gauche de l'axe, alignés à droite et centrés verticalement
  - Police : Arial, 12px
  - Position : 12px à gauche de l'axe

### Méthodes publiques

**Getters** :
- `getPosFromLabel(label: string): number` : Retourne la position Y d'un observable (-1 si mode Background)
- `getAxisStart(): IPosition | null` : Retourne la position de départ de l'axe (en bas)
- `getAxisEnd(): IPosition | null` : Retourne la position de fin de l'axe (en haut)
- `getRequiredHeight(): number` : Calcule la hauteur minimale requise pour le canvas
- `getFriezeInfo(categoryId: string)` : Retourne les infos de bandeau pour une catégorie Frieze
- `isCategoryBackground(categoryId: string): boolean` : Vérifie si une catégorie est en mode Background
- `isCategoryFrieze(categoryId: string): boolean` : Vérifie si une catégorie est en mode Frieze
- `getRowExtents(): GraphRowExtent[]` : Lignes dessinées (titres de groupe et catégories), de haut en bas, en coordonnées monde

**Setters** :
- `setData(observation: IObservation)` : Configure les données de l'observation
- `setProtocol(protocol)` : Met à jour le protocole (pour changements de préférences graphiques)

**Actions** :
- `draw()` : Dessine l'axe Y complet (ligne, flèche, ticks, labels)
- `clear()` : Efface tous les éléments de l'axe Y

## Axe X (Temps)

### Structure

L'axe X affiche la timeline :
- Plage de temps basée sur les readings
- Graduations temporelles adaptatives, de la milliseconde aux millénaires
- Labels de dates/heures ou durées (selon le mode de l'observation) inclinés à 45°
- L'axe est positionné horizontalement en bas du graphique, aligné avec le début de l'axe Y

### Positionnement

L'axe X est positionné :
- **Début** : Aligné avec le début de l'axe Y (point d'origine du graphique)
- **Fin** : 90% de la largeur de l'écran (10% réservé pour la flèche et les labels)
- **Y** : Même hauteur que le début de l'axe Y (ligne horizontale)

### Calcul de la plage

Le moteur part des [bornes de session](#sessions-prises-en-compte), ou de la
[plage de temps visible](#plage-de-temps-visible) quand elle est active. Les
graduations sont toutes alignées sur des instants ronds ; il n'y a plus de
graduation forcée à l'origine de l'axe.

D'anciennes corrections mobiles ont enregistré le START à l'époque Unix
(1er janvier 1970). Seule cette sentinelle est réalignée sur le premier relevé
réel (`isLegacyEpochStart` : START dans la première seconde de 1970, premier
relevé plus d'un an après). Une chronique ancienne légitime garde son START,
même antérieur à 1970.

### Calcul des graduations adaptatives

Sans unité d'axe calendaire (`graphAxisUnit = 'auto'`, voir [Options générales du graphe](#graduations-calendaires-et-origine-daxe)), l'axe suit une seule échelle de pas ronds, de la milliseconde aux millénaires (`utils/time-axis-scale.utils.ts`, module pur).

**Pas disponibles**

| Famille | Pas | Alignement (calendrier) | Libellé |
|---|---|---|---|
| millisecondes | 1, 2, 5, 10, 20, 50, 100, 200, 500 | heure locale | `30.250` (secondes et millisecondes), `14:06` à la minute ronde |
| secondes | 1, 2, 5, 10, 15, 30 | heure locale | `14:05:30` |
| minutes | 1, 2, 5, 10, 15, 30 | heure locale | `14:05` |
| heures | 1, 2, 3, 6, 12 | depuis minuit local | `14:00` ; au pas de 12 h sur plus de trois jours, seul minuit est libellé |
| jours | tous, 1-3-5…, 1-6-11…, 1-11-21, 1-16 | calés sur le 1er du mois ; un jour à moins de 0,6 pas du 1er suivant est omis (le 31 d'un pas de 2 jours) | `12/03` ; le 1er janvier porte l'année (`2025`) |
| mois | 1, 2, 3, 6 | calés sur janvier | `03/2024` |
| années | 1, 2, 5 × 10ⁿ, sans borne haute | 1er janvier, années multiples du pas | `2024`, `1850`, `200` |

En chronomètre, les mêmes familles jusqu'aux heures, puis des jours écoulés (1, 2, 5 × 10ⁿ) : pas de semaines, de mois ni d'années. Les graduations sont des multiples du pas depuis le zéro du chronomètre, libellées de la plus grande unité non nulle jusqu'à celle du pas : `0`, `45m`, `1h 30m`, `1j 6h`, `12s 500ms`.

**Choix du pas.** Le but est un axe qui se lit d'un coup d'œil : entre 7 et 14 libellés dans la plupart des cas, jamais moins de 5 quand la plage le permet, jamais de libellés qui se touchent. Le pas retenu est le plus fin dont l'écart à l'écran vaut au moins :

- 40 px (`TIME_AXIS_MIN_TICK_GAP_PX`) ;
- l'empreinte du libellé incliné (la même boîte que l'anti-collision de `AxisLabelOverlay`) plus 15 % ;
- un quatorzième de la longueur de l'axe (`TIME_AXIS_MAX_LABELS`) : un écran large ne reçoit pas plus de libellés qu'un écran moyen, ils sont seulement plus espacés.

Si ce pas tient moins de 4,5 fois dans la plage (`TIME_AXIS_MIN_INTERVALS`) et que le pas plus fin laisse encore la place de ses libellés, le pas plus fin est pris : un axe de 1 366 px ne tombe plus à 3 ou 4 libellés. Le pas ne dépend que de la durée visible, de la longueur de l'axe à l'écran (largeur, étirement) et du style des libellés, jamais du début de la plage ni de ce qui était affiché avant. En chronomètre, la largeur des libellés est celle de la fin de plage : le pas peut s'élargir d'un cran quand les durées passent l'heure ou le jour. Conséquences :

- une fenêtre de même durée garde son pas et sa forme de libellé quand elle glisse : pas de clignotement ;
- pendant qu'une poignée de la réglette est tenue (`setTimeRange(range, { interactive: true })`), le pas affiché est gardé tant qu'il reste acceptable à 25 % d'écart près : une main qui tremble sur un seuil ne fait pas alterner l'axe entre deux pas. Au relâchement sur la même plage, l'axe reste celui qu'on a sous les yeux : rien ne saute une fois la souris lâchée. Seule exception, un pas maintenu qui ne tient plus 4,5 fois dans la plage (`heldOutsideTarget`, surtout au chronomètre, dont les libellés sont larges) : l'axe est alors redessiné une fois, sans mémoire, pour ne pas rester à trois ou quatre libellés. Le plan sans mémoire revient aussi au prochain changement de plage, de taille ou d'option ;
- hors geste (« Tout afficher », saisie d'une borne, export, redimensionnement), le pas ne dépend que de la plage : la même plage donne toujours le même axe ;
- un axe plus large, ou étiré, reçoit des graduations plus fines jusqu'au plafond de 14 libellés ; elles sont recalculées au dessin (`xAxis.draw()`), donc aussi au redimensionnement.

Le zoom caméra ne change pas le pas (voir [Zoom, pan et contrat de rendu](#zoom-pan-et-contrat-de-rendu)). Sur un axe très étroit, où le pas retenu ne tiendrait pas deux fois dans la plage, le moteur prend un pas plus fin ; sans aucun instant rond dans la plage, le début sert de repère. Une chronique tout juste démarrée (durée nulle) reçoit une seule graduation, à la seconde.

**Heure locale.** En calendrier, tout est aligné sur l'horloge du fuseau de la chronique (celle de l'appareil sans fuseau), y compris dans un fuseau à la demi-heure ou à l'heure solaire. Sous le jour, le décalage du fuseau est vérifié à chaque graduation : à un changement d'heure, l'heure sautée n'a pas de graduation et l'heure répétée en a deux. Les débuts de jour sont mémoïsés par fuseau nommé : le calcul d'un plan coûte un appel `Intl` par graduation au plus, moins d'une milliseconde.

**Un libellé ne dit que ce qui change, la mention dit le reste.** Chaque niveau n'écrit que l'unité utile, et ce qui est commun à toute la plage est donné une fois, en italique gris, sur une ligne sous les libellés, à droite :

| Pas | Libellé | Mention |
|---|---|---|
| années | `2024` | aucune |
| mois | `03/2024` | aucune |
| jours | `12/03`, l'année au 1er janvier | l'année : `2024`, ou `2023 – 2024` |
| heures, minutes | `14:05`, le jour à minuit (`13/03`) | la date : `12/03/2024`, ou l'intervalle sans répéter ce qui est commun (`12 – 14/03/2024`, `28/02 – 02/03/2024`) |
| secondes | `14:05:30` | la date |
| millisecondes | `30.250`, l'heure à la minute ronde | la date et l'heure : `12/03/2024 14:05` |

Sur des années, il n'y a donc ni heure ni minute ; sur une journée, pas d'année répétée sous chaque trait ; à la milliseconde, pas d'heure répétée. Au pas de 12 h sur plus de trois jours, midi garde son trait mais seul minuit est libellé : un libellé par jour, sans alternance `13/03`, `12:00`.

**Place sous l'axe.** La marge réservée sous l'axe ne dépend pas du pas en cours (`getStableBottomMargin()` : la plus grande des empreintes `00/0000` et `00:00:00` avec sa mention). Le graphe ne change donc pas de hauteur quand le zoom passe des années aux jours puis aux heures, et les libellés ne sont pas coupés en bas d'un protocole haut.

**Formats fixes et unité choisie.** Un format fixe (`timeDisplayFormat` autre que `Auto`) garde ses libellés et sa notation (par exemple `(hh:mn)`, au même emplacement que la mention de date) ; les graduations viennent de la même échelle, et le pas ne descend pas sous la résolution du format (une minute pour `hh:mn`). Quand le pas atteint ce que le format ne distingue plus (un jour pour `hh:mn` et `hh:mn:sec`, une heure pour `mn:sec`, une minute pour les secondes : `getFixedFormatPeriodMs`), l'axe reprend les libellés de l'échelle, sans notation : `hh:mn` sur quinze ans affiche des années, pas `00:00` sous chaque trait. « Date seule » utilise les libellés de l'échelle, jamais sous le jour. Une unité choisie (`graphAxisUnit`) garde ses propres graduations.

### Conversion temps ↔ pixels

Le système calcule un facteur de conversion `pixelsPerMsec` :
- **Longueur disponible** : Largeur de l'axe moins 20px réservés pour la flèche
- **Plage temporelle** : Différence entre les bornes du périmètre visible, avec un minimum technique de 1 ms lorsque les bornes coïncident
- **Facteur** : `pixelsPerMsec = longueurPixels / plageTemporelleMs`

Ce facteur permet de convertir n'importe quelle date/heure en position X :
```typescript
const xPos = axisStart.x + (dateTimeInMsec - axisStartTimeInMsec) * pixelsPerMsec;
```

### Affichage

- **Ligne principale** : Ligne horizontale de 2px de largeur en noir
- **Flèche** : Triangle rempli à droite de l'axe pointant vers la droite
- **Ticks** : Lignes verticales de 1px de largeur, s'étendant de 10px au-dessus à 10px en-dessous de l'axe
- **Labels** : Dates/heures ou durées affichées sous l'axe, inclinées à 45° par défaut
  - **Mode calendrier** : forme minimale selon le pas (`30.250`, `14:05`, `12/03`, `03/2024`, `2024`), voir [Calcul des graduations adaptatives](#calcul-des-graduations-adaptatives)
  - **Mode chronomètre** : durée depuis CHRONOMETER_T0 (définie dans @utils/chronometer.constants.ts), jusqu'à l'unité du pas (ex: "1h 30m")
  - Police : Arial, 12px
  - Position : 12px sous l'axe, légèrement décalés à gauche

### Méthodes publiques

- `getPosFromDateTime(dateTime: Date | string)`: Convertit une date/heure en position X sur le canvas
- `getDateTimeFromPos(xPos: number)`: Convertit une position X sur le canvas en date/heure (méthode inverse de `getPosFromDateTime`)
- `getTimeAxisStep()`: Pas de l'échelle adaptative en cours (`{ unit, count, approxMs }`), `null` avec une unité calendaire choisie
- `getHoverPrecision()`: Précision du libellé de survol pour l'échelle affichée
- `getAxisStart()`: Retourne la position de départ de l'axe (à gauche)
- `getAxisEnd()`: Retourne la position de fin de l'axe (à droite)

## Zone de données (Data Area)

### Structure

`DataArea` regroupe les relevés par catégorie et fournit la zone interactive.
`GraphEngine` prépare les couches de rendu des séries, fonds, frises et pauses.

### Groupement des readings

Les readings sont organisés par catégorie lors de `setData()` :
1. Parse le protocole pour obtenir les catégories
2. Crée une entrée vide pour chaque catégorie
3. Parcourt tous les readings de type `DATA` et les groupe par catégorie selon le nom de l'observable
4. Intègre les marqueurs `STOP` aux séries continues pour fermer les sessions

### Visualisation des segments

Les relevés continus sont visualisés comme une ligne qui :
1. **Commence** au premier relevé de la série, aux coordonnées de son observable et de son horodatage
2. **Se déplace horizontalement** vers la droite jusqu'à la date du reading suivant (maintien sur le même observable)
3. **Se déplace verticalement** vers le nouvel observable si le reading suivant change d'observable (transition)
4. **Continue** ainsi jusqu'au marqueur STOP qui ferme le segment

**Couleurs des segments** :
- **Segments horizontaux** : couleur et épaisseur de l'observable, avec héritage depuis la catégorie et une épaisseur de 2 px par défaut
- **Segments verticaux** : transitions en gris

Les relevés `PAUSE_START` et `PAUSE_END` ne coupent pas les segments continus : les lignes restent continues à travers les pauses. Voir [docs/pauses.md](pauses.md) (référence) et la section [Pauses](#pauses) ci-dessous.

### Interactions souris

La zone de données gère les interactions avec la souris :

**Lignes de référence** :
- Lors du mouvement de la souris, deux lignes en pointillés sont affichées :
  - **Ligne verticale** : Depuis le curseur jusqu'à l'axe X (référence temporelle)
  - **Ligne horizontale** : Depuis le curseur jusqu'à l'axe Y (référence observable)
- Ces lignes aident l'utilisateur à lire les valeurs en suivant le curseur depuis l'origine
- La ligne verticale pointe vers l'axe X où la valeur temporelle (date/heure ou durée selon le mode) est affichée
- Les lignes disparaissent lorsque la souris quitte la zone

**Affichage du temps sur l'axe X** :
- Lors du mouvement de la souris, un label affiche la date/heure ou la durée correspondant à la position du curseur
- **Position** :
  - Horizontalement : Centré sur la position du curseur (aligné avec la ligne verticale pointillée)
  - Verticalement : Juste sous l'axe X (abscisse), avec un décalage de 15px
- **Style** :
  - Fond blanc pour améliorer la lisibilité et créer un contraste avec le fond du graphique
  - Texte noir, police Arial, taille 12px
  - Padding de 4px autour du texte pour l'espace blanc
- Le libellé de survol suit le [mode et le format du temps](#formatage-selon-le-mode).
- **Fonctionnement** :
  - La position X du curseur est convertie en date/heure via `xAxis.getDateTimeFromPos()`
  - Le label est mis à jour dynamiquement lors du mouvement de la souris
  - Le fond blanc s'adapte automatiquement à la taille du texte affiché
  - Le label disparaît lorsque la souris quitte la zone de données

**Zone interactive** :
- Un rectangle transparent couvre toute la zone de données
- Ce rectangle capture les événements souris pour afficher les lignes de référence et le label de temps
- Les coordonnées sont converties en coordonnées locales pour un positionnement précis

### Rendu

Le rendu utilise des primitives PixiJS :
- **BaseGraphic** : Pour les lignes et segments (avec support des lignes pointillés)
- **Container** : Pour organiser les graphiques par catégorie
- **Rectangle transparent** : Pour la zone interactive de détection souris

## Pauses

> Référence complète : **[docs/pauses.md](pauses.md)** (observation, graphe, stats, invariants).

### Sémantique (graphe)

Une pause marque un intervalle temporel avec `PAUSE_START` et `PAUSE_END`.

- Catégories **continues** : les segments traversent les pauses **sans coupure** ; `PAUSE_*` sont ignorés par la boucle de rendu continu.
- Catégories **discrètes** : aucun effet sur les occurrences.
- La couche de pause indique visuellement cet intervalle en calendrier et en chronomètre.

### Overlay `maskPauses`

- Défaut code : `maskPauses: false` → overlay **visible** (gris très clair `0xeeeeee`, alpha `1`, pleine hauteur data-area, au-dessus des segments).
- `maskPauses: true` → overlay masqué (segments seuls, toujours continus).
- Cette option appartient à l'API du moteur de rendu.
- Intervalles : `getGraphPausePeriods` → `calculatePausePeriods` (`@actograph/core`).
- Même gris pour le temps entre deux séances (`getGraphSessionGaps` → `calculateSessionGaps`), dans une couche `sessionGap` placée sous toutes les autres.

### Statistiques

Les statistiques comptent le temps de pause par défaut, comme le tracé qui traverse la pause. Le réglage « Compter les pauses » de la page Statistiques permet de l'exclure, chronique par chronique. Il ne change pas le graphe d'activité : la bande grise reste affichée. Voir [docs/pauses.md](pauses.md#statistiques).

### Limitation : mode chronomètre + vidéo

La pause d'une vidéo ne crée aucun `PAUSE_*` automatiquement. Le graphe et les
statistiques continuent de traiter les paires saisies ou importées. Voir
[pauses](pauses.md) et [relevés](reading.md).

## Intégration Vue

### Composant DCanvas

Le composant `DCanvas` (`front/lib-improba/components/app/canvas/DCanvas.vue`) fournit un canvas HTML avec redimensionnement automatique.

**Fonctionnalités** :
- **Redimensionnement automatique** : Utilise `ResizeObserver` pour détecter les changements de taille du conteneur parent
- **Deux modes de redimensionnement** :
  - **Mode square** (`square=true`) : Le canvas prend la plus petite dimension (largeur ou hauteur) pour créer un carré
  - **Mode normal** (`square=false`) : Le canvas s'adapte à toutes les dimensions du conteneur parent
- **Événements souris** : Émet des événements `canvasMouseEnter`, `canvasMouseMove`, `canvasMouseLeave`
- **Événement resize** : Émet un événement `resize` lors du redimensionnement (avec la taille en mode square)

**Props** :
- `canvasId` (String, optionnel) : ID HTML pour le canvas
- `square` (Boolean, défaut: false) : Active le mode carré

**Événements** :
- `resize` : Émis lors du redimensionnement (avec `size` en mode square)
- `canvasMouseEnter` : Émis lorsque la souris entre dans le canvas
- `canvasMouseMove` : Émis lorsque la souris se déplace sur le canvas
- `canvasMouseLeave` : Émis lorsque la souris quitte le canvas

**Références exposées** :
- `containerRef` : Référence au conteneur div (interne)
- `canvasRef` : Référence au canvas HTML (pour PixiJS)

**Gestion du cycle de vie** :
- Le composant nettoie automatiquement le `ResizeObserver` lors du démontage (`onBeforeUnmount`)
- Vérifie que les références existent avant d'y accéder pour éviter les erreurs lors du démontage
- Évite les fuites mémoire en arrêtant l'observation lors du changement d'onglet ou du démontage

**Exemple d'utilisation** :
```vue
<template>
  <d-canvas ref="canvasRef" @resize="onResize" />
</template>

<script lang="ts">
import { defineComponent, ref } from 'vue';

export default defineComponent({
  setup() {
    const canvasRef = ref<any>(null);
    
    const onResize = (size?: number) => {
      console.log('Canvas resized', size);
    };
    
    return {
      canvasRef,
      onResize,
    };
  },
});
</script>
```

### Composant Index.vue, cœur et barre d'outils

Le composant de la page Graphe (`analyse/_components/graph/Index.vue`) assemble deux composants qui partagent les mêmes réglages :
- `use-graph-settings.ts` (`useGraphSettings`) : réglages du graphe (format du temps, étirement et libellés des axes, unité et origine, hauteur et étiquettes des frises, plage visible, zoom, erreurs de dessin, export), leur restauration depuis `observation.meta` et leur persistance par la file partagée du meta ; la plage visible est enregistrée après une pause de 500 ms et au démontage. Une instance par graphe monté, créée par l'écran.
- `GraphCore.vue` (prop `settings`) : `d-canvas` et moteur (`useGraph({ init: { canvasRef } })`), réglette de temps, outils du graphe (`use-graph-tools-attachment.ts`), bandeaux d'avertissement et d'erreur de dessin. Rendu en fragment, sans conteneur propre : l'écran fournit la colonne.
- `GraphToolbar.vue` (prop `settings`) : [barre du graphe](features/ajuster-annoter-graphe.md#la-barre-du-graphe), sur une rangée : outils et historique, zoom, « Affichage » (temps, axes, frises, annotations), export.

Un autre écran peut monter `GraphCore` seul avec `useGraphSettings()` et piloter quelques réglages par `settings.methods` (`setFriezeHeight`, `setFriezeLabels`, `runExport` avec `settings.exportSelection`…). Le moteur reste partagé au niveau du module `use-graph` : un seul graphe d'analyse monté à la fois (`graph-core-lifecycle.test.ts`).

### Composable use-graph

Le composable `use-graph.ts` gère tout le cycle de vie du graphique :

**État partagé** :
- Conserve une référence à l'instance `PixiApp` dans un état réactif partagé
- Permet d'accéder à l'instance depuis d'autres composants si nécessaire

**Initialisation** :
- Crée une instance `PixiApp` lors de l'appel avec `init`
- Initialise PixiJS dans `onMounted` lorsque le canvas est disponible
- Récupère les données depuis `useObservation` (readings et protocol)
- Configure et dessine le graphique

**Nettoyage** :
- Détruit l'application PixiJS dans `onUnmounted`
- Libère toutes les ressources pour éviter les fuites mémoire

```typescript
import { useGraph } from './use-graph';

const canvasRef = ref<HTMLCanvasElement | null>(null);

const graph = useGraph({
  init: {
    canvasRef,
  },
});
```

### Réactivité et cycle de vie

`useGraph({ init: { canvasRef } })` initialise l'instance du graphe au montage
et la détruit au démontage. Il observe le chargement, l'ID de la chronique,
les relevés et le protocole. Les changements de données rapprochés sont
regroupés dans `scheduleRedraw()`. Le rendu recharge ensuite les données avec
`setData()` et appelle `draw()`. Les préférences graphiques peuvent redessiner
la catégorie ou l'observable concerné.

## Redimensionnement

`DCanvas` observe les dimensions de son conteneur et émet `resize`.
Dans le graphe bureau, `onCanvasResize()` transmet les nouvelles dimensions
au moteur et planifie un nouveau rendu environ 50 ms après le dernier
redimensionnement. Le graphe interactif conserve la taille CSS de son cadre.
Le déplacement et le zoom donnent accès au tracé hors cadre. Pour l'export,
le moteur adapte temporairement la scène au graphe complet puis rétablit la
vue interactive.

## Classes de base

### BaseGroup

Classe abstraite étendant `Container` de PixiJS pour tous les groupes d'éléments du graphique.

**Fonctionnalités** :
- Référence à l'application PixiJS
- Stockage de l'observation courante
- Méthode `clear()` pour nettoyer tous les graphiques enfants
- Méthode `init()` pour l'initialisation (peut être surchargée)
- Méthode abstraite `draw()` à implémenter par les classes filles

**Classes filles** : `YAxis`, `xAxis`, `DataArea`

### BaseGraphic

Classe étendant `Graphics` de PixiJS pour ajouter des fonctionnalités personnalisées.

**Fonctionnalités** :
- Suivi de la position du "stylo" graphique (`_pen`)
- Méthode `dashedLineTo()` pour dessiner des lignes en pointillés
- Surcharge de `moveTo()` et `lineTo()` pour mettre à jour la position du stylo

**Lignes pointillés** :
- Pattern par défaut : `[10, 5]` (10px dessinés, 5px d'espace)
- Calcule automatiquement les segments selon le pattern
- Alternance entre dessin et espacement

## Performance

### Optimisations

- **Rendu WebGL** : Utilisation de WebGL pour le rendu accéléré par le GPU
- **Containers** : Organisation hiérarchique pour un rendu efficace (stage → plot → axes/dataArea)
- **Graphiques séparés** : Chaque catégorie a son propre graphique pour faciliter le nettoyage
- **Calculs optimisés** : Les positions sont calculées une seule fois et mises en cache
- **Rectangles par lots** : les frises et les arrière-plans regroupent leurs rectangles pleins par couleur (`safeRectBatch`), un seul remplissage par couleur au lieu d'un par état

### Mesures de référence

Mesuré le 22 décembre 2026 dans Chromium, sur le moteur réel et des chroniques synthétiques en mode calendrier (6 catégories : trait, deux frises, arrière-plan, points, traits verticaux), canevas de 1500 × 750, processeur Intel Core Ultra 7 155H et GPU intégré. Machine chargée par d'autres tâches : trois passes alternées, meilleure médiane retenue. « Avant » est le commit 4f7fe56, « après » l'axe adaptatif et les mémoïsations du dessin.

| Relevés | Premier dessin (ms) | Glissement de la réglette, fenêtre de 10 % : travail par image, avant → après (ms) | Poignée tirée sur toute la chronique : avant → après (ms) |
|---|---|---|---|
| 1 000 | 3 à 4 | 1,7 → 1,5 | 2,0 → 1,9 |
| 5 000 | 18 à 19 | 2,7 → 2,3 | 7,4 → 6,0 |
| 20 000 | 81 | 9,7 → 6,3 | 37 → 31 |
| 50 000 | 210 | 25 → 18 | 107 → 89 |

Une image tient en 16,7 ms jusqu'à 20 000 relevés quand la fenêtre glisse, et jusqu'à 5 000 quand elle s'élargit à toute la chronique. Au-delà, le glissement reste juste mais saccade (un dessin complet par image, le dernier demandé gagne). Le calcul des graduations pèse moins de 0,3 ms par image. Le temps part dans le parcours de tous les relevés par chaque couche, même hors de la plage visible, et dans la tessellation PixiJS : une découpe par recherche dans les relevés triés et un niveau de détail sous le pixel sont les deux gains restants.

Le 23 décembre 2026, le regroupement des rectangles par couleur a été mesuré de la même façon (trois passes alternées, machine très chargée, donc à lire en rapport plus qu'en valeur) : sur 20 000 relevés, le glissement passe de 24 à 14 ms par image et la poignée tirée sur toute la chronique de 80 à 59 ms ; le premier dessin d'un protocole de 30 catégories passe de 266 à 137 ms. L'image produite est identique au pixel près.

### Gestion de la mémoire

```typescript
public destroy() {
  // Nettoyage de tous les composants
  this.yAxis.clear();
  this.xAxis.clear();
  this.dataArea.clear();
  
  // Destruction de l'application PixiJS
  // Cela libère automatiquement toutes les ressources WebGL
  this.app.destroy();
}
```

**Bonnes pratiques** :
- Toujours appeler `destroy()` lors du démontage du composant
- Utiliser `clear()` pour redessiner sans recréer les objets
- Les conteneurs PixiJS gèrent automatiquement la libération des ressources enfants

## Interactions

### Lignes de référence (implémenté)

Lors du mouvement de la souris dans la zone de données :
- **Ligne verticale** : Depuis le curseur jusqu'à l'axe X (aide à lire la date/heure ou la durée selon le mode)
  - En mode chronomètre : affiche la durée depuis t0
  - En mode calendrier : affiche la date/heure
- **Ligne horizontale** : Depuis le curseur jusqu'à l'axe Y (aide à lire l'observable)
- Les lignes disparaissent lorsque la souris quitte la zone

### Zoom et pan (implémenté — caméra)

Disponible en mode interactif :
- **Molette** : zoom centré sous le curseur (`viewport.scale`, 0.1×–5×)
- **Clic-glisser / touch** : pan (`viewport.x/y`)
- **Pinch** : zoom tactile
- **Boutons UI** : zoom in / out / reset (fit)

Ce n’est **pas** un zoom données (pas de recalcul de `pixelsPerMsec` ni des graduations) : celui-ci passe par la [plage de temps visible](#plage-de-temps-visible). Voir la section [Zoom, pan et contrat de rendu](#zoom-pan-et-contrat-de-rendu).

Déjà livré (contrat solidifié) :
- Labels d’axes en screen-space (`AxisLabelOverlay`) — taille fixe, hors scale anisotrope du viewport
- Ticks / traits / séries restent dans le viewport (scalent avec la caméra)

### Sélection (futur)

Possibilités d'extension :
- Clic sur un reading pour le sélectionner
- Surbrillance des readings sélectionnés (changer la couleur des segments)
- Affichage des détails au survol (tooltip avec informations du reading)
- Sélection multiple avec Ctrl/Cmd

## Personnalisation

### Styles

Les styles peuvent être personnalisés :
- Couleurs des axes
- Couleurs des readings par type
- Taille des marqueurs
- Police et taille des labels
- Overlay des pauses (`maskPauses`, défaut `false` = overlay visible ; voir [docs/pauses.md](pauses.md))

### Options de rendu du graphe

```typescript
import { DEFAULT_GRAPH_RENDER_OPTIONS } from '@actograph/graph';

// maskPauses : false par défaut — overlay visible sur les intervalles de pause
const renderOptions = {
  ...DEFAULT_GRAPH_RENDER_OPTIONS,
  maskPauses: true, // true pour masquer l'overlay (segments seuls, toujours continus)
};

pixiApp.setGraphRenderOptions(renderOptions);
```

Il n’y a plus de toggle UI « Masquer les pauses » ; l’option reste disponible programmatiquement.

### Configuration (couleurs)

```typescript
const config = {
  axisColor: 0x000000,
  gridColor: 0xcccccc,
  readingColors: {
    [ReadingTypeEnum.START]: 0x00ff00,
    [ReadingTypeEnum.STOP]: 0xff0000,
    [ReadingTypeEnum.DATA]: 0x0000ff,
  },
  // ...
};
```

## Dépannage

### Axes qui disparaissent au premier survol après Observation → Graphe

**Séquence** : Graphe OK → Observation (démontage) → retour Graphe (affichage normal) → placer le curseur → axes/labels disparaissent.

**Cause** : après remount, un 2e full draw (resize/watch) clear les axes ; un `app.render()` partiel (hover) pouvait révéler la scène vidée. Un hover qui relançait un build (`renderGate`) aggravait la course.

**Correctifs** : `autoStart: false`, cancel pending hover en début de draw, render final obligatoire, `requestRender` affichage-only (jamais de build), garde `DirtyRegistry.midDraw` côté hover. Voir aussi le moteur v2 (`docs/graph-engine-v2.md`).

### Axes absents dès le rechargement (sans bouger la souris)

**Séquence** : quitter Graphe (Pixi détruit) → revenir → le canvas s’affiche sans axes, avant tout survol.

**Cause** : `paint('init')` présente une scène vide, puis un `renderer.resize` (layout / splitter) reflète cette scène vide, ou présente des labels Text dont les textures GPU viennent d’être invalidées.

**Correctifs** : pas de present resize tant que `hasCommittedWorld` est faux (le premier `executeDrawBody` applique le resize, construit, puis un seul present). Après un monde committed, le present resize recrée les labels (`syncAxisLabelOverlay`) avant `app.render()`.

### Canvas non affiché

Si le canvas n'apparaît pas :

1. Vérifiez que le canvas est bien monté dans le DOM
2. Vérifiez que la référence au canvas est correcte
3. Vérifiez les dimensions du conteneur parent
4. Consultez la console pour les erreurs PixiJS

### Erreur "Cannot read properties of null (reading 'parentElement')"

Si vous rencontrez cette erreur lors du changement d'onglet ou du démontage du composant :

**Cause** : Le `ResizeObserver` continue d'observer après le démontage du composant.

**Solution** : Le composant `DCanvas` nettoie automatiquement le `ResizeObserver` dans `onBeforeUnmount`. Si l'erreur persiste, vérifiez que :
- Le composant utilise bien `DCanvas` et non un canvas HTML directement
- La version de `DCanvas` inclut le nettoyage du `ResizeObserver`
- Aucun autre code ne crée de `ResizeObserver` sans le nettoyer

### Données non affichées

Si les données ne s'affichent pas :

1. Vérifiez que l'observation contient des readings
2. Vérifiez que le protocole contient des observables
3. Vérifiez que les dates des readings sont valides
4. Vérifiez les logs de la console

### Problèmes de performance

Si le rendu est lent :

1. Réduisez le nombre de readings affichés
2. Réduisez le nombre d'observables
3. Vérifiez que WebGL est activé
4. Optimisez les calculs de position

### Erreurs PixiJS

Si vous recevez des erreurs PixiJS :

1. Vérifiez que WebGL est supporté par le navigateur
2. Vérifiez la version de PixiJS
3. Consultez la documentation PixiJS
4. Vérifiez les logs détaillés
