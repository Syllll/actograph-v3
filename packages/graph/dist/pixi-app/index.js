import { Application, Container, EventEmitter, Graphics } from 'pixi.js';
import { xAxis } from './axis/x-axis';
import { YAxis } from './axis/y-axis';
import { DataArea } from './data-area';
import { filterReadingsForGraphDisplay } from '@actograph/core';
import { PIXI_DESTROY_OWNED } from '../utils/display-object.utils';
import { getGraphPausePeriods } from '../utils/pause-periods.utils';
import { getObservableGraphPreferences, hydrateProtocolItemsFromStringIfNeeded } from '../utils/protocol.utils';
import { bindPatternTextureStore, unbindPatternTextureStore } from '../lib/pattern-textures';
import { PatternTextureStore } from '../gpu/PatternTextureStore';
import { RenderScheduler } from '../engine/RenderScheduler';
import { DirtyRegistry } from '../engine/DirtyRegistry';
import { GraphEngine } from '../engine/GraphEngine';
import { toDrawErrorMessage } from '../engine/types';
import { ExportPipeline, } from '../engine/ExportPipeline';
import { exportSvgScene } from '../engine/svg-scene-exporter';
import { HoverLayer } from '../layers/HoverLayer';
import { AxisLabelOverlay } from '../layers/AxisLabelOverlay';
import { FriezeLabelOverlay } from '../layers/FriezeLabelOverlay';
import { collectFriezeLabelCandidates } from '../utils/frieze-label-layout.utils';
import { collectVerticalLineLabelCandidates } from '../utils/vertical-line.utils';
import { clampAxisLabelViewport, fitAxisLabelViewport } from '../utils/axis-label-viewport.utils';
import { computePlotBoundsInOverlay } from '../utils/hover-bounds.utils';
import { clampViewport, computeFitViewport, isDegenerateCanvasSize, preserveViewportOnResize, anchorZoomTranslation, } from '../utils/viewport.utils';
import { DEFAULT_GRAPH_RENDER_OPTIONS, hasGraphRenderOptionsChanged, normalizeAxisFontSize, normalizeGraphRenderOptions, isTimeFormatOnlyChange, normalizeGraphOpenStateEnd, } from '../types/graph-render-options';
import { GRAPH_CANVAS_CURSOR_IDLE, GRAPH_CANVAS_CURSOR_PANNING, GRAPH_CANVAS_CURSOR_PLOT_ACTION, } from '../utils/graph-cursor.constants';
import { PlotClickTracker } from '../utils/plot-click.utils';
import { hitTestPlot } from '../utils/plot-hit-test.utils';
import { canPaintPartial, canPaintResizePresent, isAuthoritativePaintReason, } from '../utils/scene-paint.utils';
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
export class PixiApp {
    get lastDrawErrors() {
        return this._lastDrawErrors;
    }
    constructor() {
        this.reserveAxisLabelSpace = false;
        this.selectedReadingTime = null;
        this.selectedReadingMarker = null;
        this.protocol = null;
        this.isInteractive = true;
        this.baseCanvasHeight = 0;
        this.teardownContextHandlers = null;
        /**
         * True only once `init()` a fini de créer le renderer PixiJS.
         * En v8, `app.canvas` lit `renderer.canvas` : y accéder avant init (ou après
         * destroy) lève "Cannot read properties of undefined (reading 'canvas')".
         */
        this.isInitialized = false;
        /** Canvas passé à init(); évite d'accéder à app.canvas après destroy. */
        this.viewCanvas = null;
        this.isDestroyed = false;
        this.applicationDestroyed = false;
        this.sceneTornDown = false;
        this.worldBounds = { width: 1, height: 1 };
        this.fitViewport = { scaleX: 1, scaleY: 1, x: 0, y: 0 };
        this.needsInitialFit = false;
        /** True until the first post-mount layout settle fit completes (interactive only). */
        this.layoutFitPending = false;
        this.pausePeriods = [];
        this.graphRenderOptions = { ...DEFAULT_GRAPH_RENDER_OPTIONS };
        this.exportInProgress = false;
        this.exportQueue = Promise.resolve();
        this.patternStore = new PatternTextureStore();
        this.renderScheduler = new RenderScheduler();
        this.drawFrameScheduled = false;
        this.drawResolvers = [];
        this.drawInProgress = false;
        /**
         * Serializes executeDrawBody. Must never await exportQueue while a caller is
         * already on this chain (deadlock with export). External draw() waits for
         * export OFF-chain, then enqueues the body.
         */
        this.drawChain = Promise.resolve();
        this.lastObservation = null;
        this.wasDegenerateCanvas = false;
        /** When true, executeDraw clears pattern textures after detaching sprites. */
        this.needsPatternTextureRefresh = false;
        /**
         * After WebGL context loss, cached pattern textures hold dead GPU resources
         * even if no sprites remain on stage; force a full cache clear on next draw.
         */
        this.forcePatternTextureClear = false;
        /**
         * Per-layer dirty/midDraw state. midDraw is true while a full draw has
         * started rebuilding and has not yet flushed a successful present.
         * requestRender must not present (and never rebuild) while any layer is
         * midDraw.
         */
        this.dirtyRegistry = new DirtyRegistry();
        this.contextRestoring = false;
        this.contextRestoreOuterRafId = null;
        this.contextRestoreInnerRafId = null;
        this.viewportPaintRafId = null;
        this.pendingViewportLabelRefresh = false;
        /**
         * Resize observed while executeDrawBody was mutating. Applied at the start
         * of the next draw (or in `finally` if it arrived mid-draw).
         */
        this.pendingCanvasResize = false;
        /**
         * After `renderer.resize()` / WebGL restore, Text GPU textures can go stale
         * (Windows/ANGLE). Next full label sync recreates the pool.
         */
        this.needsLabelTextureRefresh = false;
        /**
         * True after a successful world build has been presented *with* axis
         * stroke Graphics on the display buffers. Until then a resize or
         * requestRender must not present: last frame is still the empty init
         * paint, or series committed without axis lines.
         */
        this.hasCommittedWorld = false;
        /** Scene coherence for partial WebGL paints (hover/pan). */
        this.scenePaintState = 'stable';
        /** At most one auto-retry per failed draw until the next success. */
        this.drawFailureAutoRetryArmed = false;
        this.drawFailureAutoRetryRafId = null;
        /**
         * Plage de temps visible demandée avant init() (xAxis pas encore créé).
         * Appliquée dès la création de l'axe.
         */
        this.pendingTimeRange = null;
        /**
         * Émetteur d'événements : `zoom`, `timeRange`, `drawErrors`, `drawError`,
         * et `plotClick` (charge utile `PlotHit`) sur un clic simple dans le tracé
         * (ni fin de glissement, ni pinch). `plotClick` est toujours émis ; sans
         * écouteur il n'a aucun effet.
         */
        this.events = new EventEmitter();
        /** Sépare les clics simples des gestes de pan et de pinch. */
        this.plotClickTracker = new PlotClickTracker();
        /**
         * L'hôte écoute `plotClick` pour agir sur le tracé : le curseur devient
         * alors un pointeur au-dessus d'une ligne cliquable. Désactivé par défaut.
         */
        this.plotInteractionEnabled = false;
        /** Erreurs de la dernière tentative de draw (catégories ou draw complet). */
        this._lastDrawErrors = [];
        this.zoomState = {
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
        this.axisStretch = {
            x: 1,
            y: 1,
            minStretch: 0.25,
            maxStretch: 4,
        };
        this.app = new Application();
        this.registerDirtyLayers();
    }
    registerDirtyLayers() {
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
    async init(options) {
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
                background: 'white',
                canvas: canvas, // PixiJS v8 : utiliser 'canvas' au lieu de 'view' (déprécié)
                width: width,
                height: height,
                resolution: Math.min(dpr, 2), // Cap HiDPI GPU fill; geometry unchanged via autoDensity
                autoDensity: true, // Ajuste automatiquement la densité
                preserveDrawingBuffer: false,
                // Explicit renders only: the default ticker would call app.render() every
                // frame and bypass drawInProgress / midDraw guards.
                autoStart: false,
                // ⚠️ PAS DE resizeTo - on contrôle les dimensions manuellement via DCanvas
                // Utiliser resizeTo causerait des conflits avec notre gestion des dimensions
            });
        }
        catch (error) {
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
        this.overlayRoot.addChild(this.friezeLabelOverlay.container);
        this.overlayRoot.addChild(this.axisLabelOverlay.container);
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
            setViewportTransform: (transform, options) => this.setViewportTransform(transform, options),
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
                this.hoverLayer.setSuppressed(suppressed);
                if (suppressed) {
                    this.hoverLayer.clear();
                }
            },
            resizeRenderer: (width, height) => this.resizeRenderer(width, height),
            presentCommittedScene: () => this.presentCommittedScene(),
        });
        this.viewport.addChild(this.plot);
        this.app.stage.addChild(this.viewport);
        this.app.stage.addChild(this.overlayRoot);
        this.dataArea.setHoverController(this.hoverLayer);
        this.dataArea.setWorldToOverlay((p) => this.overlayRoot.toLocal(this.dataArea.toGlobal(p)));
        this.hoverLayer.setBoundsDeps({
            getPlotBoundsInOverlay: () => this.getPlotBoundsInOverlay(),
            clientPointToOverlayLocal: (clientX, clientY) => {
                const canvas = this.app.canvas;
                if (!canvas) {
                    return null;
                }
                const rect = canvas.getBoundingClientRect();
                return this.overlayRoot.toLocal({
                    x: clientX - rect.left,
                    y: clientY - rect.top,
                });
            },
            getCanvas: () => this.app.canvas ?? null,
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
    paint(reason) {
        if (!this.isInitialized || !this.app.renderer) {
            return;
        }
        if (isAuthoritativePaintReason(reason)) {
            this.syncSelectedReadingMarker(reason === 'draw-complete');
            this.app.render();
            return;
        }
        if (reason === 'resize') {
            if (canPaintResizePresent({
                scenePaintState: this.scenePaintState,
                drawInProgress: this.drawInProgress,
                exportInProgress: this.exportInProgress,
                hasCommittedWorld: this.hasCommittedWorld,
            }) &&
                this.hasCommittedAxisStrokes()) {
                this.syncSelectedReadingMarker();
                this.app.render();
            }
            return;
        }
        if (!canPaintPartial({
            scenePaintState: this.scenePaintState,
            drawInProgress: this.drawInProgress,
            exportInProgress: this.exportInProgress,
            drawQueued: this.drawFrameScheduled,
            hasCommittedWorld: this.hasCommittedWorld,
        }) ||
            this.dirtyRegistry.isAnyUnsafeToPaint() ||
            !this.hasCommittedAxisStrokes()) {
            return;
        }
        this.syncSelectedReadingMarker();
        this.app.render();
    }
    cancelDrawFailureAutoRetryRaf() {
        if (this.drawFailureAutoRetryRafId !== null) {
            cancelAnimationFrame(this.drawFailureAutoRetryRafId);
            this.drawFailureAutoRetryRafId = null;
        }
    }
    scheduleDrawFailureAutoRetry() {
        if (this.drawFailureAutoRetryArmed ||
            !this.isInitialized ||
            this.contextRestoring) {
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
    resizeFromCanvas(options) {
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
    hasPendingCanvasResize() {
        return this.pendingCanvasResize;
    }
    shouldDeferCanvasResize() {
        return (this.contextRestoring ||
            this.drawInProgress ||
            this.scenePaintState === 'mutating' ||
            this.scenePaintState === 'failed' ||
            (this.isInteractive && !this.hasCommittedWorld));
    }
    /**
     * Applies the current CSS canvas size to the renderer. Does not defer:
     * callers must have checked `shouldDeferCanvasResize` or be inside a draw.
     */
    applyCanvasResizeFromDom(options) {
        const canvas = this.app.canvas;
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
        if (!Number.isFinite(width) ||
            !Number.isFinite(height) ||
            width > maxWidth ||
            height > maxHeight) {
            return false;
        }
        this.resizeRenderer(width, height);
        this.axisLabelOverlay?.setViewportSize(width);
        if (this.isInteractive) {
            this.updateWorldBounds();
            this.recalculateFitViewport();
            const clamped = this.usesAxisLabelBounds() ? this.viewport : preserveViewportOnResize({
                scaleX: this.zoomState.scale * this.axisStretch.x,
                scaleY: this.zoomState.scale * this.axisStretch.y,
                x: this.viewport.x,
                y: this.viewport.y,
            }, this.worldBounds, this.getCanvasSize());
            this.setViewportTransform({ scale: this.zoomState.scale, x: clamped.x, y: clamped.y }, {
                emitZoom: false,
                skipRender: true,
                skipLabelRefresh: true,
            });
            if (options.present) {
                // renderer.resize() invalidates Text GPU textures. Recreate from the
                // last committed tick labels before refilling the cleared canvas.
                this.syncAxisLabelOverlay();
                this.presentAfterResize();
            }
        }
        else if (!options.skipRender) {
            this.requestRender();
        }
        return true;
    }
    /**
     * Every GPU resize must mark label textures stale (Windows/ANGLE) and cancel
     * a pan/zoom rAF that would paint into the cleared buffer.
     */
    resizeRenderer(width, height) {
        this.app.renderer.resize(width, height);
        this.needsLabelTextureRefresh = true;
        this.cancelViewportPaintRaf();
    }
    /**
     * Refill the default framebuffer after `renderer.resize()`. Does not rebuild
     * the scene; a coalesced full draw should follow for layout-correct axes.
     */
    presentAfterResize() {
        this.paint('resize');
    }
    /** Authoritative present (export grow/restore) — ignores exportInProgress. */
    presentCommittedScene() {
        this.paint('export');
    }
    /**
     * Applies a resize that arrived while a full draw was mutating.
     * @returns true when the renderer size actually changed.
     */
    flushPendingCanvasResize(options) {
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
    consumePendingCanvasResizeAfterIdle() {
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
    async settleInitialLayoutFit() {
        if (!this.isInitialized || !this.isInteractive)
            return;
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
    prepareForResumeRefresh() {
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
    cancelContextRestoreRafs() {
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
    refreshAfterResume() {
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
    waitForIdle() {
        const exportGate = this.exportInProgress ? this.exportQueue : Promise.resolve();
        return Promise.all([
            this.drawChain,
            exportGate,
            this.renderScheduler.flush(),
        ]).then(() => undefined);
    }
    markDegenerateCanvasIfNeeded() {
        const canvas = this.app.canvas;
        if (!canvas) {
            return;
        }
        const rect = canvas.getBoundingClientRect();
        if (isDegenerateCanvasSize(rect.width, rect.height)) {
            this.wasDegenerateCanvas = true;
        }
    }
    reapplyLastObservation() {
        if (!this.lastObservation) {
            return;
        }
        this.setData(this.lastObservation);
    }
    bindWebGLContextHandlers() {
        const canvas = this.app.canvas;
        if (!canvas) {
            return;
        }
        const onContextLost = (event) => {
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
    setData(observation) {
        this.renderScheduler.bumpGeneration();
        if (!observation.readings) {
            throw new Error('Observation must have readings');
        }
        if (!observation.protocol) {
            throw new Error('Observation must have protocol');
        }
        this.protocol = observation.protocol;
        this.dataArea.setProtocol(observation.protocol);
        const graphObservation = {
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
        const canvasParent = this.app.canvas?.parentElement;
        if (canvasParent) {
            canvasParent.style.height = `${targetHeight}px`;
        }
    }
    getPausePeriods() {
        return this.pausePeriods;
    }
    getGraphRenderOptions() {
        return { ...this.graphRenderOptions };
    }
    setGraphRenderOptions(options, drawOptions) {
        const previous = this.graphRenderOptions;
        this.graphRenderOptions = normalizeGraphRenderOptions({
            ...this.graphRenderOptions,
            ...options,
        });
        if (previous.xAxisFontSize !== this.graphRenderOptions.xAxisFontSize ||
            previous.yAxisFontSize !== this.graphRenderOptions.yAxisFontSize ||
            previous.xAxisLabelOrientation !== this.graphRenderOptions.xAxisLabelOrientation) {
            // A fitted view stays fitted when its screen-space labels change size.
            if (Math.abs(this.zoomState.scale - this.fitViewport.scaleX) < 1e-6)
                this.needsInitialFit = true;
        }
        this.yAxis.setFontSize(this.graphRenderOptions.yAxisFontSize);
        this.yAxis.setLayoutOptions({
            friezeHeight: this.graphRenderOptions.graphFriezeHeight,
            categoryGroups: this.graphRenderOptions.categoryGroups,
            friezeLabels: this.graphRenderOptions.graphFriezeLabels,
        });
        // Unité ou origine d'axe : l'axe X recalcule ses bornes et peut changer la
        // plage visible effective (bornée aux données).
        const previousTimeRange = this.xAxis.getVisibleTimeRange();
        const axisTicksRebuilt = this.xAxis.setGraphRenderOptions(this.graphRenderOptions);
        this.emitTimeRangeIfChanged(previousTimeRange);
        this.dataArea.setGraphRenderOptions(this.graphRenderOptions);
        this.hoverLayer.setGraphRenderOptions(this.graphRenderOptions);
        // Avec `openStateEnd = 'axisEnd'`, la fin de l'axe suit l'unité calendaire
        // et le fuseau : l'état ouvert est prolongé jusqu'à la nouvelle fin.
        const axisEndMoved = this.graphRenderOptions.openStateEnd === 'axisEnd' &&
            (previous.graphAxisUnit !== this.graphRenderOptions.graphAxisUnit ||
                previous.timeDisplayFormat !== this.graphRenderOptions.timeDisplayFormat ||
                previous.timeZone !== this.graphRenderOptions.timeZone);
        const openStateEndChanged = normalizeGraphOpenStateEnd(previous.openStateEnd) !== this.graphRenderOptions.openStateEnd;
        const dataReloaded = (openStateEndChanged || axisEndMoved) && this.lastObservation !== null;
        if (dataReloaded)
            this.reapplyLastObservation();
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
        if (!axisTicksRebuilt &&
            !dataReloaded &&
            isTimeFormatOnlyChange(previous, this.graphRenderOptions) &&
            this.canPresentTimeFormatWithoutWorldRebuild()) {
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
    canPresentTimeFormatWithoutWorldRebuild() {
        return (this.isInitialized &&
            this.scenePaintState === 'stable' &&
            this.hasCommittedWorld &&
            this.hasCommittedAxisStrokes() &&
            this.xAxis.hasTicks() &&
            this.yAxis.hasTicks());
    }
    /**
     * True when both axis *display* Graphics hold committed strokes.
     * Overlay tick labels in memory are not sufficient.
     */
    hasCommittedAxisStrokes() {
        return this.yAxis?.hasDrawnContent() === true && this.xAxis?.hasDrawnContent() === true;
    }
    presentTimeFormatChange() {
        if (this.usesAxisLabelBounds()) {
            const fitted = Math.abs(this.zoomState.scale - this.fitViewport.scaleX) < 1e-6;
            this.recalculateFitViewport();
            this.setViewportTransform(fitted ? { scale: this.fitViewport.scaleX, x: this.fitViewport.x, y: this.fitViewport.y } : {}, { emitZoom: false, skipRender: true, skipLabelRefresh: true });
        }
        this.hoverLayer.clear({ cancelPending: true });
        this.syncAxisLabelOverlay();
        this.paint('draw-complete');
    }
    setProtocol(protocol) {
        hydrateProtocolItemsFromStringIfNeeded(protocol);
        this.protocol = protocol;
        if (this.yAxis) {
            this.yAxis.setProtocol(protocol);
        }
        if (this.dataArea) {
            this.dataArea.setProtocol(protocol);
        }
    }
    getObservablePreferences(observableId) {
        if (!this.protocol) {
            return null;
        }
        return getObservableGraphPreferences(observableId, this.protocol);
    }
    updateObservablePreference(observableId, preference, options) {
        if (!this.protocol) {
            return;
        }
        // Utilise _items en priorité (format frontend parsé) ou items (format mobile/core)
        const prot = this.protocol;
        const items = prot._items || prot.items || [];
        for (const category of items) {
            if (category.children) {
                const observable = category.children.find((o) => o.id === observableId);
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
    redrawCategory(_categoryId) {
        this.scheduleDraw('redrawCategory');
    }
    redrawObservable(_observableId) {
        this.scheduleDraw('redrawObservable');
    }
    isDrawInProgress() {
        return this.drawInProgress;
    }
    /** Planifie un redraw complet. Réarme l'auto-retry pour cette tentative. */
    retryDraw() {
        this.drawFailureAutoRetryArmed = false;
        this.cancelDrawFailureAutoRetryRaf();
        this.scheduleDraw('retry');
    }
    /** Emit once per draw with the full error list (empty array on success). */
    emitDrawErrors(errors) {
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
    requestRender(reason = 'partial') {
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
        if (canPaintPartial({
            scenePaintState: this.scenePaintState,
            drawInProgress: this.drawInProgress,
            exportInProgress: this.exportInProgress,
            drawQueued: this.drawFrameScheduled,
            hasCommittedWorld: this.hasCommittedWorld,
        }) &&
            !this.dirtyRegistry.isAnyUnsafeToPaint()) {
            this.paint(reason);
        }
    }
    /** Build entry: rebuild the world, then present once. Never called from requestRender. */
    scheduleDraw(reason) {
        if (!this.isInitialized) {
            return;
        }
        this.draw().catch((error) => {
            console.warn(`[PixiApp] scheduleDraw failed (${reason ?? 'unknown'}):`, error);
        });
    }
    draw() {
        return new Promise((resolve, reject) => {
            this.drawResolvers.push({ resolve, reject });
            if (this.drawFrameScheduled) {
                return;
            }
            this.drawFrameScheduled = true;
            this.renderScheduler.request(async () => {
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
                }
                catch (error) {
                    resolvers.forEach((r) => r.reject(error));
                }
            }, { ignoreStale: true });
        });
    }
    /** Queues an exclusive full redraw on drawChain (used by draw + export). */
    enqueueDrawBody() {
        const done = this.drawChain.then(() => this.executeDrawBody(), () => this.executeDrawBody());
        // Keep drawChain healthy after a failure, but still reject `done` so callers
        // (and draw() promises) observe the error.
        this.drawChain = done.catch(() => undefined);
        return done;
    }
    async executeDrawBody() {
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
                    this.setViewportTransform({ scale: this.fitViewport.scaleX, x: this.fitViewport.x, y: this.fitViewport.y }, { skipRender: true, skipLabelRefresh: true });
                }
                else {
                    // Les bornes du plot peuvent avoir changé (protocole, relevés) sans
                    // reset volontaire du zoom : on reclamp la vue courante.
                    this.setViewportTransform({
                        scale: this.zoomState.scale,
                        x: this.zoomState.x,
                        y: this.zoomState.y,
                    }, { emitZoom: false, skipRender: true, skipLabelRefresh: true });
                }
            }
            else {
                this.updateWorldTransforms();
            }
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
        }
        catch (error) {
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
        }
        finally {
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
    collectAxisLabelDescriptors() {
        return [...this.xAxis.getLabelDescriptors(), ...this.yAxis.getLabelDescriptors()];
    }
    syncAxisLabelOverlay() {
        const recreate = this.needsLabelTextureRefresh;
        this.axisLabelOverlay.setViewportSize(this.app.screen.width);
        this.axisLabelOverlay.sync(this.collectAxisLabelDescriptors(), { recreate });
        this.needsLabelTextureRefresh = false;
        this.syncFriezeLabelOverlay(recreate);
    }
    refreshAxisLabelOverlay() {
        this.axisLabelOverlay?.syncPositions();
        this.friezeLabelOverlay?.syncPositions();
    }
    /**
     * Étiquettes des frises et des traits verticaux : candidats relus à chaque scène construite,
     * placement recalculé à chaque reprojection. Sans l'option : rien.
     */
    syncFriezeLabelOverlay(recreate = false) {
        if (!this.friezeLabelOverlay)
            return;
        const mode = this.graphRenderOptions.graphFriezeLabels ?? 'off';
        if (mode === 'off' || !this.graphEngine) {
            this.friezeLabelOverlay.sync([], { mode: 'off', fontSize: 12, recreate });
            return;
        }
        const ctx = this.graphEngine.buildContext();
        const candidates = [
            ...collectFriezeLabelCandidates(ctx),
            ...collectVerticalLineLabelCandidates(ctx),
        ];
        this.friezeLabelOverlay.sync(candidates, {
            mode,
            fontSize: normalizeAxisFontSize(this.graphRenderOptions.yAxisFontSize),
            recreate,
        });
    }
    /** Zone utile des étiquettes de frise, en px overlay. */
    getFriezeLabelBounds() {
        const bounds = this.getPlotBoundsInOverlay();
        if (!bounds)
            return null;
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
    scheduleViewportPaint(includeLabelRefresh) {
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
    cancelViewportPaintRaf() {
        if (this.viewportPaintRafId !== null) {
            cancelAnimationFrame(this.viewportPaintRafId);
            this.viewportPaintRafId = null;
        }
        this.pendingViewportLabelRefresh = false;
    }
    updateWorldTransforms() {
        this.viewport.getGlobalTransform();
    }
    async clear() {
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
    usesAxisLabelBounds() {
        // Preserve the historical camera for chronicles using the default axes.
        return this.graphRenderOptions.xAxisFontSize !== 12 || this.graphRenderOptions.yAxisFontSize !== 12 ||
            this.graphRenderOptions.xAxisLabelOrientation !== 45;
    }
    getAxisLabelDescriptors() {
        return [...this.xAxis.getLabelDescriptors(), ...this.yAxis.getLabelDescriptors()];
    }
    getCanvasSize() {
        const { width, height } = this.app.screen;
        if (this.usesAxisLabelBounds())
            return { width, height };
        // Labels remain in screen pixels when the world shrinks. Fit AND pan clamps
        // use the same inner rectangle, leaving real pixel space below/right.
        const margin = this.reserveAxisLabelSpace ? this.xAxis.getRequiredBottomMargin() : 0;
        return {
            width: Math.max(1, width - Math.min(width * 0.25, margin)),
            height: Math.max(1, height - Math.min(height * 0.45, margin)),
        };
    }
    /**
     * Hauteur totale requise pour un rendu hors-écran complet (export, mobile),
     * en tenant compte de la marge réelle nécessaire sous l'axe X pour les
     * labels selon leur taille et leur orientation (peut dépasser les 20px de
     * `YAxis.getRequiredHeight()` selon le format de temps choisi, ex. "Full").
     */
    getRequiredCanvasHeight() {
        const axisStartY = this.yAxis.getAxisStartY();
        const xAxisBottomMargin = this.xAxis.getRequiredBottomMargin();
        return Math.max(this.yAxis.getRequiredHeight(), axisStartY + xAxisBottomMargin);
    }
    updateWorldBounds() {
        const height = this.yAxis.getRequiredHeight();
        const axisEnd = this.xAxis.getAxisEnd();
        const width = typeof axisEnd?.x === 'number' ? axisEnd.x + 20 : this.app.screen.width;
        this.worldBounds = {
            width: Math.max(1, width),
            height: Math.max(1, height),
        };
    }
    recalculateFitViewport() {
        const canvasSize = this.getCanvasSize();
        if (this.usesAxisLabelBounds()) {
            this.fitViewport = fitAxisLabelViewport(this.worldBounds, canvasSize, this.getAxisLabelDescriptors(), this.axisStretch, this.zoomState.minScale, this.zoomState.maxScale);
            return;
        }
        const bounds = this.reserveAxisLabelSpace ? {
            width: this.worldBounds.width * this.axisStretch.x,
            height: this.worldBounds.height * this.axisStretch.y,
        } : this.worldBounds;
        this.fitViewport = computeFitViewport(bounds, canvasSize, this.zoomState.minScale, this.zoomState.maxScale);
    }
    /** Selection is a persistent screen-space overlay, independent of hover and world builds. */
    setSelectedReadingTime(time) {
        this.selectedReadingTime = time !== null && Number.isFinite(time) ? time : null;
        this.requestRender();
    }
    syncSelectedReadingMarker(committingWorld = false) {
        if (this.selectedReadingTime === null || (!this.hasCommittedWorld && !committingWorld)) {
            this.selectedReadingMarker?.clear();
            return;
        }
        if (!this.overlayRoot || !this.lastObservation)
            return;
        if (!this.selectedReadingMarker) {
            this.selectedReadingMarker = new Graphics();
            this.selectedReadingMarker.eventMode = 'none';
            this.overlayRoot.addChild(this.selectedReadingMarker);
        }
        const marker = this.selectedReadingMarker;
        marker.clear();
        const bounds = this.getPlotBoundsInOverlay();
        if (!bounds)
            return;
        const visibleRange = this.xAxis.isTimeRangeActive() ? this.xAxis.getVisibleTimeRange() : null;
        if (visibleRange && (this.selectedReadingTime < visibleRange.start.getTime()
            || this.selectedReadingTime > visibleRange.end.getTime()))
            return;
        const worldX = this.xAxis.getPosFromDateTime(new Date(this.selectedReadingTime));
        const point = this.overlayRoot.toLocal(this.xAxis.toGlobal({ x: worldX, y: 0 }));
        const top = Math.max(0, bounds.topY);
        const bottom = Math.min(this.app.screen.height, bounds.bottomY);
        if (!Number.isFinite(point.x) || !Number.isFinite(top) || !Number.isFinite(bottom)
            || point.x < bounds.leftX || point.x > bounds.rightX || bottom <= top)
            return;
        marker.moveTo(point.x, top).lineTo(point.x, bottom).stroke({ color: '#d33b68', width: 2 });
    }
    getPlotBoundsInOverlay() {
        const yAxisStart = this.yAxis.getAxisStart();
        const yAxisEnd = this.yAxis.getAxisEnd();
        const xAxisEnd = this.xAxis.getAxisEnd();
        if (!yAxisStart || !yAxisEnd || !xAxisEnd) {
            return null;
        }
        return computePlotBoundsInOverlay({
            yAxisStart: yAxisStart,
            yAxisEnd: yAxisEnd,
            xAxisEnd: xAxisEnd,
            yAxisToGlobal: (p) => this.yAxis.toGlobal(p),
            xAxisToGlobal: (p) => this.xAxis.toGlobal(p),
            overlayToLocal: (p) => this.overlayRoot.toLocal(p),
        });
    }
    setViewportTransform(transform, options) {
        const baseScale = transform.scale ?? this.zoomState.scale;
        const clamp = this.usesAxisLabelBounds()
            ? (viewport, world, canvas) => clampAxisLabelViewport(viewport, world, canvas, this.getAxisLabelDescriptors())
            : clampViewport;
        const clamped = clamp({
            scaleX: baseScale * this.axisStretch.x,
            scaleY: baseScale * this.axisStretch.y,
            x: transform.x ?? this.viewport.x,
            y: transform.y ?? this.viewport.y,
        }, this.worldBounds, this.getCanvasSize());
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
        if (options?.emitZoom !== false) {
            this.events.emit('zoom', baseScale);
            this.updateTimeScale();
        }
        if (!options?.skipRender) {
            this.scheduleViewportPaint(!options?.skipLabelRefresh);
        }
        else if (!options?.skipLabelRefresh) {
            this.refreshAxisLabelOverlay();
        }
    }
    setupZoomAndPan() {
        this.app.canvas.style.cursor = GRAPH_CANVAS_CURSOR_IDLE;
        if (!this.isInteractive) {
            this.app.canvas.style.touchAction = 'auto';
            return;
        }
        this.app.canvas.style.touchAction = 'none'; // Important pour mobile
        const wheelHandler = (evt) => {
            const target = evt.target;
            if (target && target.closest('.q-splitter__separator, .q-avatar')) {
                return;
            }
            evt.preventDefault();
            const rect = this.app.canvas.getBoundingClientRect();
            const mouseX = evt.clientX - rect.left;
            const mouseY = evt.clientY - rect.top;
            const worldPos = this.viewport.toLocal({ x: mouseX, y: mouseY });
            const zoomFactor = evt.deltaY > 0 ? 0.9 : 1.1;
            const newScale = Math.max(this.zoomState.minScale, Math.min(this.zoomState.maxScale, this.zoomState.scale * zoomFactor));
            const anchored = anchorZoomTranslation(mouseX, mouseY, worldPos.x, worldPos.y, newScale, this.axisStretch);
            this.setViewportTransform({
                scale: newScale,
                x: anchored.x,
                y: anchored.y,
            });
        };
        // Support souris (desktop), touch et stylet pour mobile.
        // Un seul jeu d'écouteurs (Pointer Events) gère la souris ET le tactile :
        // ajouter aussi les écouteurs "mouse*" en parallèle faisait traiter deux
        // fois chaque mouvement pendant un glissé (double transform, double
        // rendu), d'où la sensation de saccade au clic-glissé.
        const pointerDownHandler = (evt) => {
            const target = evt.target;
            if (target && target.closest('.q-splitter__separator, .q-avatar')) {
                return;
            }
            this.plotClickTracker.down(evt);
            if (evt.pointerType === 'touch') {
                this.zoomState.isPanning = true;
                this.zoomState.panStartX = evt.clientX - this.zoomState.x;
                this.zoomState.panStartY = evt.clientY - this.zoomState.y;
                this.app.canvas.style.cursor = GRAPH_CANVAS_CURSOR_PANNING;
                evt.preventDefault();
            }
            else if (evt.pointerType === 'mouse' && evt.button === 0) {
                this.zoomState.isPanning = true;
                this.zoomState.panStartX = evt.clientX - this.zoomState.x;
                this.zoomState.panStartY = evt.clientY - this.zoomState.y;
                this.app.canvas.style.cursor = GRAPH_CANVAS_CURSOR_PANNING;
                evt.preventDefault();
            }
        };
        const pointerMoveHandler = (evt) => {
            this.plotClickTracker.move(evt);
            const target = evt.target;
            if (target && target.closest('.q-splitter__separator, .q-avatar')) {
                if (this.zoomState.isPanning) {
                    this.zoomState.isPanning = false;
                    this.app.canvas.style.cursor = GRAPH_CANVAS_CURSOR_IDLE;
                }
                return;
            }
            if (this.zoomState.isPanning) {
                this.setViewportTransform({
                    x: evt.clientX - this.zoomState.panStartX,
                    y: evt.clientY - this.zoomState.panStartY,
                }, { emitZoom: false });
                evt.preventDefault();
            }
            else if (evt.pointerType === 'mouse') {
                this.app.canvas.style.cursor = this.resolveIdleCursor(evt.clientX, evt.clientY);
                this.hoverLayer.syncDismissWithPointer(evt.clientX, evt.clientY);
            }
        };
        const pointerUpHandler = (evt) => {
            const click = this.plotClickTracker.up(evt);
            if (evt.pointerType === 'touch' || evt.pointerType === 'mouse') {
                this.zoomState.isPanning = false;
                this.app.canvas.style.cursor = evt.pointerType === 'mouse'
                    ? this.resolveIdleCursor(evt.clientX, evt.clientY)
                    : GRAPH_CANVAS_CURSOR_IDLE;
                evt.preventDefault();
            }
            if (click) {
                this.emitPlotClickAt(click.clientX, click.clientY);
            }
        };
        const pointerCancelHandler = (evt) => {
            this.plotClickTracker.cancel();
            pointerUpHandler(evt);
        };
        const pointerLeaveHandler = () => {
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
        const getTouchDistance = (touch1, touch2) => {
            const dx = touch2.clientX - touch1.clientX;
            const dy = touch2.clientY - touch1.clientY;
            return Math.sqrt(dx * dx + dy * dy);
        };
        const getTouchCenter = (touch1, touch2) => {
            return {
                x: (touch1.clientX + touch2.clientX) / 2,
                y: (touch1.clientY + touch2.clientY) / 2,
            };
        };
        const touchStartHandler = (evt) => {
            evt.preventDefault();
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
            }
            else if (evt.touches.length === 2) {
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
        const touchMoveHandler = (evt) => {
            evt.preventDefault();
            if (evt.touches.length === 1 && this.zoomState.isPanning && !this.zoomState.isPinching) {
                // Pan avec un doigt
                const touch = evt.touches[0];
                this.setViewportTransform({
                    x: touch.clientX - this.zoomState.panStartX,
                    y: touch.clientY - this.zoomState.panStartY,
                }, { emitZoom: false });
            }
            else if (evt.touches.length === 2 && this.zoomState.isPinching) {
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
                    const newScale = Math.max(this.zoomState.minScale, Math.min(this.zoomState.maxScale, this.zoomState.scale * scaleChange));
                    // Convertir la position du centre en coordonnées monde
                    const worldPos = this.viewport.toLocal({ x: centerX, y: centerY });
                    const anchored = anchorZoomTranslation(centerX, centerY, worldPos.x, worldPos.y, newScale, this.axisStretch);
                    this.setViewportTransform({
                        scale: newScale,
                        x: anchored.x,
                        y: anchored.y,
                    });
                }
                this.zoomState.lastPinchDistance = distance;
                this.zoomState.lastPinchCenter = { x: centerX, y: centerY };
            }
        };
        const touchEndHandler = (evt) => {
            evt.preventDefault();
            if (evt.touches.length === 0) {
                // Tous les doigts levés
                this.zoomState.isPanning = false;
                this.zoomState.isPinching = false;
                this.zoomState.lastPinchDistance = 0;
            }
            else if (evt.touches.length === 1) {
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
        this.app.canvas._zoomPanHandlers = {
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
    /**
     * Active le retour visuel de l'interaction avec le tracé (curseur pointeur
     * au-dessus d'une ligne cliquable). `plotClick` est émis dans tous les cas.
     */
    setPlotInteraction(enabled) {
        this.plotInteractionEnabled = enabled;
        if (!enabled && this.isInitialized && !this.zoomState.isPanning) {
            const canvas = this.viewCanvas;
            if (canvas && canvas.style.cursor === GRAPH_CANVAS_CURSOR_PLOT_ACTION) {
                canvas.style.cursor = GRAPH_CANVAS_CURSOR_IDLE;
            }
        }
    }
    isPlotInteractionEnabled() {
        return this.plotInteractionEnabled;
    }
    /**
     * Test de position sur le tracé pour un point du repère du plot (monde).
     * `null` tant qu'aucune scène cohérente n'est affichée.
     */
    hitTestPlotPoint(point) {
        if (!this.isInitialized || !this.graphEngine || !this.hasCommittedWorld ||
            this.scenePaintState !== 'stable' || this.drawInProgress) {
            return null;
        }
        const ctx = this.graphEngine.buildContext();
        return hitTestPlot({ ...ctx, getDateTimeFromPos: (x) => this.xAxis.getDateTimeFromPos(x) }, point);
    }
    /** Test de position pour un point écran (coordonnées client du navigateur). */
    hitTestAtClient(clientX, clientY) {
        const canvas = this.viewCanvas;
        if (!canvas || !this.plot || !this.isInitialized) {
            return null;
        }
        const rect = canvas.getBoundingClientRect();
        const local = this.plot.toLocal({ x: clientX - rect.left, y: clientY - rect.top });
        return this.hitTestPlotPoint({ x: local.x, y: local.y });
    }
    emitPlotClickAt(clientX, clientY) {
        const hit = this.hitTestAtClient(clientX, clientY);
        if (hit) {
            this.events.emit('plotClick', hit);
        }
    }
    /** Curseur au repos : pointeur au-dessus d'une ligne cliquable si l'hôte l'a demandé. */
    resolveIdleCursor(clientX, clientY) {
        if (!this.plotInteractionEnabled) {
            return GRAPH_CANVAS_CURSOR_IDLE;
        }
        const hit = this.hitTestAtClient(clientX, clientY);
        return hit?.continuous ? GRAPH_CANVAS_CURSOR_PLOT_ACTION : GRAPH_CANVAS_CURSOR_IDLE;
    }
    updateTimeScale() {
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
     * @returns la plage effective, après le redessin
     */
    setTimeRange(range, options) {
        this.pendingTimeRange = range ? { start: range.start, end: range.end } : null;
        if (!this.xAxis) {
            return Promise.resolve(null);
        }
        const previous = this.xAxis.getVisibleTimeRange();
        const effective = this.xAxis.setVisibleTimeRange(this.pendingTimeRange);
        const changed = this.emitTimeRangeIfChanged(previous);
        if (!changed || options?.redraw === false || !this.isInitialized || !this.lastObservation) {
            return Promise.resolve(effective);
        }
        return this.draw().then(() => this.getTimeRange());
    }
    /** Plage de temps visible effective, ou `null` quand tout est affiché. */
    getTimeRange() {
        return this.xAxis?.getVisibleTimeRange() ?? null;
    }
    /** Bornes de données de la chronique (START → dernier STOP), `null` sans relevés. */
    getDataTimeBounds() {
        return this.xAxis?.getDataTimeBounds() ?? null;
    }
    emitTimeRangeIfChanged(previous) {
        const next = this.xAxis.getVisibleTimeRange();
        const same = previous === next ||
            (previous !== null &&
                next !== null &&
                previous.start.getTime() === next.start.getTime() &&
                previous.end.getTime() === next.end.getTime());
        if (same)
            return false;
        this.events.emit('timeRange', next);
        return true;
    }
    /** Lifts the visible time range for a « whole chronicle » export. */
    prepareExportTimeRange(mode) {
        if (mode !== 'full')
            return undefined;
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
    isEngineReady() {
        return this.isInitialized && !this.isDestroyed;
    }
    /**
     * Canvas only after init() has created the renderer. PixiJS v8 `app.canvas`
     * reads `renderer.canvas` and throws if accessed earlier.
     */
    getInitializedCanvas() {
        if (!this.isInitialized || this.isDestroyed) {
            return null;
        }
        if (this.viewCanvas) {
            return this.viewCanvas;
        }
        if (!this.app.renderer) {
            return null;
        }
        return this.app.canvas ?? null;
    }
    zoomIn() {
        if (!this.isInteractive)
            return;
        const canvas = this.getInitializedCanvas();
        if (!canvas)
            return;
        // Utiliser le centre de l'écran visible (viewport) plutôt que le centre du canvas bitmap
        const rect = canvas.getBoundingClientRect();
        const centerX = rect.width / 2;
        const centerY = rect.height / 2;
        const worldPos = this.viewport.toLocal({ x: centerX, y: centerY });
        const newScale = Math.min(this.zoomState.maxScale, this.zoomState.scale * 1.2);
        const anchored = anchorZoomTranslation(centerX, centerY, worldPos.x, worldPos.y, newScale, this.axisStretch);
        this.setViewportTransform({
            scale: newScale,
            x: anchored.x,
            y: anchored.y,
        });
    }
    zoomOut() {
        if (!this.isInteractive)
            return;
        const canvas = this.getInitializedCanvas();
        if (!canvas)
            return;
        // Utiliser le centre de l'écran visible (viewport) plutôt que le centre du canvas bitmap
        const rect = canvas.getBoundingClientRect();
        const centerX = rect.width / 2;
        const centerY = rect.height / 2;
        const worldPos = this.viewport.toLocal({ x: centerX, y: centerY });
        const newScale = Math.max(this.zoomState.minScale, this.zoomState.scale * 0.8);
        const anchored = anchorZoomTranslation(centerX, centerY, worldPos.x, worldPos.y, newScale, this.axisStretch);
        this.setViewportTransform({
            scale: newScale,
            x: anchored.x,
            y: anchored.y,
        });
    }
    resetView() {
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
        });
    }
    getZoomLevel() {
        return this.zoomState.scale;
    }
    /**
     * Étirement indépendant par axe (x = temps, y = catégories), appliqué
     * par-dessus le zoom uniforme existant (pan/molette/+-, inchangé).
     * Redessine les axes/données pour appliquer axisStretch aux marques monde
     * (ticks, frises) ; les labels d'axe sont en screen-space (AxisLabelOverlay).
     * Passer `{ redraw: false }` pour mettre à jour le stretch sans peindre
     * (redrawFromObservation appelle toujours draw() après setData).
     */
    setAxisStretch(next, options) {
        const prevX = this.axisStretch.x;
        const prevY = this.axisStretch.y;
        if (typeof next.x === 'number' && Number.isFinite(next.x)) {
            this.axisStretch.x = Math.max(this.axisStretch.minStretch, Math.min(this.axisStretch.maxStretch, next.x));
        }
        if (typeof next.y === 'number' && Number.isFinite(next.y)) {
            this.axisStretch.y = Math.max(this.axisStretch.minStretch, Math.min(this.axisStretch.maxStretch, next.y));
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
    getAxisStretch() {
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
    async exportAsImage(format = 'png', quality = 0.92, options = {}) {
        const snapshot = { ...options };
        return this.queueExport(() => this.exportPipeline.exportAsImage(format, quality, snapshot, this.prepareExportTimeRange(snapshot.timeRange)));
    }
    async exportAsSvg(options = {}) {
        const snapshot = { ...options };
        return this.queueExport(() => this.exportPipeline.capturePreparedScene((stage) => {
            // Match renderer.extract's local-bounds frame, including labels that
            // extend outside the canvas (long Y labels and rotated X labels).
            const bounds = stage.getLocalBounds();
            return exportSvgScene(stage, Math.max(1, Math.floor(bounds.width)), Math.max(1, Math.floor(bounds.height)), new Set([this.hoverLayer.container]), { x: bounds.minX, y: bounds.minY });
        }, this.prepareExportTimeRange(snapshot.timeRange)));
    }
    queueExport(capture) {
        const task = this.exportQueue.then(() => this.runExport(capture));
        this.exportQueue = task.then(() => undefined, () => undefined);
        return task;
    }
    async runExport(capture) {
        if (!this.isEngineReady() || !this.getInitializedCanvas()) {
            return null;
        }
        this.exportInProgress = true;
        try {
            return await capture();
        }
        finally {
            this.exportInProgress = false;
            if (this.isEngineReady())
                this.consumePendingCanvasResizeAfterIdle();
        }
    }
    destroy() {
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
    teardownPixiResources() {
        try {
            this.renderScheduler.cancel();
            this.renderScheduler.bumpGeneration();
            this.drawFrameScheduled = false;
            this.cancelViewportPaintRaf();
            this.cancelContextRestoreRafs();
            this.cancelDrawFailureAutoRetryRaf();
            this.contextRestoring = false;
            const pendingResolvers = this.drawResolvers;
            this.drawResolvers = [];
            pendingResolvers.forEach((r) => r.resolve());
            this.teardownContextHandlers?.();
            this.teardownContextHandlers = null;
            const dataArea = this.dataArea;
            if (dataArea && !this.sceneTornDown) {
                this.sceneTornDown = true;
                this.axisLabelOverlay?.destroy();
                this.friezeLabelOverlay?.destroy();
                this.hoverLayer?.destroy();
                this.graphEngine?.clearAll?.();
                this.graphEngine?.clearPatternSprites();
            }
            const overlayRoot = this.overlayRoot;
            if (overlayRoot) {
                overlayRoot.destroy({ children: true, context: true });
                this.overlayRoot = undefined;
                this.selectedReadingMarker = null;
            }
            this.patternStore.evict();
            unbindPatternTextureStore(this.patternStore);
            const canvas = this.viewCanvas;
            if (canvas && canvas._zoomPanHandlers) {
                const handlers = canvas._zoomPanHandlers;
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
                delete canvas._zoomPanHandlers;
            }
            this.viewCanvas = null;
            this.events.removeAllListeners();
        }
        catch (error) {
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
        }
        catch (error) {
            console.warn('[PixiApp] app.destroy failed:', error);
        }
    }
}
//# sourceMappingURL=index.js.map