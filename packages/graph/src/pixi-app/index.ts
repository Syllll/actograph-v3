import { Application, Container, EventEmitter, Graphics } from 'pixi.js';
import { xAxis } from './axis/x-axis';
import { YAxis } from './axis/y-axis';
import { DataArea } from './data-area';
import type {
  IObservation,
  IProtocol,
  IGraphPreferences,
  IProtocolItem,
  IPeriod,
  IReading,
  ResolvedAnnotation,
} from '@actograph/core';
import {
  BackgroundPatternEnum,
  ProtocolItemActionEnum,
  filterReadingsForGraphDisplay,
  resolveGraphColor,
} from '@actograph/core';
import { PIXI_DESTROY_OWNED } from '../utils/display-object.utils';
import { buildOpenStateEndReading } from '../utils/continuous-segments.utils';
import { getGraphPausePeriods } from '../utils/pause-periods.utils';
import { getObservableGraphPreferences, hydrateProtocolItemsFromStringIfNeeded } from '../utils/protocol.utils';
import { bindPatternTextureStore, unbindPatternTextureStore } from '../lib/pattern-textures';
import { PatternTextureStore } from '../gpu/PatternTextureStore';
import { RenderScheduler } from '../engine/RenderScheduler';
import { DirtyRegistry } from '../engine/DirtyRegistry';
import { GraphEngine } from '../engine/GraphEngine';
import type { DrawError } from '../engine/types';
import { toDrawErrorMessage } from '../engine/types';
import {
  ExportPipeline,
  type GraphImageExportOptions,
  type GraphSvgExportOptions,
  type PrepareExportScene,
} from '../engine/ExportPipeline';
import type { GraphTimeRangeInput } from '../utils/time-range.utils';
import type { GraphRowLayout } from '../types/row-layout';
import { exportSvgScene } from '../engine/svg-scene-exporter';
import type { SvgDocument } from '../utils/svg-document';
import { HoverLayer } from '../layers/HoverLayer';
import { AxisLabelOverlay } from '../layers/AxisLabelOverlay';
import { FriezeLabelOverlay } from '../layers/FriezeLabelOverlay';
import { collectFriezeLabelCandidates } from '../utils/frieze-label-layout.utils';
import {
  collectVerticalLineLabelCandidates,
  hitTestVerticalLines,
  verticalLineReadingById,
  type VerticalLineHit,
} from '../utils/vertical-line.utils';
import { clampAxisLabelViewport, fitAxisLabelViewport } from '../utils/axis-label-viewport.utils';
import { computePlotBoundsInOverlay } from '../utils/hover-bounds.utils';
import {
  clampViewport,
  computeFitViewport,
  isDegenerateCanvasSize,
  preserveViewportOnResize,
  anchorZoomTranslation,
  type VerticalAlign,
  type ViewportState,
  type WorldBounds,
} from '../utils/viewport.utils';
import {
  DEFAULT_GRAPH_RENDER_OPTIONS,
  hasGraphRenderOptionsChanged,
  normalizeAxisFontSize,
  normalizeGraphRenderOptions,
  isTimeFormatOnlyChange,
  type IGraphRenderOptions,
} from '../types/graph-render-options';
import {
  GRAPH_CANVAS_CURSOR_IDLE,
  GRAPH_CANVAS_CURSOR_PANNING,
  GRAPH_CANVAS_CURSOR_PLOT_ACTION,
} from '../utils/graph-cursor.constants';
import { PlotClickTracker } from '../utils/plot-click.utils';
import { hitTestPlot, type PlotClickPointer, type PlotHit } from '../utils/plot-hit-test.utils';
import {
  canPaintPartial,
  canPaintResizePresent,
  isAuthoritativePaintReason,
  type PaintReason,
  type ScenePaintState,
} from '../utils/scene-paint.utils';
import { ToolController } from '../interaction/ToolController';
import type {
  AdjustOptions,
  AdjustScreenTarget,
  AdjustTargets,
  AnnotationToolKind,
  GraphToolHost,
  GraphToolId,
  RowAnchor,
  ScreenRect,
  SeriesStyle,
} from '../interaction/types';
import { AdjustTool } from '../adjust/AdjustTool';
import { AnnotateTool } from '../annotations/AnnotateTool';
import { AnnotationOverlay } from '../annotations/AnnotationOverlay';
import { AnnotationTooltips } from '../annotations/annotation-tooltips';
import { GhostOverlay } from '../ghost/GhostOverlay';
import { computeRowAnchor } from './row-anchor';

interface IPixiAppInitOptions {
  view: HTMLCanvasElement;
  interactive?: boolean;
  reserveAxisLabelSpace?: boolean;
}

/**
 * Classe principale gérant l'application PixiJS pour le graphique d'activité.
 * 
 * ⚠️ NOTES IMPORTANTES POUR L'INTÉGRATION :
 * 
 * 1. DIMENSIONS DU CANVAS :
 *    Le canvas DOIT avoir des dimensions valides (width > 0, height > 0) AVANT
 *    d'appeler init(). PixiApp lit les dimensions via getBoundingClientRect().
 * 
 * 2. PAS DE resizeTo :
 *    On n'utilise PAS l'option 'resizeTo' de PixiJS car elle peut entrer en
 *    conflit avec la gestion manuelle des dimensions dans DCanvas/mobile.
 *    Les dimensions sont fixées à l'initialisation.
 * 
 * 3. NE PAS MODIFIER canvas.width/height APRÈS init() :
 *    Modifier les attributs width/height du canvas EFFACE son contenu.
 *    C'est le comportement standard HTML5 Canvas.
 * 
 * 4. ORDRE D'INITIALISATION :
 *    a) Le canvas a ses dimensions CSS et bitmap définies par DCanvas
 *    b) PixiApp.init() est appelé avec le canvas
 *    c) PixiApp lit les dimensions et initialise le renderer
 *    d) setData() puis draw() pour afficher le graphique
 * 
 * @see mobile/src/components/app/canvas/DCanvas.vue
 * @see mobile/src/pages/graph/Index.vue
 */
/** Vide que le monde garde sous l'axe X, à compter dans la place des libellés (px écran, au pire). */
const WORLD_SPACE_BELOW_AXIS_PX = 12;

/** Fond du graphe, repris par les calques d'outil qui masquent une partie du tracé. */
const GRAPH_BACKGROUND_COLOR = 'white';

/** Calques et outils créés par `init()`. */
interface GraphTools {
  controller: ToolController;
  adjust: AdjustTool;
  annotate: AnnotateTool;
  annotations: AnnotationOverlay;
  /** Infobulles dans Consulter et Ajuster. */
  tooltips: AnnotationTooltips;
  ghost: GhostOverlay;
  /**
   * Emplacements des deux calques dans `overlayRoot` : un export les masque
   * sans toucher à la visibilité que les calques règlent eux-mêmes.
   */
  annotationSlot: Container;
  ghostSlot: Container;
  /** Conteneur des outils, entre les annotations et le survol (`GraphToolHost.overlayRoot`). */
  layer: Container;
}

/** Ce que l'écran a demandé : gardé avant `init()`, appliqué dès que les outils existent. */
interface GraphToolRequests {
  tool: GraphToolId;
  annotationKind: AnnotationToolKind;
  adjustTargets: AdjustTargets | null;
  adjustOptions: AdjustOptions;
  annotations: ResolvedAnnotation[];
  annotationsVisible: boolean;
  annotationsInteractive: boolean;
  ghostReadings: IReading[] | null;
}

export class PixiApp {
  private app: Application;
  private viewport!: Container;
  private overlayRoot!: Container;
  private reserveAxisLabelSpace = false;
  private selectedReadingTime: number | null = null;
  private selectedReadingMarker: Graphics | null = null;
  private plot!: Container;
  private xAxis!: xAxis;
  private yAxis!: YAxis;
  private dataArea!: DataArea;
  private graphEngine!: GraphEngine;
  private exportPipeline!: ExportPipeline;
  private hoverLayer!: HoverLayer;
  private axisLabelOverlay!: AxisLabelOverlay;
  /** Étiquettes des frises (option `graphFriezeLabels`, désactivée par défaut). */
  private friezeLabelOverlay!: FriezeLabelOverlay;
  private protocol: IProtocol | null = null;
  private isInteractive = true;
  private baseCanvasHeight = 0;
  private teardownContextHandlers: (() => void) | null = null;
  /**
   * True only once `init()` a fini de créer le renderer PixiJS.
   * En v8, `app.canvas` lit `renderer.canvas` : y accéder avant init (ou après
   * destroy) lève "Cannot read properties of undefined (reading 'canvas')".
   */
  private isInitialized = false;
  /** Canvas passé à init(); évite d'accéder à app.canvas après destroy. */
  private viewCanvas: HTMLCanvasElement | null = null;
  private isDestroyed = false;
  private applicationDestroyed = false;
  private sceneTornDown = false;
  private worldBounds: WorldBounds = { width: 1, height: 1 };
  private fitViewport: ViewportState = { scaleX: 1, scaleY: 1, x: 0, y: 0 };
  private needsInitialFit = false;
  /** True until the first post-mount layout settle fit completes (interactive only). */
  private layoutFitPending = false;
  private pausePeriods: IPeriod[] = [];
  private graphRenderOptions: IGraphRenderOptions = { ...DEFAULT_GRAPH_RENDER_OPTIONS };
  private exportInProgress = false;
  private exportQueue: Promise<unknown> = Promise.resolve();
  private patternStore = new PatternTextureStore();
  private renderScheduler = new RenderScheduler();
  private drawFrameScheduled = false;
  private drawResolvers: Array<{
    resolve: () => void;
    reject: (reason?: unknown) => void;
  }> = [];
  private drawInProgress = false;
  /**
   * Serializes executeDrawBody. Must never await exportQueue while a caller is
   * already on this chain (deadlock with export). External draw() waits for
   * export OFF-chain, then enqueues the body.
   */
  private drawChain: Promise<void> = Promise.resolve();
  private lastObservation: IObservation | null = null;
  private wasDegenerateCanvas = false;
  /** When true, executeDraw clears pattern textures after detaching sprites. */
  private needsPatternTextureRefresh = false;
  /**
   * After WebGL context loss, cached pattern textures hold dead GPU resources
   * even if no sprites remain on stage; force a full cache clear on next draw.
   */
  private forcePatternTextureClear = false;
  /**
   * Per-layer dirty/midDraw state. midDraw is true while a full draw has
   * started rebuilding and has not yet flushed a successful present.
   * requestRender must not present (and never rebuild) while any layer is
   * midDraw.
   */
  private dirtyRegistry = new DirtyRegistry();
  private contextRestoring = false;
  private contextRestoreOuterRafId: number | null = null;
  private contextRestoreInnerRafId: number | null = null;
  private viewportPaintRafId: number | null = null;
  /** Émission `layout` en attente (une par image d'animation). */
  private layoutEmitRafId: number | null = null;
  private pendingViewportLabelRefresh = false;
  /**
   * Resize observed while executeDrawBody was mutating. Applied at the start
   * of the next draw (or in `finally` if it arrived mid-draw).
   */
  private pendingCanvasResize = false;
  /**
   * After `renderer.resize()` / WebGL restore, Text GPU textures can go stale
   * (Windows/ANGLE). Next full label sync recreates the pool.
   */
  private needsLabelTextureRefresh = false;
  /**
   * True after a successful world build has been presented *with* axis
   * stroke Graphics on the display buffers. Until then a resize or
   * requestRender must not present: last frame is still the empty init
   * paint, or series committed without axis lines.
   */
  private hasCommittedWorld = false;
  /** Scene coherence for partial WebGL paints (hover/pan). */
  private scenePaintState: ScenePaintState = 'stable';
  /** At most one auto-retry per failed draw until the next success. */
  private drawFailureAutoRetryArmed = false;
  private drawFailureAutoRetryRafId: number | null = null;
  /**
   * Plage de temps visible demandée avant init() (xAxis pas encore créé).
   * Appliquée dès la création de l'axe.
   */
  private pendingTimeRange: GraphTimeRangeInput | null = null;

  /**
   * Émetteur d'événements : `zoom`, `timeRange`, `drawErrors`, `drawError`,
   * et `plotClick` (charges utiles `PlotHit` puis `PlotClickPointer`, la
   * position du clic dans la fenêtre) sur un clic simple dans le tracé
   * (ni fin de glissement, ni pinch). `plotClick` est toujours émis, sauf si
   * l'outil actif traite lui-même les touchers ; sans écouteur il n'a aucun
   * effet. Les événements des outils sont décrits dans `interaction/types.ts`.
   */
  public events = new EventEmitter();

  /** Sépare les clics simples des gestes de pan et de pinch. */
  private readonly plotClickTracker = new PlotClickTracker();
  /**
   * L'hôte écoute `plotClick` pour agir sur le tracé : le curseur devient
   * alors un pointeur au-dessus d'une ligne cliquable. Désactivé par défaut.
   */
  private plotInteractionEnabled = false;

  /**
   * Molette sur le tracé : `false` (défaut) grossit tout le dessin (zoom
   * caméra) ; `true` resserre ou élargit la plage de temps visible autour du
   * pointeur, sans changer l'échelle, et émet `wheelTimeRange` avec la plage
   * demandée (`null` : tout afficher) : l'hôte l'applique par `setTimeRange`.
   */
  private wheelZoomsTimeRange = false;

  /** La vue (zoom caméra, déplacement) a été changée à la main depuis le dernier cadrage. */
  private viewMoved = false;

  /** Noms des traits verticaux affichés même sans étiquettes de frise (option d'écran, faux par défaut). */
  private verticalLineLabelsAlways = false;

  /** Place verticale d'un graphe moins haut que le canevas : centré (défaut) ou en haut. */
  private verticalAlign: VerticalAlign = 'center';

  /** Outils du graphe, `null` avant `init()` et après `destroy()`. */
  private tools: GraphTools | null = null;
  private toolRequests: GraphToolRequests = {
    tool: 'view',
    annotationKind: 'note',
    adjustTargets: null,
    adjustOptions: {},
    annotations: [],
    annotationsVisible: true,
    annotationsInteractive: true,
    ghostReadings: null,
  };
  /** Curseur demandé par l'outil actif, `null` : celui du graphe. */
  private toolCursor: string | null = null;
  /** Fin d'un dessin : la scène est en place, mais pas encore affichée. */
  private committingWorld = false;
  private hoverSuppressedByExport = false;
  /** L'outil actif montre une cible sous le pointeur. */
  private hoverSuppressedByTool = false;
  /** Lignes visées par les calques d'outil, en coordonnées monde, pour la scène affichée. */
  private readonly rowAnchors = new Map<string, RowAnchor | null>();

  /** Erreurs de la dernière tentative de draw (catégories ou draw complet). */
  private _lastDrawErrors: ReadonlyArray<DrawError> = [];

  get lastDrawErrors(): ReadonlyArray<DrawError> {
    return this._lastDrawErrors;
  }

  private zoomState = {
    scale: 1,
    minScale: 0.1,
    maxScale: 5,
    x: 0,
    y: 0,
    isPanning: false,
    panStartX: 0,
    panStartY: 0,
    // Propriétés pour le pinch-to-zoom tactile
    lastPinchDistance: 0,
    lastPinchCenter: { x: 0, y: 0 },
    isPinching: false,
  };

