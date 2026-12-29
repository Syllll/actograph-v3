# Moteur de graphe v2 — architecture et plan

Branche d’origine : `feat/graph-engine-v2`  
Solidification affichage : `fix/graph-solid-render-contract`  
Statut : **phases 1–4 livrées** + **contrat de rendu solidifié** (hors slider / annotations / highlight)  
Stack : **PixiJS v8** (conservé)

## Statut d’implémentation (branche)

Livré dans le code :

- [x] `RenderScheduler`, `BaseLayer`, types engine, `DirtyRegistry`
- [x] `axesGraphicsDirty` **supprimé** (remplacé par `DirtyRegistry` / `midDraw`)
- [x] `PatternTextureStore` par instance + bind dans `PixiApp`
- [x] `GraphEngine` + `GraphContext` réel + layers world (Background, Series, Frieze, Pause, Axis)
- [x] `DataArea` réduit à état + hit area (~378 lignes)
- [x] `HoverLayer` dans `overlayRoot` (screen-space, hors viewport)
- [x] `CategoryGraphicsStore` par layer + `destroy()` graphics orphelins
- [x] Purge orphelins dans `setData` (y compris sans readings)
- [x] `destroy` : clear sprites → `evict` store → unbind ; `hoverLayer.destroy()`
- [x] Deadlock draw/scheduler corrigé (`ignoreStale` + anti-réentrance)
- [x] `patternStore.release` à la destruction des TilingSprites
- [x] `ExportPipeline` via `renderer.extract.base64` + `preserveDrawingBuffer: false`
- [x] Double buffer front/back sur `SeriesLayer` et `BackgroundLayer` (full `prepareWorld`)
- [x] Invariant `prepareWorld` : **axes avant bornes** (`axisLayer.prepare` puis `getAxisBounds`) — corrige le graphe vide au premier paint (`4de0b38`)
- [x] **Safe geometry** : `utils/safe-graphics.utils.ts` (refuse NaN/Infinity avant WebGL) sur séries / fond / frise / pause / axes / hover
- [x] **Réalité temporelle** : plus de `minVisibleSegmentPx` (timestamps égaux → même X, verticale pure ; pas de LOD)
- [x] **Zoom anisotrope** : `anchorZoomTranslation` (molette / pinch / zoomIn / zoomOut)
- [x] **`AxisLabelOverlay`** screen-space (comme Hover) : fin du contre-scale Text dans le viewport ; anti-collision labels X (`selectNonOverlappingLabels`) ; ticks restent en world space
- [x] **Erreurs de draw** : `lastDrawErrors` + event `drawErrors` + `retryDraw()` ; bandeau UI graphe desktop et mobile ; clear overlay si draw échoue
- [x] **Plage de temps visible** : `PixiApp.setTimeRange`, découpe des couches à la plage, réglette Vue (voir « Plage de temps visible (double curseur), livrée »)

Dettes acceptées (non bloquantes) :

- [ ] Invalidation fine : `prepareWorld` peint encore tous les world layers (DirtyRegistry prêt, routing partiel à affiner)
- [ ] Double buffer `AxisLayer` / `FriezeLayer` / `PauseOverlayLayer` non fait (gate `midDraw` suffit comme boundary atomique)
- [ ] Export resize temporaire encore utilisé pour la hauteur interactive (capture via extract, plus via `app.canvas.toDataURL`)
- [ ] EventBus typé inter-layers minimal (communication via `GraphContext` pour l’instant)
- [ ] Anti-collision X : emprise horizontale approximative (labels 45°)

`PixiApp` reste l’API publique (façade) pour front et mobile.

Hors scope (point 5) : annotations libres, highlight segment/point. Le double slider, d'abord hors scope, est livré.

---

## Objectifs