  /**
   * Multiplicateurs d'étirement par axe, appliqués par-dessus zoomState.scale.
   * Indépendants du zoom pan/molette/+- (qui reste uniforme) : permettent
   * d'étirer le temps (x) et de compacter les catégories (y) séparément.
   */
  private axisStretch = {
    x: 1,
    y: 1,
    minStretch: 0.25,
    maxStretch: 4,
  };

  constructor() {
    this.app = new Application();
    this.registerDirtyLayers();
  }

  private registerDirtyLayers(): void {
    this.dirtyRegistry.register('axis');
    this.dirtyRegistry.register('series');
    this.dirtyRegistry.register('background');
    this.dirtyRegistry.register('frieze');
    this.dirtyRegistry.register('verticalLine');
    this.dirtyRegistry.register('pause');
    this.dirtyRegistry.register('hover');
  }

  /**
   * Initialize the PixiJS application.
   * 
   * ⚠️ PRÉ-REQUIS :
   * - Le canvas doit avoir des dimensions CSS valides (getBoundingClientRect() > 0)
   * - Le canvas doit avoir ses attributs width/height définis (pour le bitmap)
   * 
   * @param options.view - L'élément canvas HTML à utiliser
   */
  async init(options: IPixiAppInitOptions) {
    const canvas = options.view;
    this.viewCanvas = canvas;
    this.isDestroyed = false;
    this.isInteractive = options.interactive ?? true;
    this.reserveAxisLabelSpace = options.reserveAxisLabelSpace ?? false;
    const dpr = typeof window !== 'undefined' ? (window.devicePixelRatio || 1) : 1;
    
    // Lire les dimensions CSS actuelles du canvas
    // Note: DCanvas doit avoir déjà configuré ces dimensions
    const rect = canvas.getBoundingClientRect();
    const width = Math.max(1, Math.floor(rect.width));
    const height = Math.max(1, Math.floor(rect.height));
    this.baseCanvasHeight = height;
    
    console.log('[PixiApp] Init with dimensions:', width, 'x', height, 'dpr:', dpr);

    try {
      await this.app.init({
        background: GRAPH_BACKGROUND_COLOR,
        canvas: canvas, // PixiJS v8 : utiliser 'canvas' au lieu de 'view' (déprécié)
        width: width,
        height: height,
        resolution: Math.min(dpr, 2), // Cap HiDPI GPU fill; geometry unchanged via autoDensity
        autoDensity: true,    // Ajuste automatiquement la densité
        preserveDrawingBuffer: false,
        // Explicit renders only: the default ticker would call app.render() every
        // frame and bypass drawInProgress / midDraw guards.
        autoStart: false,
        // ⚠️ PAS DE resizeTo - on contrôle les dimensions manuellement via DCanvas
        // Utiliser resizeTo causerait des conflits avec notre gestion des dimensions
      });
    } catch (error) {
      if (this.isDestroyed) {
        this.teardownPixiResources();
        return;
      }
      throw error;
    }
    if (this.isDestroyed) {
      this.teardownPixiResources();
      return;
    }
    this.app.ticker.stop();

    this.yAxis = new YAxis(this.app);
    this.xAxis = new xAxis(this.app, this.yAxis);
    this.xAxis.setVisibleTimeRange(this.pendingTimeRange);
    this.dataArea = new DataArea(this.app, this.yAxis, this.xAxis, {
      interactive: this.isInteractive,
    });
    bindPatternTextureStore(this.patternStore);

    this.hoverLayer = new HoverLayer(this.app, { interactive: this.isInteractive });
    this.hoverLayer.setGraphRenderOptions(this.graphRenderOptions);
    this.hoverLayer.setTimePrecisionSource(() => this.xAxis?.getHoverPrecision() ?? 'millisecond');
    this.hoverLayer.setDrawStateCallbacks({
      isDrawInProgress: () => this.isDrawInProgress(),
      isUnsafeToPaint: () => this.dirtyRegistry.isAnyUnsafeToPaint(),
      isExportInProgress: () => this.exportInProgress,
      requestRender: () => this.requestRender(),
    });

    this.axisLabelOverlay = new AxisLabelOverlay();
    this.axisLabelOverlay.setViewportSize(width);
    this.axisLabelOverlay.setProjectors({
      worldToOverlay: (p) => this.overlayRoot.toLocal(this.plot.toGlobal(p)),
    });

    this.friezeLabelOverlay = new FriezeLabelOverlay();
    this.friezeLabelOverlay.setProjectors({
      worldToOverlay: (p) => this.overlayRoot.toLocal(this.plot.toGlobal(p)),
      getBounds: () => this.getFriezeLabelBounds(),
    });

    this.overlayRoot = new Container();
    const tools = this.createTools();
    this.tools = tools;
    this.overlayRoot.addChild(tools.ghostSlot);
    this.overlayRoot.addChild(this.friezeLabelOverlay.container);
    this.overlayRoot.addChild(this.axisLabelOverlay.container);
    this.overlayRoot.addChild(tools.annotationSlot);
    this.overlayRoot.addChild(tools.layer);
    this.overlayRoot.addChild(this.hoverLayer.container);

    this.viewport = new Container();
    this.viewport.x = 0;
    this.viewport.y = 0;
    this.viewport.scale.set(1);

    this.plot = new Container();
    this.plot.addChild(this.xAxis);
    this.plot.addChild(this.yAxis);
    this.plot.addChild(this.dataArea);
    this.dataArea.setPlotContainer(this.plot);

    this.graphEngine = new GraphEngine({
      app: this.app,
      plot: this.plot,
      dataArea: this.dataArea,
      yAxis: this.yAxis,
      xAxis: this.xAxis,
      patternStore: this.patternStore,
    });

    this.exportPipeline = new ExportPipeline({
      app: this.app,
      isInteractive: () => this.isInteractive,
      getRequiredCanvasHeight: () => this.getRequiredCanvasHeight(),
      enqueueDrawBody: () => this.enqueueDrawBody(),
      setViewportTransform: (transform, options) =>
        this.setViewportTransform(transform, options),
      updateWorldBounds: () => this.updateWorldBounds(),
      recalculateFitViewport: () => this.recalculateFitViewport(),
      getWorldBounds: () => this.worldBounds,
      getZoomState: () => this.zoomState,
      getViewportTransform: () => ({
        scale: this.zoomState.scale,
        x: this.zoomState.x,
        y: this.zoomState.y,
      }),
      setHoverSuppressed: (suppressed) => {
        this.hoverSuppressedByExport = suppressed;
        this.updateHoverSuppression();
      },
      resizeRenderer: (width, height) => this.resizeRenderer(width, height),
      presentCommittedScene: () => this.presentCommittedScene(),
    });

    this.viewport.addChild(this.plot);
    this.app.stage.addChild(this.viewport);
    this.app.stage.addChild(this.overlayRoot);

    this.dataArea.setHoverController(this.hoverLayer);
    this.dataArea.setWorldToOverlay((p) =>
      this.overlayRoot.toLocal(this.dataArea.toGlobal(p)),
    );
    this.hoverLayer.setBoundsDeps({
      getPlotBoundsInOverlay: () => this.getPlotBoundsInOverlay(),
      clientPointToOverlayLocal: (clientX, clientY) => {
        const canvas = this.app.canvas as HTMLCanvasElement | null;
        if (!canvas) {
          return null;
        }
        const rect = canvas.getBoundingClientRect();
        return this.overlayRoot.toLocal({
          x: clientX - rect.left,
          y: clientY - rect.top,
        } as { x: number; y: number });
      },
      getCanvas: () => (this.app.canvas as HTMLCanvasElement | null) ?? null,
    });

    this.yAxis.init();
    this.xAxis.init();
    this.dataArea.init();
    this.hoverLayer.init();

    this.setupZoomAndPan();
    this.bindWebGLContextHandlers();

    if (this.isDestroyed) {
      this.teardownPixiResources();
      return;
    }

    this.isInitialized = true;
    this.applyToolRequests(tools);
    if (this.isInteractive) {
      this.layoutFitPending = true;
      this.needsInitialFit = true;
    }

    // Premier rendu immédiat pour effacer le buffer WebGL (noir) avec le
    // fond blanc, avant même que les données soient dessinées.
    this.paint('init');
  }

  /**
   * Sole present entry: `app.render()` only. Never rebuilds the world.
   * Authoritative reasons paint when the caller guarantees scene readiness;
   * `resize` refills the canvas from the last committed scene; partial reasons
   * only when idle.
   */
  private paint(reason: PaintReason): void {
    if (!this.isInitialized || !this.app.renderer) {
      return;
    }
    if (isAuthoritativePaintReason(reason)) {
      this.syncSelectedReadingMarker(reason === 'draw-complete');
      this.app.render();
      return;
    }
    if (reason === 'resize') {
      if (
        canPaintResizePresent({
          scenePaintState: this.scenePaintState,
          drawInProgress: this.drawInProgress,
          exportInProgress: this.exportInProgress,
          hasCommittedWorld: this.hasCommittedWorld,
        }) &&
        this.hasCommittedAxisStrokes()
      ) {
        this.syncSelectedReadingMarker();
      this.app.render();
      }
      return;
    }
    if (
      !canPaintPartial({
        scenePaintState: this.scenePaintState,
        drawInProgress: this.drawInProgress,
        exportInProgress: this.exportInProgress,
        drawQueued: this.drawFrameScheduled,
        hasCommittedWorld: this.hasCommittedWorld,
      }) ||
      this.dirtyRegistry.isAnyUnsafeToPaint() ||
      !this.hasCommittedAxisStrokes()
    ) {
      return;
    }
    this.syncSelectedReadingMarker();
      this.app.render();
  }

  private cancelDrawFailureAutoRetryRaf(): void {
    if (this.drawFailureAutoRetryRafId !== null) {
      cancelAnimationFrame(this.drawFailureAutoRetryRafId);
      this.drawFailureAutoRetryRafId = null;
    }
  }

  private scheduleDrawFailureAutoRetry(): void {
    if (
      this.drawFailureAutoRetryArmed ||
      !this.isInitialized ||
      this.contextRestoring
    ) {
      return;
    }
    this.drawFailureAutoRetryArmed = true;
    this.cancelDrawFailureAutoRetryRaf();
    this.drawFailureAutoRetryRafId = requestAnimationFrame(() => {
      this.drawFailureAutoRetryRafId = null;
      if (!this.isInitialized || this.contextRestoring) {
        return;
      }
      this.scheduleDraw('autoRetry');
    });
  }

  /**
   * Resize the renderer to match the current CSS size of the canvas element.
   * Interactive path: updates layout, reprojects existing labels, presents the
   * last committed scene into the new canvas (Windows/ANGLE clears it on
   * resize), then the caller should coalesce a full `draw()`.
   * No present until a world has been committed (`hasCommittedWorld`) : the
   * init paint is empty (no axes).
   * @param options.skipRender - Non-interactive: skip `requestRender()`.
   *   Interactive present still runs when a world is committed.
   */
  public resizeFromCanvas(options?: { skipRender?: boolean }): boolean {
    if (!this.isInitialized || !this.app.renderer) {
      return false;
    }

    if (this.exportInProgress || this.shouldDeferCanvasResize()) {
      this.pendingCanvasResize = true;
      return false;
    }

    const didResize = this.applyCanvasResizeFromDom({
      present: this.isInteractive && this.hasCommittedWorld,
      skipRender: options?.skipRender,
    });
    if (didResize) {
      this.pendingCanvasResize = false;
    }
    return didResize;
  }

  /** True when a splitter/window resize arrived during draw/export and is not applied yet. */
  public hasPendingCanvasResize(): boolean {
    return this.pendingCanvasResize;
  }

  private shouldDeferCanvasResize(): boolean {
    return (
      this.contextRestoring ||
      this.drawInProgress ||
      this.scenePaintState === 'mutating' ||
      this.scenePaintState === 'failed' ||
      (this.isInteractive && !this.hasCommittedWorld)
    );
  }

  /**
   * Applies the current CSS canvas size to the renderer. Does not defer:
   * callers must have checked `shouldDeferCanvasResize` or be inside a draw.
   */
  private applyCanvasResizeFromDom(options: {
    present: boolean;
    skipRender?: boolean;
  }): boolean {
    const canvas = this.app.canvas as HTMLCanvasElement | null;
    if (!canvas || !this.app.renderer) {
      return false;
    }

    const rect = canvas.getBoundingClientRect();
    const rawWidth = Math.floor(rect.width);
    const rawHeight = Math.floor(rect.height);

    if (isDegenerateCanvasSize(rawWidth, rawHeight)) {
      this.wasDegenerateCanvas = true;
      return false;
    }

    const width = Math.max(1, rawWidth);
    const height = Math.max(1, rawHeight);

    if (this.wasDegenerateCanvas && this.isInteractive) {
      this.needsInitialFit = true;
      this.wasDegenerateCanvas = false;
    }

    // Anti-boucle ResizeObserver : si la taille n'a pas réellement changé, ne
    // pas re-déclencher un resize + render (qui pourrait relancer un cycle de
    // mesure/layout et faire « vibrer » le canvas et le watermark).
    if (width === this.app.screen.width && height === this.app.screen.height) {
      return false;
    }

    if (this.layoutFitPending && this.isInteractive) {
      this.needsInitialFit = true;
    }

    // Garde de sécurité : rejeter toute dimension manifestement absurde. Si la
    // chaîne de hauteur du conteneur passe transitoirement en 'auto' lors d'un
    // relayout, `getBoundingClientRect()` peut renvoyer une valeur géante qui
    // se propagerait au renderer. On plafonne à un multiple généreux du
    // viewport pour casser net la boucle si elle se déclenche quand même.
    const fallbackW = typeof window !== 'undefined' ? window.innerWidth : 1920;
    const fallbackH = typeof window !== 'undefined' ? window.innerHeight : 1080;
    const maxWidth = fallbackW * 4;
    const maxHeight = fallbackH * 4;
    if (
      !Number.isFinite(width) ||
      !Number.isFinite(height) ||
      width > maxWidth ||
      height > maxHeight
    ) {
      return false;
    }

    this.resizeRenderer(width, height);
    this.axisLabelOverlay?.setViewportSize(width);

    if (this.isInteractive) {
      this.updateWorldBounds();
      this.recalculateFitViewport();
      const clamped = this.usesAxisLabelBounds() ? this.viewport : preserveViewportOnResize(
        {
          scaleX: this.zoomState.scale * this.axisStretch.x,
          scaleY: this.zoomState.scale * this.axisStretch.y,
          x: this.viewport.x,
          y: this.viewport.y,
        },
        this.worldBounds,
        this.getCanvasSize(),
        this.verticalAlign,
      );
      this.setViewportTransform(
        { scale: this.zoomState.scale, x: clamped.x, y: clamped.y },
        {
          emitZoom: false,
          skipRender: true,
          skipLabelRefresh: true,
        },
      );
      if (options.present) {
        // renderer.resize() invalidates Text GPU textures. Recreate from the
        // last committed tick labels before refilling the cleared canvas.
        this.syncAxisLabelOverlay();
        this.presentAfterResize();
      }
    } else if (!options.skipRender) {
      this.requestRender();
    }
    this.scheduleLayoutEmit();
    return true;
  }

  /**
   * Every GPU resize must mark label textures stale (Windows/ANGLE) and cancel
   * a pan/zoom rAF that would paint into the cleared buffer.
   */
  private resizeRenderer(width: number, height: number): void {
    this.app.renderer.resize(width, height);
    this.needsLabelTextureRefresh = true;
    this.cancelViewportPaintRaf();
  }

  /**
   * Refill the default framebuffer after `renderer.resize()`. Does not rebuild
   * the scene; a coalesced full draw should follow for layout-correct axes.
   */
  private presentAfterResize(): void {
    this.paint('resize');
  }

  /** Authoritative present (export grow/restore) — ignores exportInProgress. */
  private presentCommittedScene(): void {
    this.paint('export');
  }

  /**
   * Applies a resize that arrived while a full draw was mutating.
   * @returns true when the renderer size actually changed.
   */
  private flushPendingCanvasResize(options: { present: boolean }): boolean {
    if (!this.pendingCanvasResize) {
      return false;
    }
    const didResize = this.applyCanvasResizeFromDom({
      present: options.present,
      skipRender: true,
    });
    if (didResize) {
      this.pendingCanvasResize = false;
      return true;
    }
    // Same-size / absurd: nothing left to apply. Degenerate: keep pending so a
    // later draw retries once the layout has a real box.
    if (!this.wasDegenerateCanvas) {
      this.pendingCanvasResize = false;
    }
    return false;
  }

  private consumePendingCanvasResizeAfterIdle(): void {
    if (this.exportInProgress || !this.pendingCanvasResize) {
      return;
    }
    // Failed/mutating: resize now would clear the framebuffer with no present.
    // Keep pending for executeDrawBody (same turn as the rebuild).
    if (this.scenePaintState !== 'stable' || this.drawInProgress) {
      this.scheduleDraw('pending-resize');
      return;
    }
    const didResize = this.flushPendingCanvasResize({
      present: this.hasCommittedWorld,
    });
    if (didResize) {
      this.scheduleDraw('pending-resize');
    }
  }

  /**
   * Re-mesure le canvas après stabilisation du layout (splitter / flex) et
   * force un fit initial. À appeler une fois après le premier setData post-mount.
   */
  public async settleInitialLayoutFit(): Promise<void> {
    if (!this.isInitialized || !this.isInteractive) return;
    this.resizeFromCanvas({ skipRender: true });
    this.needsInitialFit = true;
    await this.draw();
    const { width, height } = this.getCanvasSize();
    if (!isDegenerateCanvasSize(width, height)) {
      this.layoutFitPending = false;
    }
  }

  /**
   * Clears hover and marks pattern textures stale before a visibility resume refresh.
   * Forces initial fit so axes cannot stay off-canvas after a bad viewport preserved
   * across tab hide/show.
   */
  public prepareForResumeRefresh(): void {
    this.renderScheduler.bumpGeneration();
    this.hoverLayer.clear();
    this.needsPatternTextureRefresh = true;
    this.needsLabelTextureRefresh = true;
    // Bloque requestRender() / hover jusqu'au prochain draw complet : après
    // resize le framebuffer est invalidé et viewport/scène ne sont plus alignés.
    this.dirtyRegistry.invalidateAll('full');
    this.dirtyRegistry.markAllMidDraw();
    // Always re-fit on resume: preserving zoom across a hidden tab often leaves
    // the camera on an empty region (axes "disappeared", one data fragment left).
    this.needsInitialFit = true;
    this.layoutFitPending = true;
    this.wasDegenerateCanvas = true;
    this.markDegenerateCanvasIfNeeded();
  }

  private cancelContextRestoreRafs(): void {
    if (this.contextRestoreOuterRafId !== null) {
      cancelAnimationFrame(this.contextRestoreOuterRafId);
      this.contextRestoreOuterRafId = null;
    }
    if (this.contextRestoreInnerRafId !== null) {
      cancelAnimationFrame(this.contextRestoreInnerRafId);
      this.contextRestoreInnerRafId = null;
    }
  }

  /**
   * Refresh rendering after window resize, visibility resume, or WebGL context restore.
   */
  public refreshAfterResume(): void {
    if (!this.isInitialized || this.contextRestoring) {
      return;
    }
    this.hoverLayer.clear();
    this.needsPatternTextureRefresh = true;
    this.needsLabelTextureRefresh = true;
    this.needsInitialFit = true;
    this.layoutFitPending = true;
    this.wasDegenerateCanvas = true;
    if (this.lastObservation) {
      this.reapplyLastObservation();
    }
    this.markDegenerateCanvasIfNeeded();
    this.resizeFromCanvas({ skipRender: true });
    this.scheduleDraw('resume');
  }

  /**
   * Resolves when all in-flight draws and exports have finished.
   */
  public waitForIdle(): Promise<void> {
    const exportGate = this.exportInProgress ? this.exportQueue : Promise.resolve();
    return Promise.all([
      this.drawChain,
      exportGate,
      this.renderScheduler.flush(),
    ]).then(() => undefined);
  }

  private markDegenerateCanvasIfNeeded(): void {
    const canvas = this.app.canvas as HTMLCanvasElement | null;
    if (!canvas) {
      return;
    }
    const rect = canvas.getBoundingClientRect();
    if (isDegenerateCanvasSize(rect.width, rect.height)) {
      this.wasDegenerateCanvas = true;
    }
  }

  private reapplyLastObservation(): void {
    if (!this.lastObservation) {
      return;
    }
    this.setData(this.lastObservation);
  }

  private bindWebGLContextHandlers(): void {
    const canvas = this.app.canvas as HTMLCanvasElement | null;
    if (!canvas) {
      return;
    }

    const onContextLost = (event: Event) => {
      event.preventDefault();
      this.contextRestoring = true;
      // Cancel any restore refresh already queued: a re-loss before the
      // deferred resume must not run resize/draw on a dead GL context.
      this.cancelContextRestoreRafs();
      this.hoverLayer.clear();
      this.needsPatternTextureRefresh = true;
      this.forcePatternTextureClear = true;
      this.needsLabelTextureRefresh = true;
      this.dirtyRegistry.invalidateAll('full');
      this.dirtyRegistry.markAllMidDraw();
      // Force fit after restore: GPU context loss often coincides with a bad
      // or stale viewport even when CSS size still looks valid.
      this.wasDegenerateCanvas = true;
    };
    const onContextRestored = () => {
      // Defer until the browser has recreated the GL context and canvas layout.
      this.cancelContextRestoreRafs();
      this.contextRestoreOuterRafId = requestAnimationFrame(() => {
        this.contextRestoreOuterRafId = null;
        this.contextRestoreInnerRafId = requestAnimationFrame(() => {
          this.contextRestoreInnerRafId = null;
          if (!this.isInitialized) {
            return;
          }
          this.contextRestoring = false;
          this.refreshAfterResume();
        });
      });
    };

    canvas.addEventListener('webglcontextlost', onContextLost, false);
    canvas.addEventListener('webglcontextrestored', onContextRestored, false);

    this.teardownContextHandlers = () => {
      canvas.removeEventListener('webglcontextlost', onContextLost);
      canvas.removeEventListener('webglcontextrestored', onContextRestored);
      this.teardownContextHandlers = null;
    };
  }

  public setData(observation: IObservation) {
    this.renderScheduler.bumpGeneration();
    if (!observation.readings) {
      throw new Error('Observation must have readings');
    }
    if (!observation.protocol) {
      throw new Error('Observation must have protocol');
    }

    this.protocol = observation.protocol;
    this.dataArea.setProtocol(observation.protocol);

    const graphObservation: IObservation = {
      ...observation,
      readings: filterReadingsForGraphDisplay(observation.readings),
    };

    this.lastObservation = graphObservation;

    this.pausePeriods = getGraphPausePeriods(graphObservation.readings ?? []);

    this.yAxis.setFontSize(this.graphRenderOptions.yAxisFontSize);
    this.yAxis.setLayoutOptions({
      friezeHeight: this.graphRenderOptions.graphFriezeHeight,
      categoryGroups: this.graphRenderOptions.categoryGroups,
      friezeLabels: this.graphRenderOptions.graphFriezeLabels,
      hideLabels: this.graphRenderOptions.hideCategoryLabels,
    });
    this.yAxis.setData(graphObservation);
    this.xAxis.setGraphRenderOptions(this.graphRenderOptions);
    const previousTimeRange = this.xAxis.getVisibleTimeRange();
    this.xAxis.setData(graphObservation);
    this.emitTimeRangeIfChanged(previousTimeRange);
    this.dataArea.setPausePeriods(this.pausePeriods);
    this.dataArea.setGraphRenderOptions(this.graphRenderOptions);
    this.dataArea.setData(graphObservation);
    this.hoverLayer.setObservation(graphObservation);
    this.hoverLayer.setGraphRenderOptions(this.graphRenderOptions);

    // Mode interactif (graphe desktop) : on ne fait JAMAIS grossir le renderer
    // au-delà de la boîte CSS du canvas. Avant, `app.renderer.resize(w,
    // requiredHeight)` écrivait `canvas.style.height = requiredHeight px` en
    // inline (autoDensity), ce qui déclenchaît une boucle ResizeObserver avec
    // le conteneur observé par DCanvas : lors d'un relayout du splitter la
    // chaîne de hauteur passait transitoirement en 'auto', une mesure géante
    // se figeait en inline !important, et le graphe disparaissait derrière une
    // scrollbar immense. Le graphe vit désormais dans sa boîte CSS ; un
    // dépassement vertical éventuel est géré par le pan/zoom interne, et
    // l'export complet est assuré par exportAsImage (resize temporaire).
    if (this.isInteractive) {
      return;
    }

    // Mode non-interactif (rendu mobile, export plein graphe) : on agrandit le
    // renderer à requiredHeight pour obtenir le bitmap complet, et on fait
    // correspondre la hauteur du conteneur DOM parent pour permettre le scroll
    // vertical (mécanisme de scroll du graphe mobile). Cette branche ne
    // s'exécute JAMAIS en mode interactif (desktop), donc elle n'alimente pas
    // la boucle A3 : le bug desktop venait de la branche interactive + des
    // écritures inline de DCanvas, pas d'ici.
    const requiredHeight = this.getRequiredCanvasHeight();
    const currentWidth = this.app.screen.width;
    const currentHeight = this.app.screen.height;
    const targetHeight = Math.max(this.baseCanvasHeight, requiredHeight);
    if (targetHeight !== currentHeight) {
      this.resizeRenderer(currentWidth, targetHeight);
    }

    const canvasParent = this.app.canvas?.parentElement as HTMLElement | null;
    if (canvasParent) {
      canvasParent.style.height = `${targetHeight}px`;
    }
  }

  public getPausePeriods(): IPeriod[] {
    return this.pausePeriods;
  }

  public getGraphRenderOptions(): IGraphRenderOptions {
    return { ...this.graphRenderOptions };
  }

  public setGraphRenderOptions(
    options: Partial<IGraphRenderOptions>,
    drawOptions?: { redraw?: boolean },
  ): void {
    const previous = this.graphRenderOptions;
    this.graphRenderOptions = normalizeGraphRenderOptions({
      ...this.graphRenderOptions,
      ...options,
    });
    if (previous.xAxisFontSize !== this.graphRenderOptions.xAxisFontSize ||
        previous.yAxisFontSize !== this.graphRenderOptions.yAxisFontSize ||
        previous.xAxisLabelOrientation !== this.graphRenderOptions.xAxisLabelOrientation) {
      // A fitted view stays fitted when its screen-space labels change size.
      if (Math.abs(this.zoomState.scale - this.fitViewport.scaleX) < 1e-6) this.needsInitialFit = true;
    }
    this.yAxis.setFontSize(this.graphRenderOptions.yAxisFontSize);
    this.yAxis.setLayoutOptions({
      friezeHeight: this.graphRenderOptions.graphFriezeHeight,
      categoryGroups: this.graphRenderOptions.categoryGroups,
      friezeLabels: this.graphRenderOptions.graphFriezeLabels,
      hideLabels: this.graphRenderOptions.hideCategoryLabels,
    });
    // Unité ou origine d'axe : l'axe X recalcule ses bornes et peut changer la
    // plage visible effective (bornée aux données).
    const previousTimeRange = this.xAxis.getVisibleTimeRange();
    const axisTicksRebuilt = this.xAxis.setGraphRenderOptions(this.graphRenderOptions);
    this.emitTimeRangeIfChanged(previousTimeRange);
    this.dataArea.setGraphRenderOptions(this.graphRenderOptions);
    this.hoverLayer.setGraphRenderOptions(this.graphRenderOptions);
    // Les états ouverts sont ajoutés au chargement des relevés.
    const dataReloaded = Boolean(previous.drawOpenStates) !== this.graphRenderOptions.drawOpenStates && this.lastObservation !== null;
    if (dataReloaded) this.reapplyLastObservation();
    if (drawOptions?.redraw === false) {
      return;
    }
    if (!hasGraphRenderOptionsChanged(previous, this.graphRenderOptions)) {
      return;
    }
    // A queued or in-flight full draw will pick up the new labels. Do not
    // present overlay mid-draw (empty axes) and do not enqueue a second rebuild.
    if (this.drawInProgress || this.exportInProgress || this.drawFrameScheduled) {
      return;
    }
    if (
      !axisTicksRebuilt &&
      !dataReloaded &&
      isTimeFormatOnlyChange(previous, this.graphRenderOptions) &&
      this.canPresentTimeFormatWithoutWorldRebuild()
    ) {
      this.presentTimeFormatChange();
      return;
    }
    this.scheduleDraw('renderOptions');
  }

  /**
   * Format-only present: relabel X ticks already in memory, sync screen-space
   * overlay, flush. Must not call prepareWorld (that path clears Y ticks and
   * swaps series buffers: missing axes / duplicated readings).
   */
  private canPresentTimeFormatWithoutWorldRebuild(): boolean {
    return (
      this.isInitialized &&
      this.scenePaintState === 'stable' &&
      this.hasCommittedWorld &&
      this.hasCommittedAxisStrokes() &&
      this.xAxis.hasTicks() &&
      this.yAxis.hasTicks()
    );
  }

  /**
   * True when both axis *display* Graphics hold committed strokes.
   * Overlay tick labels in memory are not sufficient.
   */
  private hasCommittedAxisStrokes(): boolean {
    return this.yAxis?.hasDrawnContent() === true && this.xAxis?.hasDrawnContent() === true;
  }

  private presentTimeFormatChange(): void {
    if (this.usesAxisLabelBounds()) {
      const fitted = Math.abs(this.zoomState.scale - this.fitViewport.scaleX) < 1e-6;
      this.recalculateFitViewport();
      this.setViewportTransform(fitted ? { scale: this.fitViewport.scaleX, x: this.fitViewport.x, y: this.fitViewport.y } : {},
        { emitZoom: false, skipRender: true, skipLabelRefresh: true });
    }
    this.hoverLayer.clear({ cancelPending: true });
    this.syncAxisLabelOverlay();
    this.paint('draw-complete');
  }