- Moteur **solide**, structure claire, testable.
- Mises à jour **dynamiques sans temps mort** (pas d’écran blanc / axes vides pendant un redraw).
- **Layers** indépendants qui communiquent via un contexte + bus d’événements typé.
- Couche annotations souris (crosshair) dès maintenant ; surbrillance segment/point plus tard.
- Extensible plus tard (dessins, texte, double slider temporel) **sans** retoucher le cœur.
- API Vue / mobile inchangée au démarrage (`PixiApp` reste une façade).

## Non-objectifs (cette branche / phases 1–4)

- Surbrillance au survol d’un segment / point.
- Double slider / range zoom temporel : prévu hors des phases 1 à 4, il a été livré ensuite (voir « Plage de temps visible » plus bas).
- Annotation libre (dessin / texte utilisateur).
- Brush / curseurs sur le canvas.
- Changement de librairie de rendu.

**Focus actuel :** solidifier le moteur (layers, scheduler, ownership GPU, updates sans flash). Rien d’autre.

---

## Diagnostic (pourquoi restructurer)

Les bugs récurrents (fond invisible, flicker au hover, `instanceCount`, export faux) partagent la même cause structurelle :

| Symptôme | Cause |
|---|---|
| Axes / fond qui « disparaissent » | `clear` puis rebuild sur la même scène visible + `preserveDrawingBuffer` |
| Hover instable | full draw vs `app.render()` partiel + `axesGraphicsDirty` global |
| `instanceCount` | cache textures motifs **singleton module** + destroy croisé |
| Orphelins après switch chronique | `setData` ne purge pas graphics / tiling sprites |
| Z-order magique | `addChildAt(0)`, `ensureCursorUiOnTop` (`count - 4`) |

`DataArea` + `PixiApp` concentrent trop de responsabilités (données, axes, séries, hover, hit-test, export, WebGL lifecycle).

---

## Architecture cible

### Modules

```
packages/graph/src/
  engine/
    GraphEngine.ts           # orchestrateur (cœur)
    GraphContext.ts          # état partagé read-only pour les layers
    RenderScheduler.ts       # 1 rAF, coalescence, generation
    ViewportController.ts    # pan / zoom caméra / axisStretch
    ExportPipeline.ts        # export offscreen (RenderTexture)
    ContextLifecycle.ts      # WebGL loss/restore, resume
  layers/
    Layer.ts                 # contrat commun
    BackgroundLayer.ts
    SeriesLayer.ts
    FriezeLayer.ts
    PauseOverlayLayer.ts
    AxisLayer.ts
    HoverLayer.ts            # annotations souris (crosshair)
    AnnotationLayer.ts       # HORS SCOPE — placeholder futur seulement
  # time-range / double slider : HORS SCOPE (ne pas créer de modules)
  gpu/
    PatternTextureStore.ts   # cache motifs PAR instance d’engine
  layout/
    LayoutEngine.ts          # géométrie pure (testable)
    ViewportMath.ts          # extrait de viewport.utils
  pixi-app/
    index.ts                 # façade / adapter = API publique actuelle
```

### Hiérarchie Pixi

```
app.stage
├─ viewport                 # transform = pan / zoom caméra
│   └─ plot
│       ├─ worldRoot        # contenu « données » (scalé avec la caméra)
│       │   ├─ BackgroundLayer
│       │   ├─ SeriesLayer
│       │   ├─ FriezeLayer
│       │   └─ PauseOverlayLayer
│       └─ AxisLayer        # ticks + lignes (world space)
└─ overlayRoot              # HORS viewport (screen-space)
    ├─ AxisLabelOverlay     # labels d'axes (taille fixe écran)
    └─ HoverLayer           # crosshair + label temps
```

Point clé : **labels d'axes et hover hors du viewport** (screen-space).  
(Les overlays futurs type annotation / UI temporelle ne sont **pas** dans le périmètre de renforcement.)

### Flux data → layout → paint