  public setProtocol(protocol: IProtocol) {
    hydrateProtocolItemsFromStringIfNeeded(protocol);

    this.protocol = protocol;

    if (this.yAxis) {
      this.yAxis.setProtocol(protocol);
    }
    if (this.dataArea) {
      this.dataArea.setProtocol(protocol);
    }
  }

  public getObservablePreferences(observableId: string): IGraphPreferences | null {
    if (!this.protocol) {
      return null;
    }
    return getObservableGraphPreferences(observableId, this.protocol);
  }

  public updateObservablePreference(
    observableId: string,
    preference: Partial<IGraphPreferences>,
    options?: { redraw?: boolean },
  ) {
    if (!this.protocol) {
      return;
    }

    // Utilise _items en priorité (format frontend parsé) ou items (format mobile/core)
    const prot = this.protocol as any;
    const items = prot._items || prot.items || [];
    for (const category of items) {
      if (category.children) {
        const observable = category.children.find((o: IProtocolItem) => o.id === observableId);
        if (observable) {
          if (!observable.graphPreferences) {
            observable.graphPreferences = {};
          }
          Object.assign(observable.graphPreferences, preference);
          if (options?.redraw !== false) {
            this.scheduleDraw('observablePref');
          }
          break;
        }
      }
    }
  }

  public redrawCategory(_categoryId: string): void {
    this.scheduleDraw('redrawCategory');
  }

  public redrawObservable(_observableId: string): void {
    this.scheduleDraw('redrawObservable');
  }

  public isDrawInProgress(): boolean {
    return this.drawInProgress;
  }

  /** Planifie un redraw complet. Réarme l'auto-retry pour cette tentative. */
  public retryDraw(): void {
    this.drawFailureAutoRetryArmed = false;
    this.cancelDrawFailureAutoRetryRaf();
    this.scheduleDraw('retry');
  }

  /** Emit once per draw with the full error list (empty array on success). */
  private emitDrawErrors(errors: ReadonlyArray<DrawError>): void {
    this._lastDrawErrors = errors;
    this.events.emit('drawErrors', errors);
    for (const err of errors) {
      this.events.emit('drawError', err);
    }
  }

  /**
   * Present-only: display the last committed scene (axis strokes included).
   * Never starts a world rebuild. Hover, pan, zoom, and time-format labels
   * must go through this path. If the scene is mutating, failed, still
   * mid-draw, or has no committed axis strokes, skip: the in-flight build
   * will present, or retryDraw / autoRetry will rebuild.
   */
  public requestRender(reason: PaintReason = 'partial'): void {
    if (!this.isInitialized || !this.app.renderer || this.exportInProgress) {
      return;
    }
    if (this.drawInProgress) {
      return;
    }
    if (this.scenePaintState === 'failed') {
      return;
    }
    if (!this.hasCommittedWorld || !this.hasCommittedAxisStrokes()) {
      return;
    }
    if (
      canPaintPartial({
        scenePaintState: this.scenePaintState,
        drawInProgress: this.drawInProgress,
        exportInProgress: this.exportInProgress,
        drawQueued: this.drawFrameScheduled,
        hasCommittedWorld: this.hasCommittedWorld,
      }) &&
      !this.dirtyRegistry.isAnyUnsafeToPaint()
    ) {
      this.paint(reason);
    }
  }

  /** Build entry: rebuild the world, then present once. Never called from requestRender. */
  private scheduleDraw(reason?: string): void {
    if (!this.isInitialized) {
      return;
    }
    this.draw().catch((error) => {
      console.warn(`[PixiApp] scheduleDraw failed (${reason ?? 'unknown'}):`, error);
    });
  }

  public draw(): Promise<void> {
    return new Promise((resolve, reject) => {
      this.drawResolvers.push({ resolve, reject });
      if (this.drawFrameScheduled) {
        return;
      }
      this.drawFrameScheduled = true;
      this.renderScheduler.request(
        async () => {
          this.drawFrameScheduled = false;
          const resolvers = this.drawResolvers;
          this.drawResolvers = [];

          // Wait for export OFF drawChain, then enqueue the body. Waiting for
          // exportQueue while already on drawChain deadlocks against export,
          // which must also enqueue bodies on the same chain.
          try {
            while (this.exportInProgress) {
              await this.exportQueue;
            }
            await this.enqueueDrawBody();
            resolvers.forEach((r) => r.resolve());
          } catch (error) {
            resolvers.forEach((r) => r.reject(error));
          }
        },
        { ignoreStale: true },
      );
    });
  }

  /** Queues an exclusive full redraw on drawChain (used by draw + export). */
  private enqueueDrawBody(): Promise<void> {
    const done = this.drawChain.then(
      () => this.executeDrawBody(),
      () => this.executeDrawBody(),
    );
    // Keep drawChain healthy after a failure, but still reject `done` so callers
    // (and draw() promises) observe the error.
    this.drawChain = done.catch(() => undefined);
    return done;
  }

  private async executeDrawBody() {
    // destroy() peut avoir annulé le rAF ; si executeDraw était déjà entré,
    // on sort avant de toucher plot/axes détruits.
    if (!this.isInitialized) {
      return;
    }
    if (this.contextRestoring) {
      return;
    }
    if (!this.app.renderer) {
      return;
    }

    // Apply a deferred splitter resize while the last committed scene is still
    // stable, so present can refill the framebuffer before beginPaint.
    // On a failed scene the last frame is not presentable: resize without
    // present, then rebuild in this same turn.
    if (!this.exportInProgress) {
      this.flushPendingCanvasResize({
        present: this.scenePaintState === 'stable' && this.hasCommittedWorld,
      });
    }

    this.drawInProgress = true;
    this.scenePaintState = 'mutating';
    this._lastDrawErrors = [];
    try {
      // Drop any pending hover: resuming it after a full draw was racing with
      // remount DRAW#2 (resize/watch) and painting emptied axes over a stale
      // framebuffer on the next pointermove.
      this.hoverLayer.clear({ cancelPending: true });

      if (this.needsPatternTextureRefresh) {
        const hadPatterns = this.graphEngine.hasPatternSprites();
        if (hadPatterns || this.forcePatternTextureClear) {
          this.graphEngine.clearPatternSprites();
          this.patternStore.evict();
          this.forcePatternTextureClear = false;
        }
        this.needsPatternTextureRefresh = false;
      }

      this.plot.x = 0;
      this.plot.y = 0;
      this.plot.scale.set(1);
      this.plot.rotation = 0;

      // Axis draw() clears graphics first — stay midDraw until the full scene
      // has been rendered, so hover/pan cannot paint emptied axes.
      this.dirtyRegistry.markAllMidDraw();
      if (!this.graphEngine.prepareWorld()) {
        // Axes were painted into back buffers but not committed. Do not flush
        // or clear midDraw — keep the last coherent canvas visible.
        throw new Error('prepareWorld incomplete: missing axis bounds');
      }
      if (!this.hasCommittedAxisStrokes()) {
        // Series may have swapped while axis commitPaint skipped empty bounds.
        // Do not present or mark the world committed: requestRender would
        // freeze a graph without axis lines.
        throw new Error('prepareWorld incomplete: missing axis strokes');
      }

      if (this.isInteractive) {
        this.updateWorldBounds();
        this.recalculateFitViewport();
        if (this.needsInitialFit) {
          this.needsInitialFit = false;
          this.setViewportTransform(
            { scale: this.fitViewport.scaleX, x: this.fitViewport.x, y: this.fitViewport.y },
            { skipRender: true, skipLabelRefresh: true },
          );
          this.setViewMoved(false);
        } else {
          // Les bornes du plot peuvent avoir changé (protocole, relevés) sans
          // reset volontaire du zoom : on reclamp la vue courante.
          this.setViewportTransform(
            {
              scale: this.zoomState.scale,
              x: this.zoomState.x,
              y: this.zoomState.y,
            },
            { emitZoom: false, skipRender: true, skipLabelRefresh: true },
          );
        }
      } else {
        this.updateWorldTransforms();
      }

      this.committingWorld = true;
      this.syncAxisLabelOverlay();

      this.emitDrawErrors(this.graphEngine.getLastDrawErrors());

      // Always flush the framebuffer after a full draw.
      if (!this.isInitialized || !this.app.renderer) {
        throw new Error('PixiApp renderer unavailable at end of draw');
      }
      this.paint('draw-complete');
      // Success path only: scene is coherent again, partial paints are safe.
      this.dirtyRegistry.resetAllMidDraw();
      this.scenePaintState = 'stable';
      this.hasCommittedWorld = true;
      this.drawFailureAutoRetryArmed = false;
      this.cancelDrawFailureAutoRetryRaf();
      this.scheduleLayoutEmit();
    } catch (error) {
      // Keep midDraw + failed until a later successful build. requestRender is
      // present-only and will no-op here; recovery is autoRetry / retryDraw.
      console.error('[PixiApp] Full draw failed:', error);
      this.emitDrawErrors([
        {
          layerId: 'full',
          message: toDrawErrorMessage(error),
        },
      ]);
      this.dirtyRegistry.invalidateAll('full');
      this.dirtyRegistry.markAllMidDraw();
      this.scenePaintState = 'failed';
      this.hasCommittedWorld = false;
      this.needsInitialFit = true;
      this.needsPatternTextureRefresh = true;
      this.hoverLayer.clear({ cancelPending: true });
      this.scheduleDrawFailureAutoRetry();
      throw error;
    } finally {
      this.committingWorld = false;
      this.drawInProgress = false;
      this.consumePendingCanvasResizeAfterIdle();
      // Do not resumeHoverAfterDraw: user must move again after a full redraw.
    }
  }

  /**
   * Forces Pixi world matrices up to date after viewport pan/zoom.
   * Needed so hover `toGlobal`/`toLocal` (plot bounds, crosshair) stay correct.
   * Pixi 8: use getGlobalTransform() rather than a no-arg updateTransform().
   */
  private collectAxisLabelDescriptors() {
    return [...this.xAxis.getLabelDescriptors(), ...this.yAxis.getLabelDescriptors()];
  }

  private syncAxisLabelOverlay(): void {
    const recreate = this.needsLabelTextureRefresh;
    this.axisLabelOverlay.setViewportSize(this.app.screen.width);
    this.axisLabelOverlay.sync(this.collectAxisLabelDescriptors(), { recreate });
    this.needsLabelTextureRefresh = false;
    this.syncFriezeLabelOverlay(recreate);
    this.syncTools(recreate);
  }

  private refreshAxisLabelOverlay(): void {
    this.axisLabelOverlay?.syncPositions();
    this.friezeLabelOverlay?.syncPositions();
    if (!this.tools) return;
    this.tools.ghost.syncPositions();
    this.tools.annotations.syncPositions();
    // Pendant un export, la vue est temporaire : l'outil est remis à la fin.
    if (!this.exportInProgress) this.tools.controller.syncPositions();
  }

  /**
   * Remet les calques d'outil sur la scène qui vient d'être dessinée. Pendant
   * un export, la vue est temporaire et seul le calque d'annotations est
   * visible : les autres sont remis à la fin (`runExport`).
   */
  private syncTools(recreate: boolean): void {
    this.rowAnchors.clear();
    if (!this.tools) return;
    this.tools.annotations.sync({ recreate });
    if (this.exportInProgress) return;
    this.tools.ghost.sync();
    this.tools.controller.sync();
  }

  /**
   * Étiquettes des frises et des traits verticaux : candidats relus à chaque scène construite,
   * placement recalculé à chaque reprojection. Sans l'option : rien.
   */
  private syncFriezeLabelOverlay(recreate = false): void {
    if (!this.friezeLabelOverlay) return;
    const friezeMode = this.graphRenderOptions.graphFriezeLabels ?? 'off';
    // Noms des traits verticaux gardés quand les étiquettes de frise sont éteintes (option d'écran).
    const linesOnly = friezeMode === 'off' && this.verticalLineLabelsAlways;
    const mode = linesOnly ? 'auto' : friezeMode;
    if (mode === 'off' || !this.graphEngine) {
      this.friezeLabelOverlay.sync([], { mode: 'off', fontSize: 12, recreate });
      return;
    }
    const ctx = this.graphEngine.buildContext();
    const candidates = [
      ...(linesOnly ? [] : collectFriezeLabelCandidates(ctx)),
      ...collectVerticalLineLabelCandidates(ctx),
    ];
    this.friezeLabelOverlay.sync(candidates, {
      mode,
      fontSize: normalizeAxisFontSize(this.graphRenderOptions.yAxisFontSize),
      recreate,
    });
  }

  /** Zone utile des étiquettes de frise, en px overlay. */
  private getFriezeLabelBounds(): { minX: number; maxX: number; minY: number; maxY: number } | null {
    const bounds = this.getPlotBoundsInOverlay();
    if (!bounds) return null;
    let right = bounds.rightX;
    const timeEndX = this.xAxis.isTimeRangeActive() ? this.xAxis.getTimeEndPos() : null;
    if (timeEndX !== null && Number.isFinite(timeEndX)) {
      right = Math.min(right, this.overlayRoot.toLocal(this.xAxis.toGlobal({ x: timeEndX, y: 0 })).x);
    }
    return {
      minX: Math.max(0, bounds.leftX),
      maxX: Math.min(this.app.screen.width, right),
      minY: 0,
      maxY: this.app.screen.height,
    };
  }

  private scheduleViewportPaint(includeLabelRefresh: boolean): void {
    if (includeLabelRefresh) {
      this.pendingViewportLabelRefresh = true;
    }
    if (this.viewportPaintRafId !== null) {
      return;
    }
    this.viewportPaintRafId = requestAnimationFrame(() => {
      this.viewportPaintRafId = null;
      if (this.pendingViewportLabelRefresh) {
        this.pendingViewportLabelRefresh = false;
        this.refreshAxisLabelOverlay();
      }
      this.requestRender();
    });
  }

  private cancelViewportPaintRaf(): void {
    if (this.viewportPaintRafId !== null) {
      cancelAnimationFrame(this.viewportPaintRafId);
      this.viewportPaintRafId = null;
    }
    this.pendingViewportLabelRefresh = false;
  }

  private updateWorldTransforms(): void {
    this.viewport.getGlobalTransform();
  }

  public async clear() {
    this.renderScheduler.bumpGeneration();
    this.yAxis.clear();
    this.xAxis.clear();
    this.dataArea.clear();
    this.axisLabelOverlay.clear();
    this.friezeLabelOverlay.clear();
    this.graphEngine.clearAll();
    this.dirtyRegistry.invalidateAll('full');
    this.dirtyRegistry.markAllMidDraw();
  }

  private usesAxisLabelBounds(): boolean {
    // Preserve the historical camera for chronicles using the default axes.
    return this.graphRenderOptions.xAxisFontSize !== 12 || this.graphRenderOptions.yAxisFontSize !== 12 ||
      this.graphRenderOptions.xAxisLabelOrientation !== 45;
  }

  private getAxisLabelDescriptors() {
    return [...this.xAxis.getLabelDescriptors(), ...this.yAxis.getLabelDescriptors()];
  }

  private getCanvasSize(): { width: number; height: number } {
    const { width, height } = this.app.screen;
    if (this.usesAxisLabelBounds()) return { width, height };
    // Labels remain in screen pixels when the world shrinks. Fit AND pan clamps
    // use the same inner rectangle, leaving real pixel space below/right.
    if (this.reserveAxisLabelSpace) {
      const margin = this.xAxis.getRequiredBottomMargin();
      return {
        width: Math.max(1, width - Math.min(width * 0.25, margin)),
        height: Math.max(1, height - Math.min(height * 0.45, margin)),
      };
    }
    // Sous l'axe X, les libellés (et la mention de date) ne font pas partie du
    // monde : sans place réservée, un protocole haut les poussait hors du
    // canevas. La marge est stable pendant le zoom, pour que le cadrage ne
    // bouge pas quand l'axe change d'échelle. Le monde garde déjà un peu de
    // vide sous l'axe (`YAxis.getRequiredHeight`).
    const below = Math.max(0, this.xAxis.getStableBottomMargin() - WORLD_SPACE_BELOW_AXIS_PX);
    return { width, height: Math.max(1, height - Math.min(height * 0.45, below)) };
  }

  /**
   * Hauteur totale requise pour un rendu hors-écran complet (export, mobile),
   * en tenant compte de la marge réelle nécessaire sous l'axe X pour les
   * labels selon leur taille et leur orientation (peut dépasser les 20px de
   * `YAxis.getRequiredHeight()` selon le format de temps choisi, ex. "Full").
   */
  private getRequiredCanvasHeight(): number {
    const axisStartY = this.yAxis.getAxisStartY();
    const xAxisBottomMargin = this.xAxis.getRequiredBottomMargin();
    return Math.max(this.yAxis.getRequiredHeight(), axisStartY + xAxisBottomMargin);
  }

  private updateWorldBounds(): void {
    const height = this.yAxis.getRequiredHeight();
    const axisEnd = this.xAxis.getAxisEnd();
    const width =
      typeof axisEnd?.x === 'number' ? axisEnd.x + 20 : this.app.screen.width;

    this.worldBounds = {
      width: Math.max(1, width),
      height: Math.max(1, height),
    };
  }

  private recalculateFitViewport(): void {
    const canvasSize = this.getCanvasSize();
    if (this.usesAxisLabelBounds()) {
      this.fitViewport = fitAxisLabelViewport(this.worldBounds, canvasSize, this.getAxisLabelDescriptors(),
        this.axisStretch, this.zoomState.minScale, this.zoomState.maxScale, this.verticalAlign);
      return;
    }
    const bounds = this.reserveAxisLabelSpace ? {
      width: this.worldBounds.width * this.axisStretch.x,
      height: this.worldBounds.height * this.axisStretch.y,
    } : this.worldBounds;
    this.fitViewport = computeFitViewport(
      bounds,
      canvasSize,
      this.zoomState.minScale,
      this.zoomState.maxScale,
      this.verticalAlign,
    );
  }

  /** Selection is a persistent screen-space overlay, independent of hover and world builds. */
  public setSelectedReadingTime(time: number | null): void {
    this.selectedReadingTime = time !== null && Number.isFinite(time) ? time : null;
    this.requestRender();
  }

  private syncSelectedReadingMarker(committingWorld = false): void {
    if (this.selectedReadingTime === null || (!this.hasCommittedWorld && !committingWorld)) {
      this.selectedReadingMarker?.clear();
      return;
    }
    if (!this.overlayRoot || !this.lastObservation) return;
    if (!this.selectedReadingMarker) {
      this.selectedReadingMarker = new Graphics();
      this.selectedReadingMarker.eventMode = 'none';
      this.overlayRoot.addChild(this.selectedReadingMarker);
    }
    const marker = this.selectedReadingMarker;
    marker.clear();
    const bounds = this.getPlotBoundsInOverlay();
    if (!bounds) return;
    const visibleRange = this.xAxis.isTimeRangeActive() ? this.xAxis.getVisibleTimeRange() : null;
    if (visibleRange && (this.selectedReadingTime < visibleRange.start.getTime()
      || this.selectedReadingTime > visibleRange.end.getTime())) return;
    const worldX = this.xAxis.getPosFromDateTime(new Date(this.selectedReadingTime));
    const point = this.overlayRoot.toLocal(this.xAxis.toGlobal({ x: worldX, y: 0 }));
    const top = Math.max(0, bounds.topY);
    const bottom = Math.min(this.app.screen.height, bounds.bottomY);
    if (!Number.isFinite(point.x) || !Number.isFinite(top) || !Number.isFinite(bottom)
      || point.x < bounds.leftX || point.x > bounds.rightX || bottom <= top) return;
    marker.moveTo(point.x, top).lineTo(point.x, bottom).stroke({ color: '#d33b68', width: 2 });
  }

  private getPlotBoundsInOverlay() {
    const yAxisStart = this.yAxis.getAxisStart();
    const yAxisEnd = this.yAxis.getAxisEnd();
    const xAxisEnd = this.xAxis.getAxisEnd();
    if (!yAxisStart || !yAxisEnd || !xAxisEnd) {
      return null;
    }
    return computePlotBoundsInOverlay({
      yAxisStart: yAxisStart as { x: number; y: number },
      yAxisEnd: yAxisEnd as { x: number; y: number },
      xAxisEnd: xAxisEnd as { x: number; y: number },
      yAxisToGlobal: (p) => this.yAxis.toGlobal(p),
      xAxisToGlobal: (p) => this.xAxis.toGlobal(p),
      overlayToLocal: (p) => this.overlayRoot.toLocal(p),
    });
  }

  /**
   * Lignes du graphe en pixels écran relatifs au canevas (pixels CSS, origine
   * en haut à gauche) : zone du tracé et lignes de haut en bas (titres de
   * groupe et catégories), après zoom, déplacement et étirement des axes.
   * Les catégories masquées, en arrière-plan ou en trait vertical n'ont pas de
   * ligne. `null` avant le premier dessin réussi ou après destruction.
   * Lecture seule : ne déclenche aucun rendu.
   */
  public getRowLayout(): GraphRowLayout | null {
    if (!this.isSceneReadable() || !this.overlayRoot || !this.yAxis) {
      return null;
    }
    const bounds = this.getPlotBoundsInOverlay();
    if (!bounds) return null;
    const toScreenY = (worldY: number) => this.worldYToScreen(worldY);
    const rows = this.yAxis.getRowExtents().map((row) => {
      const a = toScreenY(row.top);
      const b = toScreenY(row.top + row.height);
      return { ...row, top: Math.min(a, b), height: Math.abs(b - a) };
    });
    return {
      plot: { left: bounds.leftX, right: bounds.rightX, top: bounds.topY, bottom: bounds.bottomY },
      rows,
    };
  }

  /** Vrai si les positions de la scène peuvent être lues, y compris par les calques à la fin d'un dessin. */
  private isSceneReadable(): boolean {
    return this.isInitialized && (this.hasCommittedWorld || this.committingWorld);
  }

  private worldYToScreen(worldY: number): number {
    return this.overlayRoot.toLocal(this.yAxis.toGlobal({ x: 0, y: worldY })).y;
  }

  /**
   * Émet `layout` (avec `getRowLayout()`) à la prochaine image d'animation,
   * une seule fois par image. Sans écouteur, ne fait rien.
   */
  private scheduleLayoutEmit(): void {
    if (this.layoutEmitRafId !== null || this.isDestroyed) return;
    const events = this.events as { listenerCount?: (event: string) => number };
    if (typeof events.listenerCount !== 'function' || events.listenerCount('layout') === 0) return;
    if (typeof requestAnimationFrame !== 'function') return;
    this.layoutEmitRafId = requestAnimationFrame(() => {
      this.layoutEmitRafId = null;
      // Pendant un export, la vue est temporaire : la fin de l'export réémet.
      if (this.exportInProgress) return;
      const layout = this.getRowLayout();
      if (layout) this.events.emit('layout', layout);
    });
  }

  private cancelLayoutEmitRaf(): void {
    if (this.layoutEmitRafId !== null) {
      if (typeof cancelAnimationFrame === 'function') cancelAnimationFrame(this.layoutEmitRafId);
      this.layoutEmitRafId = null;
    }
  }

  private setViewportTransform(
    transform: { scale?: number; x?: number; y?: number },
    options?: { emitZoom?: boolean; skipRender?: boolean; skipLabelRefresh?: boolean },
  ): void {
    const baseScale = transform.scale ?? this.zoomState.scale;
    const clamp = this.usesAxisLabelBounds()
      ? (viewport: ViewportState, world: WorldBounds, canvas: { width: number; height: number }) =>
        clampAxisLabelViewport(viewport, world, canvas, this.getAxisLabelDescriptors(), this.verticalAlign)
      : (viewport: ViewportState, world: WorldBounds, canvas: { width: number; height: number }) =>
        clampViewport(viewport, world, canvas, undefined, this.verticalAlign);
    const clamped = clamp(
      {
        scaleX: baseScale * this.axisStretch.x,
        scaleY: baseScale * this.axisStretch.y,
        x: transform.x ?? this.viewport.x,
        y: transform.y ?? this.viewport.y,
      },
      this.worldBounds,
      this.getCanvasSize(),
    );

    this.zoomState.scale = baseScale;
    this.zoomState.x = clamped.x;
    this.zoomState.y = clamped.y;
    this.viewport.scale.set(clamped.scaleX, clamped.scaleY);
    this.viewport.x = clamped.x;
    this.viewport.y = clamped.y;
    this.updateWorldTransforms();
    // Pan/zoom changes world→overlay mapping; clear stale crosshair until the
    // user moves the pointer again.
    this.hoverLayer.clear();
    this.scheduleLayoutEmit();

    if (options?.emitZoom !== false) {
      this.events.emit('zoom', baseScale);
      this.updateTimeScale();
    }

    if (!options?.skipRender) {
      this.scheduleViewportPaint(!options?.skipLabelRefresh);
    } else if (!options?.skipLabelRefresh) {
      this.refreshAxisLabelOverlay();
    }
  }