```
setData / setPrefs / resize / hover
        │
        ▼
 GraphContext (snapshot depuis DataArea + axes)
        │
        ▼
 RenderScheduler (1 rAF) → executeDrawBody
   GraphEngine.prepareWorld():
     1. axisLayer.prepare()     # OBLIGATOIRE en premier (pose axisStart/End)
     2. getAxisBounds()         # sinon null → graphe vide
     3. background / frieze / series / pause.prepare()
     4. commit() double buffer (Series, Background)
   app.render()                 # 1 seul commit GPU
```

**Piège** : ne jamais lire `getAxisBounds()` avant `yAxis.draw()` / `xAxis.draw()`.  
`axisStart` n’existe qu’après le draw des axes ; un early-return laisse une scène blanche permanente.

### Contrat `Layer`

```ts
type DirtyFlag = 'none' | 'layout' | 'data' | 'style' | 'viewport' | 'full';

interface Layer {
  readonly id: string;
  readonly container: Container;
  invalidate(flag: DirtyFlag, scope?: { categoryId?: string }): void;
  isDirty(): boolean;
  prepare(ctx: GraphContext): void;  // jamais app.render()
  // commit optionnel si double-buffer (swap front/back)
}
```

Exemples d’invalidation :

| Action | Layers dirty |
|---|---|
| `setData` | Background, Series, Frieze, Pause, Axis (`data` / `layout`) |
| `redrawCategory(id)` | Series ou Background (scope catégorie) |
| prefs couleur | Series/Background style, scope catégorie |
| pan / zoom caméra | Viewport transform seulement → 1 render, **pas** de rebuild géométrie |
| pointer move | HoverLayer seulement |

### Communication inter-layers

- **GraphContext** : lecture seule (layout, viewport, prefs, observation, `patternStore`).
- **EventBus typé** (pas d’EventEmitter générique) :
  - `viewport:changed`
  - `layout:ready`
  - (plus tard seulement) `timeRange:changed`, `pointer:hover`

Les layers **ne se référencent pas** entre eux (fin du couplage `DataArea → xAxis`).

### Ownership GPU

- `PatternTextureStore` **par** `GraphEngine` (plus de singleton module).
- `acquire` / `release` (refcount) ; `evict()` uniquement à `destroy` ou context loss.
- Chaque layer possède ses Graphics / TilingSprites et les purge dans `prepare('data')`.

### Zero dead-time

1. **Ne jamais clear-then-blank** sur la scène visible.  
   Double buffer `front` / `back` sur les layers lourds (Series, Background, Axis) : l’ancien reste affiché jusqu’au swap.
2. **Generation counter** dans le scheduler : un `setData` plus récent invalide un `prepare` en cours (descend depuis `use-graph.redrawGeneration`).
3. **Un seul point de `app.render()`** : le scheduler. Hover / pan / redrawCategory demandent une frame, ne peignent pas en freestyle.
4. **Export offscreen** (`renderer.extract` sur `app.stage`) : le canvas interactif n’est pas lu via `toDataURL`. `preserveDrawingBuffer: false`.

---

## Outils du graphe

Ajuster et Annoter s'ajoutent au moteur sans toucher au rendu des données. Règles d'usage : [ajuster et annoter](features/ajuster-annoter-graphe.md).

### Contrôleur et outils