  private setupZoomAndPan() {
    this.app.canvas.style.cursor = GRAPH_CANVAS_CURSOR_IDLE;
    if (!this.isInteractive) {
      this.app.canvas.style.touchAction = 'auto';
      return;
    }
    this.app.canvas.style.touchAction = 'none'; // Important pour mobile

    const wheelHandler = (evt: WheelEvent) => {
      const target = evt.target as HTMLElement;
      if (target && target.closest('.q-splitter__separator, .q-avatar')) {
        return;
      }

      evt.preventDefault();
      if (this.tools?.controller.isHeld()) return;

      const rect = this.app.canvas.getBoundingClientRect();
      const mouseX = evt.clientX - rect.left;
      const mouseY = evt.clientY - rect.top;

      if (this.wheelZoomsTimeRange) {
        const requested = this.wheelTimeRangeAt(mouseX, mouseY, evt.deltaY);
        if (requested !== undefined) this.events.emit('wheelTimeRange', requested);
        return;
      }

      const worldPos = this.viewport.toLocal({ x: mouseX, y: mouseY } as any);

      const zoomFactor = evt.deltaY > 0 ? 0.9 : 1.1;
      const newScale = Math.max(
        this.zoomState.minScale,
        Math.min(this.zoomState.maxScale, this.zoomState.scale * zoomFactor)
      );

      const anchored = anchorZoomTranslation(
        mouseX,
        mouseY,
        worldPos.x,
        worldPos.y,
        newScale,
        this.axisStretch,
      );

      this.moveViewByHand(() => this.setViewportTransform({
        scale: newScale,
        x: anchored.x,
        y: anchored.y,
      }));
    };

    // Support souris (desktop), touch et stylet pour mobile.
    // Un seul jeu d'écouteurs (Pointer Events) gère la souris ET le tactile :
    // ajouter aussi les écouteurs "mouse*" en parallèle faisait traiter deux
    // fois chaque mouvement pendant un glissé (double transform, double
    // rendu), d'où la sensation de saccade au clic-glissé.
    const pointerDownHandler = (evt: PointerEvent) => {
      const target = evt.target as HTMLElement;
      if (target && target.closest('.q-splitter__separator, .q-avatar')) {
        return;
      }

      if (this.tools?.controller.pointerDown(evt)) {
        evt.preventDefault();
        return;
      }

      this.plotClickTracker.down(evt);

      if (evt.pointerType === 'touch') {
        this.zoomState.isPanning = true;
        this.zoomState.panStartX = evt.clientX - this.zoomState.x;
        this.zoomState.panStartY = evt.clientY - this.zoomState.y;
        this.app.canvas.style.cursor = GRAPH_CANVAS_CURSOR_PANNING;
        evt.preventDefault();
      } else if (evt.pointerType === 'mouse' && evt.button === 0) {
        this.zoomState.isPanning = true;
        this.zoomState.panStartX = evt.clientX - this.zoomState.x;
        this.zoomState.panStartY = evt.clientY - this.zoomState.y;
        this.app.canvas.style.cursor = GRAPH_CANVAS_CURSOR_PANNING;
        evt.preventDefault();
      }
    };

    const pointerMoveHandler = (evt: PointerEvent) => {
      if (this.tools?.controller.pointerMove(evt)) {
        evt.preventDefault();
        return;
      }

      this.plotClickTracker.move(evt);
      const target = evt.target as HTMLElement;
      if (target && target.closest('.q-splitter__separator, .q-avatar')) {
        if (this.zoomState.isPanning) {
          this.zoomState.isPanning = false;
          this.app.canvas.style.cursor = GRAPH_CANVAS_CURSOR_IDLE;
        }
        return;
      }

      if (this.zoomState.isPanning) {
        if (!this.tools?.controller.isPanSuspended()) {
          this.moveViewByHand(() => this.setViewportTransform(
            {
              x: evt.clientX - this.zoomState.panStartX,
              y: evt.clientY - this.zoomState.panStartY,
            },
            { emitZoom: false },
          ));
        }
        evt.preventDefault();
      } else if (evt.pointerType === 'mouse') {
        this.app.canvas.style.cursor = this.resolveIdleCursor(evt.clientX, evt.clientY);
        this.hoverLayer.syncDismissWithPointer(evt.clientX, evt.clientY);
        if (this.getTool() !== 'annotate') {
          this.tools?.tooltips.hover(this.clientToScreen(evt.clientX, evt.clientY));
        }
      }
    };

    const pointerUpHandler = (evt: PointerEvent) => {
      const toolHandlesTap = this.tools?.controller.handlesTaps() ?? false;
      if (this.tools?.controller.pointerUp(evt)) {
        evt.preventDefault();
        return;
      }

      const click = this.plotClickTracker.up(evt);
      if (evt.pointerType === 'touch' || evt.pointerType === 'mouse') {
        this.zoomState.isPanning = false;
        this.app.canvas.style.cursor = evt.pointerType === 'mouse'
          ? this.resolveIdleCursor(evt.clientX, evt.clientY)
          : GRAPH_CANVAS_CURSOR_IDLE;
        evt.preventDefault();
      }
      if (click && !toolHandlesTap &&
        !this.tools?.tooltips.toggle(this.clientToScreen(click.clientX, click.clientY), evt.pointerType)) {
        this.emitPlotClickAt(click.clientX, click.clientY);
      }
    };

    const pointerCancelHandler = (evt: PointerEvent) => {
      this.plotClickTracker.cancel();
      this.tools?.controller.pointerCancel(evt);
      pointerUpHandler(evt);
    };

    const pointerLeaveHandler = (evt: PointerEvent) => {
      this.tools?.controller.pointerLeave(evt);
      if (this.getTool() !== 'annotate') this.tools?.tooltips.hover(null);
      this.plotClickTracker.cancel();
      this.zoomState.isPanning = false;
      this.app.canvas.style.cursor = 'default';
      // Canvas exit: Pixi hit-area pointerleave alone does not cover leaving
      // the element. syncHoverDismissWithPointer covers leave-to-axes.
      this.hoverLayer.dismiss();
    };

    // =========================================================================
    // TOUCH EVENTS - Pour le pinch-to-zoom et pan tactile
    // =========================================================================
    
    const getTouchDistance = (touch1: Touch, touch2: Touch): number => {
      const dx = touch2.clientX - touch1.clientX;
      const dy = touch2.clientY - touch1.clientY;
      return Math.sqrt(dx * dx + dy * dy);
    };

    const getTouchCenter = (touch1: Touch, touch2: Touch): { x: number; y: number } => {
      return {
        x: (touch1.clientX + touch2.clientX) / 2,
        y: (touch1.clientY + touch2.clientY) / 2,
      };
    };

    const touchStartHandler = (evt: TouchEvent) => {
      evt.preventDefault();
      if (evt.touches.length > 1) this.tools?.controller.cancelGesture();
      if (this.tools?.controller.isHeld()) return;

      if (evt.touches.length === 1) {
        // Un seul doigt = pan
        const touch = evt.touches[0];
        const rect = this.app.canvas.getBoundingClientRect();
        const touchX = touch.clientX - rect.left;
        const touchY = touch.clientY - rect.top;
        
        this.zoomState.isPanning = true;
        this.zoomState.panStartX = touch.clientX - this.zoomState.x;
        this.zoomState.panStartY = touch.clientY - this.zoomState.y;
        this.zoomState.isPinching = false;
      } else if (evt.touches.length === 2) {
        // Deux doigts = pinch-to-zoom
        const touch1 = evt.touches[0];
        const touch2 = evt.touches[1];
        
        const distance = getTouchDistance(touch1, touch2);
        const center = getTouchCenter(touch1, touch2);
        const rect = this.app.canvas.getBoundingClientRect();
        
        this.zoomState.lastPinchDistance = distance;
        this.zoomState.lastPinchCenter = {
          x: center.x - rect.left,
          y: center.y - rect.top,
        };
        this.zoomState.isPinching = true;
        this.zoomState.isPanning = false;
        this.plotClickTracker.cancel();
      }
    };

    const touchMoveHandler = (evt: TouchEvent) => {
      evt.preventDefault();
      
      if (evt.touches.length === 1 && this.zoomState.isPanning && !this.zoomState.isPinching) {
        // Pan avec un doigt
        if (this.tools?.controller.isPanSuspended()) return;
        const touch = evt.touches[0];
        this.moveViewByHand(() => this.setViewportTransform(
          {
            x: touch.clientX - this.zoomState.panStartX,
            y: touch.clientY - this.zoomState.panStartY,
          },
          { emitZoom: false },
        ));
      } else if (evt.touches.length === 2 && this.zoomState.isPinching) {
        // Pinch-to-zoom avec deux doigts
        const touch1 = evt.touches[0];
        const touch2 = evt.touches[1];
        
        const distance = getTouchDistance(touch1, touch2);
        const center = getTouchCenter(touch1, touch2);
        const rect = this.app.canvas.getBoundingClientRect();
        const centerX = center.x - rect.left;
        const centerY = center.y - rect.top;
        
        if (this.zoomState.lastPinchDistance > 0) {
          const scaleChange = distance / this.zoomState.lastPinchDistance;
          const newScale = Math.max(
            this.zoomState.minScale,
            Math.min(this.zoomState.maxScale, this.zoomState.scale * scaleChange)
          );
          
          // Convertir la position du centre en coordonnées monde
          const worldPos = this.viewport.toLocal({ x: centerX, y: centerY } as any);

          const anchored = anchorZoomTranslation(
            centerX,
            centerY,
            worldPos.x,
            worldPos.y,
            newScale,
            this.axisStretch,
          );

          this.moveViewByHand(() => this.setViewportTransform({
            scale: newScale,
            x: anchored.x,
            y: anchored.y,
          }));
        }
        
        this.zoomState.lastPinchDistance = distance;
        this.zoomState.lastPinchCenter = { x: centerX, y: centerY };
      }
    };

    const touchEndHandler = (evt: TouchEvent) => {
      evt.preventDefault();
      
      if (evt.touches.length === 0) {
        // Tous les doigts levés
        this.zoomState.isPanning = false;
        this.zoomState.isPinching = false;
        this.zoomState.lastPinchDistance = 0;
      } else if (evt.touches.length === 1) {
        // Passage de 2 doigts à 1 doigt = passer en mode pan
        const touch = evt.touches[0];
        this.zoomState.isPanning = true;
        this.zoomState.isPinching = false;
        this.zoomState.panStartX = touch.clientX - this.zoomState.x;
        this.zoomState.panStartY = touch.clientY - this.zoomState.y;
        this.zoomState.lastPinchDistance = 0;
      }
    };

    this.app.canvas.addEventListener('wheel', wheelHandler, { passive: false });

    // Pointer events (couvrent souris, tactile et stylet en un seul chemin)
    this.app.canvas.addEventListener('pointerdown', pointerDownHandler);
    this.app.canvas.addEventListener('pointermove', pointerMoveHandler);
    this.app.canvas.addEventListener('pointerup', pointerUpHandler);
    this.app.canvas.addEventListener('pointercancel', pointerCancelHandler);
    this.app.canvas.addEventListener('pointerleave', pointerLeaveHandler);

    // Touch events (mobile) — pour le pinch-to-zoom, non couvert par Pointer Events
    this.app.canvas.addEventListener('touchstart', touchStartHandler, { passive: false });
    this.app.canvas.addEventListener('touchmove', touchMoveHandler, { passive: false });
    this.app.canvas.addEventListener('touchend', touchEndHandler, { passive: false });
    this.app.canvas.addEventListener('touchcancel', touchEndHandler, { passive: false });

    (this.app.canvas as any)._zoomPanHandlers = {
      wheel: wheelHandler,
      pointerdown: pointerDownHandler,
      pointermove: pointerMoveHandler,
      pointerup: pointerUpHandler,
      pointercancel: pointerCancelHandler,
      pointerleave: pointerLeaveHandler,
      touchstart: touchStartHandler,
      touchmove: touchMoveHandler,
      touchend: touchEndHandler,
      touchcancel: touchEndHandler,
    };
  }

  private createTools(): GraphTools {
    const layer = new Container();
    layer.eventMode = 'none';
    const host = this.createToolHost(layer);
    const annotations = new AnnotationOverlay(host);
    const ghost = new GhostOverlay(host);
    const tooltips = new AnnotationTooltips(annotations);
    const adjust = new AdjustTool(host);
    const annotate = new AnnotateTool(host, annotations);
    const annotationSlot = new Container();
    annotationSlot.addChild(annotations.container);
    const ghostSlot = new Container();
    ghostSlot.addChild(ghost.container);
    const controller = new ToolController(
      {
        getCanvas: () => this.viewCanvas,
        onHeld: () => {
          this.zoomState.isPanning = false;
          this.plotClickTracker.cancel();
          this.hoverLayer.dismiss();
          this.updateHoverSuppression();
          this.applyRestingCursor();
        },
        onReleased: () => {
          this.updateHoverSuppression();
          this.applyRestingCursor();
        },
      },
      { adjust, annotate },
    );
    return {
      controller, adjust, annotate, annotations, tooltips, ghost, annotationSlot, ghostSlot, layer,
    };
  }

  /** Ce que les outils et leurs calques voient du graphe, en pixels écran. */
  private createToolHost(layer: Container): GraphToolHost {
    return {
      overlayRoot: layer,
      isInteractive: () => this.isInteractive,
      getContext: () => (this.isSceneReadable() ? this.graphEngine.buildContext() : null),
      getRowLayout: () => this.getRowLayout(),
      getPlotArea: () => this.getPlotArea(),
      getCanvasSize: () => this.getCanvasSize(),
      timeToX: (ms) => this.timeToScreenX(ms),
      xToTime: (x) => this.screenXToTime(x),
      msPerPixel: () => this.getMsPerPixel(),
      getRowAnchor: (categoryId, observableName) => this.getRowAnchor(categoryId, observableName),
      hitTestPlot: (x, y) => {
        if (!this.isSceneReadable()) return null;
        const point = this.plot.toLocal({ x, y });
        return this.hitTestPlotPoint({ x: point.x, y: point.y });
      },
      getSeriesColor: (categoryId, observableName) => {
        const ctx = this.graphEngine?.buildContext();
        const category = ctx?.getCategoryById(categoryId);
        if (!ctx || !category) return resolveGraphColor(null);
        return resolveGraphColor(observableName
          ? ctx.getObservablePreferences(category, observableName)
          : category.graphPreferences);
      },
      getSeriesStyle: (categoryId, observableName) => this.getSeriesStyle(categoryId, observableName),
      getOpenStateEndMs: () => {
        const end = buildOpenStateEndReading(
          this.lastObservation?.readings ?? [], this.graphRenderOptions.drawOpenStates,
        );
        return end && new Date(end.dateTime).getTime();
      },
      formatTime: (ms) => this.hoverLayer.formatHoverTimeLabel(new Date(ms)),
      getBackgroundColor: () => GRAPH_BACKGROUND_COLOR,
      getFontSize: () => normalizeAxisFontSize(this.graphRenderOptions.yAxisFontSize),
      requestRender: () => {
        if (this.isInitialized) this.scheduleViewportPaint(false);
      },
      emit: (event, payload) => {
        this.events.emit(event, payload);
      },
      setCursor: (cursor) => {
        this.toolCursor = cursor;
        if (!this.zoomState.isPanning) this.applyRestingCursor();
      },
      setHoverSuppressed: (suppressed) => {
        if (suppressed === this.hoverSuppressedByTool) return;
        this.hoverSuppressedByTool = suppressed;
        this.updateHoverSuppression();
      },
      takeGesture: (pointerId) => this.tools?.controller.takeGesture(pointerId) ?? false,
      holdGesture: (pointerId) => this.tools?.controller.holdGesture(pointerId),
      releaseHold: (pointerId) => this.tools?.controller.releaseHold(pointerId),
      toggleTooltip: (pointer) => this.tools?.tooltips.toggle(pointer, pointer.pointerType) ?? false,
    };
  }

  /** Point client en pixels écran relatifs au canevas. */
  private clientToScreen(clientX: number, clientY: number): { x: number; y: number } {
    const rect = this.app.canvas.getBoundingClientRect();
    return { x: clientX - rect.left, y: clientY - rect.top };
  }

  /** Voir `GraphToolHost.getPlotArea`. */
  private getPlotArea(): ScreenRect | null {
    if (!this.isSceneReadable()) return null;
    const plot = this.getPlotBoundsInOverlay();
    const visible = this.getFriezeLabelBounds();
    if (!plot || !visible) return null;
    const area = {
      left: visible.minX,
      right: visible.maxX,
      top: Math.max(plot.topY, visible.minY),
      bottom: Math.min(plot.bottomY, visible.maxY),
    };
    return area.right > area.left && area.bottom > area.top ? area : null;
  }

  /** Mêmes épaisseurs que `SeriesLayer` et `FriezeLayer`, à l'échelle de l'écran. */
  private getSeriesStyle(categoryId: string, observableName: string): SeriesStyle {
    const ctx = this.graphEngine.buildContext();
    const category = ctx.getCategoryById(categoryId);
    const prefs = category && ctx.getObservablePreferences(category, observableName);
    const pattern = prefs?.backgroundPattern ?? category?.graphPreferences?.backgroundPattern;
    const discrete = category?.action === ProtocolItemActionEnum.Discrete;
    return {
      // Un point garde sa forme quand les axes sont étirés, pas l'épaisseur d'un trait.
      width: (prefs?.strokeWidth ?? (discrete ? 4 : 2)) *
        (discrete ? this.zoomState.scale : this.viewport.scale.y),
      solid: !pattern || pattern === BackgroundPatternEnum.Solid,
    };
  }

  /** Abscisse écran d'un instant, `null` sans échelle de temps. */
  private timeToScreenX(ms: number): number | null {
    if (!Number.isFinite(ms) || !this.isSceneReadable() || !this.xAxis.getDataTimeBounds()) return null;
    const worldX = this.xAxis.getPosFromDateTime(new Date(ms));
    return this.overlayRoot.toLocal(this.plot.toGlobal({ x: worldX, y: 0 })).x;
  }

  private screenXToTime(x: number): number | null {
    // Échelle nulle (chronique sans durée) : une abscisse ne désigne aucun instant.
    if (!Number.isFinite(x) || this.getMsPerPixel() === null) return null;
    return this.xAxis.getDateTimeFromPos(this.plot.toLocal({ x, y: 0 }).x).getTime();
  }

  /** Durée d'un pixel à l'écran, zoom compris ; `null` sans échelle de temps. */
  public getMsPerPixel(): number | null {
    const origin = this.timeToScreenX(0);
    // Mesuré sur un jour : les instants sont arrondis à la milliseconde.
    const spanMs = 86_400_000;
    const end = this.timeToScreenX(spanMs);
    if (origin === null || end === null) return null;
    const perPixel = spanMs / Math.abs(end - origin);
    return Number.isFinite(perPixel) ? perPixel : null;
  }

  private getRowAnchor(categoryId: string, observableName?: string | null): RowAnchor | null {
    if (!this.isSceneReadable()) return null;
    // Demandé pour chaque relevé ou annotation, à chaque déplacement : le
    // calcul n'est refait qu'après un dessin.
    const key = JSON.stringify([categoryId, observableName || null]);
    let anchor = this.rowAnchors.get(key);
    if (anchor === undefined) {
      anchor = computeRowAnchor(
        this.graphEngine.buildContext(), this.yAxis.getRowExtents(), categoryId, observableName,
      );
      this.rowAnchors.set(key, anchor);
    }
    return anchor && {
      ...anchor,
      y: this.worldYToScreen(anchor.y),
      top: this.worldYToScreen(anchor.top),
      bottom: this.worldYToScreen(anchor.bottom),
    };
  }

  /** Curseur hors déplacement du graphe, sans position de pointeur connue. */
  private applyRestingCursor(): void {
    if (this.viewCanvas) this.viewCanvas.style.cursor = this.toolCursor ?? GRAPH_CANVAS_CURSOR_IDLE;
  }

  /** Le survol se tait pendant un export, pendant un geste tenu par un outil et sur une cible. */
  private updateHoverSuppression(): void {
    this.hoverLayer.setSuppressed(
      this.hoverSuppressedByExport || this.hoverSuppressedByTool || (this.tools?.controller.isHeld() ?? false),
    );
  }

  private applyToolRequests(tools: GraphTools): void {
    const requests = this.toolRequests;
    tools.adjust.setOptions(requests.adjustOptions);
    tools.adjust.setTargets(requests.adjustTargets);
    tools.ghost.setReadings(requests.ghostReadings);
    this.applyAnnotationRequests(tools);
    tools.annotate.setKind(requests.annotationKind);
    // Sans interaction, aucun geste n'arrive : le graphe reste en consultation.
    if (this.isInteractive) tools.controller.setTool(requests.tool);
  }

  private applyAnnotationRequests(tools: GraphTools): void {
    const { annotations, annotationsVisible, annotationsInteractive } = this.toolRequests;
    tools.annotations.setInteractive(this.isInteractive && annotationsInteractive);
    tools.annotations.setVisible(annotationsVisible);
    tools.annotations.setItems(annotations);
  }

  /** Affiche un changement de données d'outil sans reconstruire la scène. */
  private presentToolChange(sync: () => void): void {
    if (!this.isSceneReadable()) return;
    sync();
    this.scheduleViewportPaint(false);
  }

  /**
   * Outil du graphe : `view` (consulter, défaut), `adjust` ou `annotate`.
   * Changer d'outil annule le geste en cours. Sans effet sur un graphe non
   * interactif. Comme les autres réglages d'outil ci-dessous, valable avant
   * `init()` et gardé d'un `setData` à l'autre.
   */
  public setTool(tool: GraphToolId, options?: { annotationKind?: AnnotationToolKind }): void {
    this.toolRequests.tool = tool;
    if (options?.annotationKind) this.toolRequests.annotationKind = options.annotationKind;
    const tools = this.tools;
    if (!tools) return;
    tools.annotate.setKind(this.toolRequests.annotationKind);
    if (!this.isInteractive || tools.controller.getTool() === tool) return;
    this.toolCursor = null;
    tools.tooltips.close();
    tools.controller.setTool(tool);
    this.applyRestingCursor();
    this.presentToolChange(() => undefined);
  }

  /** Outil actif ; avant `init()`, celui qui le sera. */
  public getTool(): GraphToolId {
    return this.tools?.controller.getTool() ?? this.toolRequests.tool;
  }

  /** Cibles de l'outil Ajuster, `null` : rien à ajuster. */
  public setAdjustTargets(targets: AdjustTargets | null): void {
    this.toolRequests.adjustTargets = targets;
    const tools = this.tools;
    if (!tools) return;
    tools.adjust.setTargets(targets);
    // Pas un dessin de scène : un aperçu relâché attend toujours le sien.
    if (tools.controller.getTool() === 'adjust') {
      this.presentToolChange(() => tools.adjust.syncPositions());
    }
  }

  public setAdjustOptions(options: AdjustOptions): void {
    this.toolRequests.adjustOptions = options;
    this.tools?.adjust.setOptions(options);
  }

  /** Retire l'aperçu d'un ajustement relâché (écriture terminée ou refusée). */
  public clearAdjustPreview(): void {
    const tools = this.tools;
    if (!tools) return;
    tools.adjust.clearPreview();
    this.presentToolChange(() => undefined);
  }

  /** Cibles d'Ajuster en coordonnées client de la fenêtre ; vide hors de l'outil. */
  public getAdjustScreenTargets(): AdjustScreenTarget[] {
    const canvas = this.viewCanvas;
    if (!canvas || !this.tools) return [];
    const { left, top } = canvas.getBoundingClientRect();
    return this.tools.adjust.getScreenTargets()
      .map((target) => ({ ...target, x: target.x + left, y: target.y + top }));
  }

  /**
   * Annotations affichées. Une option absente garde sa valeur (vrai au
   * départ). `interactive: false` : les infobulles sont dessinées en bulles,
   * comme sur un graphe non interactif.
   */
  public setAnnotations(
    items: ResolvedAnnotation[],
    options?: { visible?: boolean; interactive?: boolean },
  ): void {
    const requests = this.toolRequests;
    requests.annotations = items;
    requests.annotationsVisible = options?.visible ?? requests.annotationsVisible;
    requests.annotationsInteractive = options?.interactive ?? requests.annotationsInteractive;
    this.updateAnnotations();
  }

  public setAnnotationsVisible(visible: boolean): void {
    this.toolRequests.annotationsVisible = visible;
    this.updateAnnotations();
  }

  private updateAnnotations(): void {
    const tools = this.tools;
    if (!tools) return;
    this.applyAnnotationRequests(tools);
    this.presentToolChange(() => tools.annotations.sync());
  }

  /** Tracé « Avant ajustement » : relevés d'origine superposés, `null` pour le retirer. */
  public setGhostReadings(readings: IReading[] | null): void {
    this.toolRequests.ghostReadings = readings;
    const tools = this.tools;
    if (!tools) return;
    tools.ghost.setReadings(readings);
    this.presentToolChange(() => tools.ghost.sync());
  }

  /**
   * Active le retour visuel de l'interaction avec le tracé (curseur pointeur
   * au-dessus d'une ligne cliquable). `plotClick` est émis dans tous les cas.
   */
  public setPlotInteraction(enabled: boolean): void {
    this.plotInteractionEnabled = enabled;
    if (!enabled && this.isInitialized && !this.zoomState.isPanning) {
      const canvas = this.viewCanvas;
      if (canvas && canvas.style.cursor === GRAPH_CANVAS_CURSOR_PLOT_ACTION) {
        canvas.style.cursor = GRAPH_CANVAS_CURSOR_IDLE;
      }
    }
  }

  public isPlotInteractionEnabled(): boolean {
    return this.plotInteractionEnabled;
  }

  /**
   * Test de position sur le tracé pour un point du repère du plot (monde).
   * `null` tant qu'aucune scène cohérente n'est affichée.
   */
  public hitTestPlotPoint(point: { x: number; y: number }): PlotHit | null {
    if (!this.isInitialized || !this.graphEngine || !this.hasCommittedWorld ||
        this.scenePaintState !== 'stable' || this.drawInProgress) {
      return null;
    }
    const ctx = this.graphEngine.buildContext();
    return hitTestPlot(
      { ...ctx, getDateTimeFromPos: (x: number) => this.xAxis.getDateTimeFromPos(x) },
      point,
    );
  }

  /** Test de position pour un point écran (coordonnées client du navigateur). */
  public hitTestAtClient(clientX: number, clientY: number): PlotHit | null {
    const canvas = this.viewCanvas;
    if (!canvas || !this.plot || !this.isInitialized) {
      return null;
    }
    const rect = canvas.getBoundingClientRect();
    const local = this.plot.toLocal({ x: clientX - rect.left, y: clientY - rect.top });
    return this.hitTestPlotPoint({ x: local.x, y: local.y });
  }

  /**
   * Événement (trait vertical ou son étiquette) sous un point écran
   * (coordonnées client), à quelques pixels près ; `null` sinon.
   */
  public hitTestEventAt(clientX: number, clientY: number): VerticalLineHit | null {
    const canvas = this.viewCanvas;
    if (!canvas || !this.plot || !this.isInitialized || !this.graphEngine || !this.hasCommittedWorld ||
        this.scenePaintState !== 'stable' || this.drawInProgress) {
      return null;
    }
    const rect = canvas.getBoundingClientRect();
    const ctx = this.graphEngine.buildContext();
    // Étiquette d'un trait (pixels du calque des étiquettes).
    const overlayPoint = this.overlayRoot.toLocal({ x: clientX - rect.left, y: clientY - rect.top });
    const fontSize = normalizeAxisFontSize(this.graphRenderOptions.yAxisFontSize);
    for (const placement of this.friezeLabelOverlay?.getPlacements() ?? []) {
      if (placement.placement !== 'line') continue;
      const halfWidth = (placement.text.length * fontSize * 0.6) / 2 + 2;
      const halfHeight = fontSize * 0.7 + 2;
      if (Math.abs(overlayPoint.x - placement.x) <= halfWidth && Math.abs(overlayPoint.y - placement.y) <= halfHeight) {
        const hit = verticalLineReadingById(ctx, placement.id);
        if (hit) return hit;
      }
    }
    // Le trait lui-même, à 5 px écran près.
    const local = this.plot.toLocal({ x: clientX - rect.left, y: clientY - rect.top });
    const scaleX = Math.abs(this.viewport?.scale?.x ?? 1) || 1;
    return hitTestVerticalLines(ctx, { x: local.x, y: local.y }, 5 / scaleX);
  }

  /** Vrai si un écran écoute `event` sur le moteur. */
  private hasListener(event: string): boolean {
    const events = this.events as { listenerCount?: (name: string) => number };
    return typeof events.listenerCount === 'function' && events.listenerCount(event) > 0;
  }

  private emitPlotClickAt(clientX: number, clientY: number): void {
    // Un écran qui écoute `eventClick` reçoit le clic sur un événement à la place.
    if (this.hasListener('eventClick')) {
      const eventHit = this.hitTestEventAt(clientX, clientY);
      if (eventHit) {
        const pointer: PlotClickPointer = { clientX, clientY };
        this.events.emit('eventClick', eventHit, pointer);
        return;
      }
    }
    const hit = this.hitTestAtClient(clientX, clientY);
    if (hit) {
      const pointer: PlotClickPointer = { clientX, clientY };
      this.events.emit('plotClick', hit, pointer);
    }
  }

  /**
   * Curseur au repos : celui de l'outil actif, sinon pointeur au-dessus d'une
   * ligne cliquable si l'hôte l'a demandé.
   */
  private resolveIdleCursor(clientX: number, clientY: number): string {
    if (this.toolCursor !== null) return this.toolCursor;
    if (!this.plotInteractionEnabled || this.tools?.controller.handlesTaps()) {
      return GRAPH_CANVAS_CURSOR_IDLE;
    }
    if (this.hasListener('eventClick') && this.hitTestEventAt(clientX, clientY)) {
      return GRAPH_CANVAS_CURSOR_PLOT_ACTION;
    }
    const hit = this.hitTestAtClient(clientX, clientY);
    return hit?.continuous ? GRAPH_CANVAS_CURSOR_PLOT_ACTION : GRAPH_CANVAS_CURSOR_IDLE;
  }

  private updateTimeScale() {
    // Le zoom caméra (molette, +/-) reste une loupe : il ne change pas les
    // graduations. La plage de temps visible passe par setTimeRange().
  }

  /**
   * Plage de temps visible sur l'axe X (zoom temporel, distinct du zoom
   * caméra). `null` = toute la chronique. La plage est ramenée dans les bornes
   * de données ; une plage invalide, de largeur nulle, hors données ou
   * couvrant toutes les données revient à `null`. Les graduations sont
   * recalculées sur la plage et les couches du monde sont découpées au tracé.
   * Émet `timeRange` avec la plage effective quand elle change.
   * `interactive` : la plage est en cours de réglage (poignée tenue) ; l'axe
   * garde alors son pas tant qu'il reste acceptable. Au relâchement sur la
   * même plage il reste tel quel s'il respecte la densité visée, sinon il est
   * redessiné une fois ; tout autre réglage le recalcule sans mémoire.
   * @returns la plage effective, après le redessin
   */
  public setTimeRange(
    range: GraphTimeRangeInput | null,
    options?: { redraw?: boolean; interactive?: boolean },
  ): Promise<{ start: Date; end: Date } | null> {
    this.pendingTimeRange = range ? { start: range.start, end: range.end } : null;
    if (!this.xAxis) {
      return Promise.resolve(null);
    }
    const previous = this.xAxis.getVisibleTimeRange();
    const effective = this.xAxis.setVisibleTimeRange(this.pendingTimeRange, {
      interactive: options?.interactive === true,
    });
    const changed = this.emitTimeRangeIfChanged(previous);
    // Fin d'un geste sur la même plage : redessiner seulement si le pas gardé
    // pendant le glissement laissait trop peu de libellés.
    const settled = options?.interactive !== true && this.xAxis.consumeTimeRangeSettle();
    if ((!changed && !settled) || options?.redraw === false || !this.isInitialized || !this.lastObservation) {
      return Promise.resolve(effective);
    }
    return this.draw().then(() => this.getTimeRange());
  }

  /** Plage de temps visible effective, ou `null` quand tout est affiché. */
  public getTimeRange(): { start: Date; end: Date } | null {
    return this.xAxis?.getVisibleTimeRange() ?? null;
  }

  /** Bornes de données de la chronique (START → dernier STOP), `null` sans relevés. */
  public getDataTimeBounds(): { start: Date; end: Date } | null {
    return this.xAxis?.getDataTimeBounds() ?? null;
  }

  private emitTimeRangeIfChanged(previous: { start: Date; end: Date } | null): boolean {
    const next = this.xAxis.getVisibleTimeRange();
    const same =
      previous === next ||
      (previous !== null &&
        next !== null &&
        previous.start.getTime() === next.start.getTime() &&
        previous.end.getTime() === next.end.getTime());
    if (same) return false;
    this.events.emit('timeRange', next);
    return true;
  }

  /** Lifts the visible time range for a « whole chronicle » export. */
  private prepareExportTimeRange(mode: 'visible' | 'full' | undefined): PrepareExportScene | undefined {
    if (mode !== 'full') return undefined;
    return () => {
      if (!this.xAxis?.setTimeRangeSuspended(true)) {
        this.xAxis?.setTimeRangeSuspended(false);
        return null;
      }
      return () => {
        this.xAxis?.setTimeRangeSuspended(false);
      };
    };
  }

  /**
   * Scène d'export : plage de temps (voir `prepareExportTimeRange`) et
   * noms des catégories et titres de groupe, toujours dessinés dans une image même quand l'écran
   * les masque (`hideCategoryLabels`).
   */
  private prepareExportScene(mode: 'visible' | 'full' | undefined): PrepareExportScene | undefined {
    const timeRange = this.prepareExportTimeRange(mode);
    if (!this.yAxis?.areLabelsHidden()) return timeRange;
    return () => {
      const restoreTimeRange = timeRange?.() ?? null;
      this.yAxis.setLabelsHidden(false);
      return () => {
        this.yAxis?.setLabelsHidden(true);
        restoreTimeRange?.();
      };
    };
  }

  /**
   * Calques d'outil pendant une capture : Ajuster, Annoter et le tracé
   * d'origine sont masqués ; les annotations passent en rendu d'export, ou
   * sont masquées si l'export n'en veut pas.
   */
  private prepareExportWithTools(
    mode: 'visible' | 'full' | undefined,
    withAnnotations: boolean,
  ): PrepareExportScene | undefined {
    const prepareScene = this.prepareExportScene(mode);
    const tools = this.tools;
    if (!tools) return prepareScene;
    return () => {
      const restoreTools = () => {
        if (this.isDestroyed) return;
        tools.layer.visible = true;
        tools.ghostSlot.visible = true;
        tools.annotationSlot.visible = true;
        tools.annotations.setExportMode(false);
      };
      let restoreScene: (() => void) | null = null;
      try {
        // La vue change le temps de l'export : un geste en cours n'a plus de sens.
        tools.controller.cancelGesture();
        tools.layer.visible = false;
        tools.ghostSlot.visible = false;
        tools.annotationSlot.visible = withAnnotations;
        tools.annotations.setExportMode(true);
        restoreScene = prepareScene?.() ?? null;
      } catch (error) {
        restoreTools();
        throw error;
      }
      return () => {
        try {
          restoreScene?.();
        } finally {
          restoreTools();
        }
      };
    };
  }