- `interaction/ToolController.ts` voit les pointeurs avant le déplacement du graphe. Un outil (`GraphTool`) prend le geste tout de suite (souris sur une cible) ou plus tard (`takeGesture`, après l'appui maintenu) ; les deux chemins de déplacement (Pointer et Touch Events) sont alors neutralisés jusqu'au relâchement. Pendant l'appui, `holdGesture` immobilise le graphe. Second doigt, Échap ou perte du pointeur annulent. En `view`, le contrôleur ne suit rien : le comportement d'origine est inchangé.
- Outils : `adjust/AdjustTool.ts`, `annotations/AnnotateTool.ts`. Leur geste commun, de l'appui au relâchement, est `interaction/GrabGesture.ts`. Modules purs : `hold-to-grab.ts`, `grab-zones.ts` (deux zones offertes ne se touchent jamais). Réglages : `interaction/constants.ts`. `interaction/GraphToolset.ts` crée et réunit calques et outils pour `PixiApp`. Retour visuel de l'appui : `hold-feedback.ts`, `hold-ring.ts`.
- `annotations/annotation-tooltips.ts` ouvre les infobulles dans Consulter et Ajuster.

### Calques écran

Dans `overlayRoot`, de bas en haut : tracé d'origine (`ghost/`), libellés de frise et d'axes, annotations, calque des outils (poignées, aperçu), survol. Un calque se refait à `sync()` après un dessin de scène et à `syncPositions()` à chaque reprojection. Pendant un glisser, seul l'aperçu est redessiné : ni `setData` ni `draw`. Il reste affiché jusqu'au dessin qui suit l'écriture (`clearAdjustPreview`, ou `setAnnotations` pour une annotation). À l'export, les calques d'outil et le tracé d'origine sont masqués ; les annotations sont incluses sauf `annotations: false`, infobulles en bulles.

### Hôte

`GraphToolHost` (`interaction/types.ts`, construit par `graph-tool-host.ts`) est tout ce que les outils voient du graphe, en pixels écran : lignes et zone du tracé (`getRowAnchor`, `getPlotRows`, `getPlotRect`), révision des positions (`getRevision`), conversions temps ↔ abscisse, couleurs, rendu à la demande, prise et maintien du geste, émission d'événements.

### API et événements de `PixiApp`

`setTool(tool, { annotationKind, annotationStyle })`, `getTool()`, `setAdjustTargets`, `setAdjustOptions`, `clearAdjustPreview`, `setAnnotations(items, { visible, interactive })`, `setAnnotationsVisible`, `highlightAnnotation(id)`, `setGhostReadings`, et l'option `annotations` de `exportAsImage` et `exportAsSvg`. Les réglages valent avant `init()` et survivent à `setData`.

| Événement | Contenu |
|---|---|
| `adjustTap` | cible touchée (segment, marque, ligne, point désactivé), position |
| `adjustDrop` | `move-mark`, `move-segment` ou `change-observable` |
| `adjustDensity` | nombre de cibles désactivées et offertes |
| `annotationTap` | `id`, position |
| `annotationCreate` | sorte, instant(s), ligne ou hauteur relative, décalage vertical d'une flèche, position |
| `annotationChange` | `id`, champs déplacés |

Le moteur importe les types de `@actograph/core`, pas les règles d'édition.

---

## Hors scope — rappel futur (ne pas implémenter)

Ces idées guident juste l’extensibilité du design ; **aucune story / aucun module** pour elles dans les phases 1–4 :

- ~~Double slider temporel~~ : livré, voir « Plage de temps visible » ci-dessous.
- AnnotationLayer (dessins / texte).
- Surbrillance segment / point au hover.

Le renforcement se limite à : layers actuels, scheduler, ownership GPU, updates sans flash, façade `PixiApp` stable.

---

## Plan d’action (phases)

### Phase 0 — Branche + doc (cette PR de design)

- [x] Branche `feat/graph-engine-v2`
- [x] Doc d’architecture (`docs/graph-engine-v2.md`)
- [ ] Validation produit / technique avant code massif

### Phase 1 — Extraction layers + GraphContext + scheduler

**But :** même API `PixiApp`, intérieur en couches. Supprimer `axesGraphicsDirty` et le z-order magique.

1. Introduire `GraphEngine`, `GraphContext`, `RenderScheduler`, `Layer`.
2. Extraire `HoverLayer` **hors viewport**.
3. Extraire `PauseOverlayLayer`, puis Background / Series / Frieze.
4. Extraire `AxisLayer`.
5. `PixiApp` = façade mince vers `GraphEngine`.
6. Purge orphelins dans `prepare('data')` (bug actuel Background→Normal / catégories disparues).

**Done quand :**
- Tests graph existants verts.
- Plus de `ensureCursorUiOnTop` / `count - 4`.
- Plus de `axesGraphicsDirty`.
- Switch chronique + hover + resume desktop/mobile OK visuellement.

**Risque :** conversions hover screen-space ; garder le chemin mobile non-interactif (resize hauteur).

### Phase 2 — GPU ownership

- `PatternTextureStore` par engine.
- Fin du singleton `textureCache`.
- Context loss → `store.invalidateAll()` + invalidate full layers.

**Done quand :** remount / deux engines / restore WebGL sans `instanceCount`.

### Phase 3 — Zero dead-time + export propre

- Double buffer sur layers critiques (`SeriesLayer`, `BackgroundLayer`).
- `ExportPipeline` via `renderer.extract.base64` **avant** de couper `preserveDrawingBuffer`.
- `preserveDrawingBuffer: false`.

**Done quand :** pendant un gros `setData`, l’ancien graphe reste visible ; export ne bloque pas le hover.

**Ordre strict :** export offscreen → puis couper `preserveDrawingBuffer`.

### Phase 4 — Robustesse setData / protocoles

- Tests explicites : catégorie supprimée, switch display mode, protocole différent.
- Snapshot scène (pas de sprites orphelins).

### Phase 5 — reportée (hors renforcement)

Annotation libre et highlight hover : **pas dans cette branche**. Le double slider temporel a été livré à part, sans toucher au cœur (voir ci-dessous).  
À traiter seulement quand le moteur phases 1–4 est stable en prod.

---

## Plage de temps visible (double curseur), livrée

Le double curseur, longtemps gardé hors périmètre, a été ajouté par la branche `feat/parcours-zoom-temporel` sans modifier le scheduler ni l'ownership GPU :

- `PixiApp.setTimeRange(range)` borne l'axe X (`xAxis.setVisibleTimeRange`) et déclenche un dessin complet ; une plage nulle ou couvrant toutes les données vaut l'absence de plage, et les graduations historiques restent identiques dans ce cas.
- Les couches (`SeriesLayer`, `FriezeLayer`, `BackgroundLayer`, `VerticalLineLayer`) découpent leur géométrie à la plage visible (`visible-x-bounds.utils.ts`, `time-range.utils.ts`) ; le clip du monde (`computeWorldClipRect`) masque le reste.
- Pendant un export « chronique entière », la plage est suspendue (`setTimeRangeSuspended`) puis rétablie, même en cas d'erreur.
- La loupe (molette, pan) reste une caméra posée sur la plage : elle ne change pas les graduations.
- Côté Vue, `TimeRangeSlider.vue` pilote la plage et l'enregistre dans `observation.meta.graphTimeRange`. Le mini-graphe ne l'applique pas.

## Stratégie de livraison

- **Pas de big-bang** : un layer (ou un contrat) par tranche.
- Façade `PixiApp` jusqu’à fin phase 2 minimum → `use-graph.ts` / mobile intacts.
- Checkpoints :
  - après phase 1 (contrat `Layer` / `GraphContext` figé) ;
  - avant phase 3 (décision `preserveDrawingBuffer`).

## Pièges à éviter

1. Hover sous le viewport (réintroduit toLocal / contre-scale).
2. `app.render()` hors scheduler.
3. Garder le cache motifs global.
4. Couper `preserveDrawingBuffer` avant l’export offscreen.
5. References croisées layers (recréer le couplage DataArea).
6. Ticker Pixi en continu (`autoStart` reste `false`).
7. Oublier le mode non-interactif mobile (hauteur scroll).

## Critères de succès globaux

- Updates dynamiques sans flash blanc / axes vides.
- Hover fluide pendant pan / prefs / switch catégorie.
- Extensibilité : un jour, ajouter un contrôle UI ou un overlay sans patcher DataArea.
- Fin des plantages texture / `instanceCount` liés au cache partagé.
- Export fidèle à la scène logique, pas à un framebuffer stale.

---

## Décision

**Continuer en phase 1** après validation : renforcer uniquement le graphe.  
Pas de rewrite hors Pixi. Pas de slider, brush, highlight ni annotations dans cette livraison.