  public isEngineReady(): boolean {
    return this.isInitialized && !this.isDestroyed;
  }

  /**
   * Canvas only after init() has created the renderer. PixiJS v8 `app.canvas`
   * reads `renderer.canvas` and throws if accessed earlier.
   */
  private getInitializedCanvas(): HTMLCanvasElement | null {
    if (!this.isInitialized || this.isDestroyed) {
      return null;
    }
    if (this.viewCanvas) {
      return this.viewCanvas;
    }
    if (!this.app.renderer) {
      return null;
    }
    return (this.app.canvas as HTMLCanvasElement | undefined) ?? null;
  }

  public zoomIn() {
    if (!this.isInteractive) return;
    const canvas = this.getInitializedCanvas();
    if (!canvas) return;
    // Utiliser le centre de l'écran visible (viewport) plutôt que le centre du canvas bitmap
    const rect = canvas.getBoundingClientRect();
    const centerX = rect.width / 2;
    const centerY = rect.height / 2;
    const worldPos = this.viewport.toLocal({ x: centerX, y: centerY } as any);

    const newScale = Math.min(this.zoomState.maxScale, this.zoomState.scale * 1.2);

    const anchored = anchorZoomTranslation(
      centerX,
      centerY,
      worldPos.x,
      worldPos.y,
      newScale,
      this.axisStretch,
    );

    this.moveViewByHand(() => this.setViewportTransform({
      scale: newScale,
      x: anchored.x,
      y: anchored.y,
    }));
  }

  public zoomOut() {
    if (!this.isInteractive) return;
    const canvas = this.getInitializedCanvas();
    if (!canvas) return;
    // Utiliser le centre de l'écran visible (viewport) plutôt que le centre du canvas bitmap
    const rect = canvas.getBoundingClientRect();
    const centerX = rect.width / 2;
    const centerY = rect.height / 2;
    const worldPos = this.viewport.toLocal({ x: centerX, y: centerY } as any);

    const newScale = Math.max(this.zoomState.minScale, this.zoomState.scale * 0.8);

    const anchored = anchorZoomTranslation(
      centerX,
      centerY,
      worldPos.x,
      worldPos.y,
      newScale,
      this.axisStretch,
    );

    this.moveViewByHand(() => this.setViewportTransform({
      scale: newScale,
      x: anchored.x,
      y: anchored.y,
    }));
  }

  public resetView(): Promise<void> {
    if (!this.isInteractive || !this.isInitialized) {
      return Promise.resolve();
    }
    this.axisStretch.x = 1;
    this.axisStretch.y = 1;
    const stretch = { x: 1, y: 1 };
    this.yAxis?.setAxisStretch(stretch);
    this.xAxis?.setAxisStretch(stretch);
    this.dataArea?.setAxisStretch(stretch);
    this.needsInitialFit = true;
    return this.draw().then(() => {
      this.layoutFitPending = false;
      this.setViewMoved(false);
    });
  }

  public getZoomLevel(): number {
    return this.zoomState.scale;
  }

  /** Vrai si la vue (zoom caméra, déplacement) a été changée à la main depuis le dernier cadrage. */
  public isViewMoved(): boolean {
    return this.viewMoved;
  }

  /**
   * Recadre la vue (zoom caméra et déplacement) comme à l'ouverture, sans
   * toucher à l'étirement des axes ni à la plage de temps.
   */
  public fitView(): Promise<void> {
    if (!this.isInteractive || !this.isInitialized) {
      return Promise.resolve();
    }
    this.needsInitialFit = true;
    return this.draw();
  }

  /**
   * Place verticale d'un graphe moins haut que le canevas : `center`
   * (défaut) ou `top` (ancré en haut, sans saut quand une ligne s'ajoute).
   * Option d'écran ; la vue est recadrée au prochain dessin.
   */
  public setVerticalAlign(verticalAlign: VerticalAlign): void {
    if (this.verticalAlign === verticalAlign) return;
    this.verticalAlign = verticalAlign;
    if (!this.isInteractive || !this.isInitialized || !this.lastObservation) return;
    this.needsInitialFit = true;
    void this.draw().catch(() => undefined);
  }

  /**
   * Noms des traits verticaux (événements) affichés même quand les
   * étiquettes de frise (`graphFriezeLabels`) sont éteintes. Option
   * d'écran, faux par défaut.
   */
  public setVerticalLineLabelsAlways(enabled: boolean): void {
    if (this.verticalLineLabelsAlways === enabled) return;
    this.verticalLineLabelsAlways = enabled;
    if (this.isInitialized && this.hasCommittedWorld) this.syncFriezeLabelOverlay();
  }

  /** Molette : la plage de temps resserrée ou élargie autour du pointeur. */
  public setWheelZoomsTimeRange(enabled: boolean): void {
    this.wheelZoomsTimeRange = enabled;
  }

  private setViewMoved(moved: boolean): void {
    if (this.viewMoved === moved) return;
    this.viewMoved = moved;
    this.events.emit('viewMoved', moved);
  }

  /** Geste de la personne sur la vue : marque la vue changée si elle a bougé. */
  private moveViewByHand(move: () => void): void {
    const before = { scale: this.zoomState.scale, x: this.zoomState.x, y: this.zoomState.y };
    move();
    if (Math.abs(before.scale - this.zoomState.scale) > 1e-6
      || Math.abs(before.x - this.zoomState.x) > 0.5 || Math.abs(before.y - this.zoomState.y) > 0.5) {
      this.setViewMoved(true);
    }
  }

  /**
   * Plage de temps demandée par un cran de molette en (`x`, `y`) écran
   * relatifs au canevas : resserrée (`deltaY` < 0) ou élargie autour de
   * l'instant sous le pointeur, dans les bornes de données. `null` : toute la
   * chronique ; `undefined` : rien à demander (hors tracé, pas de données).
   */
  private wheelTimeRangeAt(x: number, y: number, deltaY: number): { start: Date; end: Date } | null | undefined {
    const data = this.getDataTimeBounds();
    if (!data || !this.plot || !this.xAxis) return undefined;
    const dataStart = data.start.getTime();
    const dataEnd = data.end.getTime();
    const dataSpan = dataEnd - dataStart;
    if (!(dataSpan > 0)) return undefined;
    const current = this.getTimeRange();
    const start = current ? current.start.getTime() : dataStart;
    const end = current ? current.end.getTime() : dataEnd;
    const local = this.plot.toLocal({ x, y });
    const pointed = this.xAxis.getDateTimeFromPos(local.x)?.getTime();
    const pivot = Number.isFinite(pointed) ? Math.min(end, Math.max(start, pointed as number)) : (start + end) / 2;
    const factor = deltaY > 0 ? 1.25 : 0.8;
    const minSpan = Math.max(60_000, dataSpan / 2000);
    const span = Math.max(minSpan, (end - start) * factor);
    if (span >= dataSpan) return current ? null : undefined;
    const ratio = end > start ? (pivot - start) / (end - start) : 0.5;
    let nextStart = pivot - ratio * span;
    nextStart = Math.min(dataEnd - span, Math.max(dataStart, nextStart));
    return { start: new Date(nextStart), end: new Date(nextStart + span) };
  }

  /**
   * Étirement indépendant par axe (x = temps, y = catégories), appliqué
   * par-dessus le zoom uniforme existant (pan/molette/+-, inchangé).
   * Redessine les axes/données pour appliquer axisStretch aux marques monde
   * (ticks, frises) ; les labels d'axe sont en screen-space (AxisLabelOverlay).
   * Passer `{ redraw: false }` pour mettre à jour le stretch sans peindre
   * (redrawFromObservation appelle toujours draw() après setData).
   */
  public setAxisStretch(
    next: { x?: number; y?: number },
    options?: { redraw?: boolean },
  ): Promise<void> {
    const prevX = this.axisStretch.x;
    const prevY = this.axisStretch.y;

    if (typeof next.x === 'number' && Number.isFinite(next.x)) {
      this.axisStretch.x = Math.max(
        this.axisStretch.minStretch,
        Math.min(this.axisStretch.maxStretch, next.x),
      );
    }
    if (typeof next.y === 'number' && Number.isFinite(next.y)) {
      this.axisStretch.y = Math.max(
        this.axisStretch.minStretch,
        Math.min(this.axisStretch.maxStretch, next.y),
      );
    }

    if (this.axisStretch.x === prevX && this.axisStretch.y === prevY) {
      return Promise.resolve();
    }

    const stretch = { x: this.axisStretch.x, y: this.axisStretch.y };
    this.yAxis.setAxisStretch(stretch);
    this.xAxis.setAxisStretch(stretch);
    this.dataArea.setAxisStretch(stretch);

    if (!this.isInteractive) {
      return Promise.resolve();
    }
    if (options?.redraw === false) {
      return Promise.resolve();
    }
    return this.draw();
  }

  public getAxisStretch(): { x: number; y: number } {
    return { x: this.axisStretch.x, y: this.axisStretch.y };
  }

  /**
   * Exporte le graphique sous forme d'image (data URL)
   * @param format - Format de l'image : 'png' ou 'jpeg'
   * @param quality - Qualité JPEG (0-1), ignoré pour PNG
   * @returns Data URL de l'image ou null si le canvas n'est pas disponible
   *
   * En mode interactif, le renderer vit à la taille CSS du canvas (plus
   * d'agrandissement à `requiredHeight`, sinon on réintroduirait la boucle de
   * redimensionnement A3). Pour que l'export capture quand même le graphe
   * complet (catégories qui dépassent la boîte CSS incluse), on agrandit
   * temporairement le renderer à la hauteur requise, on rend, on capture, puis
   * on restore la taille d'origine. Aucune écriture sur le DOM : le canvas
   * reste à 100% de son conteneur (la règle `height: 100% !important` de DCanvas
   * neutralise le `style.height` inline écrit par autoDensity), donc pas de
   * boucle ResizeObserver.
   */
  public async exportAsImage(
    format: 'png' | 'jpeg' = 'png',
    quality = 0.92,
    options: GraphImageExportOptions = {},
  ): Promise<string | null> {
    const snapshot = { ...options };
    return this.queueExport(() => this.exportPipeline.exportAsImage(
      format, quality, snapshot,
      this.prepareExportWithTools(snapshot.timeRange, snapshot.annotations !== false),
    ));
  }

  public async exportAsSvg(options: GraphSvgExportOptions = {}): Promise<SvgDocument | null> {
    const snapshot = { ...options };
    return this.queueExport(() => this.exportPipeline.capturePreparedScene(
      (stage) => {
        // Match renderer.extract's local-bounds frame, including labels that
        // extend outside the canvas (long Y labels and rotated X labels).
        const bounds = stage.getLocalBounds();
        return exportSvgScene(
          stage, Math.max(1, Math.floor(bounds.width)), Math.max(1, Math.floor(bounds.height)),
          new Set([this.hoverLayer.container]), { x: bounds.minX, y: bounds.minY },
        );
      },
      this.prepareExportWithTools(snapshot.timeRange, snapshot.annotations !== false),
    ));
  }

  private queueExport<T>(capture: () => Promise<T | null>): Promise<T | null> {
    const task = this.exportQueue.then(() => this.runExport(capture));
    this.exportQueue = task.then(
      () => undefined,
      () => undefined,
    );
    return task;
  }

  private async runExport<T>(capture: () => Promise<T | null>): Promise<T | null> {
    if (!this.isEngineReady() || !this.getInitializedCanvas()) {
      return null;
    }

    this.exportInProgress = true;
    try {
      return await capture();
    } finally {
      this.exportInProgress = false;
      if (this.isEngineReady()) this.consumePendingCanvasResizeAfterIdle();
      const tools = this.tools;
      if (tools) {
        this.presentToolChange(() => {
          tools.ghost.sync();
          tools.controller.sync();
        });
      }
      // L'export pose une vue temporaire : la disposition finale est la vue rétablie.
      this.scheduleLayoutEmit();
    }
  }

  public destroy() {
    this.isDestroyed = true;
    this.isInitialized = false;
    this.layoutFitPending = false;
    this.hasCommittedWorld = false;
    this.selectedReadingTime = null;
    this.teardownPixiResources();
  }

  /**
   * Idempotent teardown. Safe during in-flight init(): if the renderer is not
   * ready yet, a later init() continuation calls this again to destroy the
   * Application created after destroy() returned.
   */
  private teardownPixiResources(): void {
    try {
      this.renderScheduler.cancel();
      this.renderScheduler.bumpGeneration();
      this.drawFrameScheduled = false;
      this.cancelViewportPaintRaf();
      this.cancelLayoutEmitRaf();
      this.cancelContextRestoreRafs();
      this.cancelDrawFailureAutoRetryRaf();
      this.contextRestoring = false;
      const pendingResolvers = this.drawResolvers;
      this.drawResolvers = [];
      pendingResolvers.forEach((r) => r.resolve());

      this.teardownContextHandlers?.();
      this.teardownContextHandlers = null;

      const tools = this.tools;
      this.tools = null;
      if (tools) {
        tools.controller.destroy();
        tools.annotations.destroy();
        tools.ghost.destroy();
      }

      const dataArea = this.dataArea as DataArea | undefined;
      if (dataArea && !this.sceneTornDown) {
        this.sceneTornDown = true;
        this.axisLabelOverlay?.destroy();
        this.friezeLabelOverlay?.destroy();
        this.hoverLayer?.destroy();
        this.graphEngine?.clearAll?.();
        this.graphEngine?.clearPatternSprites();
      }
      const overlayRoot = this.overlayRoot as Container | undefined;
      if (overlayRoot) {
        overlayRoot.destroy({ children: true, context: true });
        this.overlayRoot = undefined as unknown as Container;
        this.selectedReadingMarker = null;
      }
      this.patternStore.evict();
      unbindPatternTextureStore(this.patternStore);

      const canvas = this.viewCanvas;
      if (canvas && (canvas as any)._zoomPanHandlers) {
        const handlers = (canvas as any)._zoomPanHandlers;
        canvas.removeEventListener('wheel', handlers.wheel);
        canvas.removeEventListener('pointerdown', handlers.pointerdown);
        canvas.removeEventListener('pointermove', handlers.pointermove);
        canvas.removeEventListener('pointerup', handlers.pointerup);
        canvas.removeEventListener('pointercancel', handlers.pointercancel);
        canvas.removeEventListener('pointerleave', handlers.pointerleave);
        canvas.removeEventListener('touchstart', handlers.touchstart);
        canvas.removeEventListener('touchmove', handlers.touchmove);
        canvas.removeEventListener('touchend', handlers.touchend);
        canvas.removeEventListener('touchcancel', handlers.touchcancel);
        delete (canvas as any)._zoomPanHandlers;
      }
      this.viewCanvas = null;

      this.events.removeAllListeners();
    } catch (error) {
      console.warn('[PixiApp] destroy cleanup failed:', error);
    }

    if (this.applicationDestroyed) {
      return;
    }
    if (!this.app.renderer) {
      return;
    }
    this.applicationDestroyed = true;
    try {
      this.app.destroy(false, PIXI_DESTROY_OWNED);
    } catch (error) {
      console.warn('[PixiApp] app.destroy failed:', error);
    }
  }
}
