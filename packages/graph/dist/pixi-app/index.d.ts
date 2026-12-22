import { EventEmitter } from 'pixi.js';
import type { IObservation, IProtocol, IGraphPreferences, IPeriod } from '@actograph/core';
import type { DrawError } from '../engine/types';
import { type GraphImageExportOptions, type GraphSvgExportOptions } from '../engine/ExportPipeline';
import type { GraphTimeRangeInput } from '../utils/time-range.utils';
import type { SvgDocument } from '../utils/svg-document';
import { type IGraphRenderOptions } from '../types/graph-render-options';
import { type PlotHit } from '../utils/plot-hit-test.utils';
import { type PaintReason } from '../utils/scene-paint.utils';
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
export declare class PixiApp {
    private app;
    private viewport;
    private overlayRoot;
    private reserveAxisLabelSpace;
    private selectedReadingTime;
    private selectedReadingMarker;
    private plot;
    private xAxis;
    private yAxis;
    private dataArea;
    private graphEngine;
    private exportPipeline;
    private hoverLayer;
    private axisLabelOverlay;
    /** Étiquettes des frises (option `graphFriezeLabels`, désactivée par défaut). */
    private friezeLabelOverlay;
    private protocol;
    private isInteractive;
    private baseCanvasHeight;
    private teardownContextHandlers;
    /**
     * True only once `init()` a fini de créer le renderer PixiJS.
     * En v8, `app.canvas` lit `renderer.canvas` : y accéder avant init (ou après
     * destroy) lève "Cannot read properties of undefined (reading 'canvas')".
     */
    private isInitialized;
    /** Canvas passé à init(); évite d'accéder à app.canvas après destroy. */
    private viewCanvas;
    private isDestroyed;
    private applicationDestroyed;
    private sceneTornDown;
    private worldBounds;
    private fitViewport;
    private needsInitialFit;
    /** True until the first post-mount layout settle fit completes (interactive only). */
    private layoutFitPending;
    private pausePeriods;
    private graphRenderOptions;
    private exportInProgress;
    private exportQueue;
    private patternStore;
    private renderScheduler;
    private drawFrameScheduled;
    private drawResolvers;
    private drawInProgress;
    /**
     * Serializes executeDrawBody. Must never await exportQueue while a caller is
     * already on this chain (deadlock with export). External draw() waits for
     * export OFF-chain, then enqueues the body.
     */
    private drawChain;
    private lastObservation;
    private wasDegenerateCanvas;
    /** When true, executeDraw clears pattern textures after detaching sprites. */
    private needsPatternTextureRefresh;
    /**
     * After WebGL context loss, cached pattern textures hold dead GPU resources
     * even if no sprites remain on stage; force a full cache clear on next draw.
     */
    private forcePatternTextureClear;
    /**
     * Per-layer dirty/midDraw state. midDraw is true while a full draw has
     * started rebuilding and has not yet flushed a successful present.
     * requestRender must not present (and never rebuild) while any layer is
     * midDraw.
     */
    private dirtyRegistry;
    private contextRestoring;
    private contextRestoreOuterRafId;
    private contextRestoreInnerRafId;
    private viewportPaintRafId;
    private pendingViewportLabelRefresh;
    /**
     * Resize observed while executeDrawBody was mutating. Applied at the start
     * of the next draw (or in `finally` if it arrived mid-draw).
     */
    private pendingCanvasResize;
    /**
     * After `renderer.resize()` / WebGL restore, Text GPU textures can go stale
     * (Windows/ANGLE). Next full label sync recreates the pool.
     */
    private needsLabelTextureRefresh;
    /**
     * True after a successful world build has been presented *with* axis
     * stroke Graphics on the display buffers. Until then a resize or
     * requestRender must not present: last frame is still the empty init
     * paint, or series committed without axis lines.
     */
    private hasCommittedWorld;
    /** Scene coherence for partial WebGL paints (hover/pan). */
    private scenePaintState;
    /** At most one auto-retry per failed draw until the next success. */
    private drawFailureAutoRetryArmed;
    private drawFailureAutoRetryRafId;
    /**
     * Plage de temps visible demandée avant init() (xAxis pas encore créé).
     * Appliquée dès la création de l'axe.
     */
    private pendingTimeRange;
    /**
     * Émetteur d'événements : `zoom`, `timeRange`, `drawErrors`, `drawError`,
     * et `plotClick` (charge utile `PlotHit`) sur un clic simple dans le tracé
     * (ni fin de glissement, ni pinch). `plotClick` est toujours émis ; sans
     * écouteur il n'a aucun effet.
     */
    events: EventEmitter<string | symbol, any>;
    /** Sépare les clics simples des gestes de pan et de pinch. */
    private readonly plotClickTracker;
    /**
     * L'hôte écoute `plotClick` pour agir sur le tracé : le curseur devient
     * alors un pointeur au-dessus d'une ligne cliquable. Désactivé par défaut.
     */
    private plotInteractionEnabled;
    /** Erreurs de la dernière tentative de draw (catégories ou draw complet). */
    private _lastDrawErrors;
    get lastDrawErrors(): ReadonlyArray<DrawError>;
    private zoomState;
    /**
     * Multiplicateurs d'étirement par axe, appliqués par-dessus zoomState.scale.
     * Indépendants du zoom pan/molette/+- (qui reste uniforme) : permettent
     * d'étirer le temps (x) et de compacter les catégories (y) séparément.
     */
    private axisStretch;
    constructor();
    private registerDirtyLayers;
    /**
     * Initialize the PixiJS application.
     *
     * ⚠️ PRÉ-REQUIS :
     * - Le canvas doit avoir des dimensions CSS valides (getBoundingClientRect() > 0)
     * - Le canvas doit avoir ses attributs width/height définis (pour le bitmap)
     *
     * @param options.view - L'élément canvas HTML à utiliser
     */
    init(options: IPixiAppInitOptions): Promise<void>;
    /**
     * Sole present entry: `app.render()` only. Never rebuilds the world.
     * Authoritative reasons paint when the caller guarantees scene readiness;
     * `resize` refills the canvas from the last committed scene; partial reasons
     * only when idle.
     */
    private paint;
    private cancelDrawFailureAutoRetryRaf;
    private scheduleDrawFailureAutoRetry;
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
    resizeFromCanvas(options?: {
        skipRender?: boolean;
    }): boolean;
    /** True when a splitter/window resize arrived during draw/export and is not applied yet. */
    hasPendingCanvasResize(): boolean;
    private shouldDeferCanvasResize;
    /**
     * Applies the current CSS canvas size to the renderer. Does not defer:
     * callers must have checked `shouldDeferCanvasResize` or be inside a draw.
     */
    private applyCanvasResizeFromDom;
    /**
     * Every GPU resize must mark label textures stale (Windows/ANGLE) and cancel
     * a pan/zoom rAF that would paint into the cleared buffer.
     */
    private resizeRenderer;
    /**
     * Refill the default framebuffer after `renderer.resize()`. Does not rebuild
     * the scene; a coalesced full draw should follow for layout-correct axes.
     */
    private presentAfterResize;
    /** Authoritative present (export grow/restore) — ignores exportInProgress. */
    private presentCommittedScene;
    /**
     * Applies a resize that arrived while a full draw was mutating.
     * @returns true when the renderer size actually changed.
     */
    private flushPendingCanvasResize;
    private consumePendingCanvasResizeAfterIdle;
    /**
     * Re-mesure le canvas après stabilisation du layout (splitter / flex) et
     * force un fit initial. À appeler une fois après le premier setData post-mount.
     */
    settleInitialLayoutFit(): Promise<void>;
    /**
     * Clears hover and marks pattern textures stale before a visibility resume refresh.
     * Forces initial fit so axes cannot stay off-canvas after a bad viewport preserved
     * across tab hide/show.
     */
    prepareForResumeRefresh(): void;
    private cancelContextRestoreRafs;
    /**
     * Refresh rendering after window resize, visibility resume, or WebGL context restore.
     */
    refreshAfterResume(): void;
    /**
     * Resolves when all in-flight draws and exports have finished.
     */
    waitForIdle(): Promise<void>;
    private markDegenerateCanvasIfNeeded;
    private reapplyLastObservation;
    private bindWebGLContextHandlers;
    setData(observation: IObservation): void;
    getPausePeriods(): IPeriod[];
    getGraphRenderOptions(): IGraphRenderOptions;
    setGraphRenderOptions(options: Partial<IGraphRenderOptions>, drawOptions?: {
        redraw?: boolean;
    }): void;
    /**
     * Format-only present: relabel X ticks already in memory, sync screen-space
     * overlay, flush. Must not call prepareWorld (that path clears Y ticks and
     * swaps series buffers: missing axes / duplicated readings).
     */
    private canPresentTimeFormatWithoutWorldRebuild;
    /**
     * True when both axis *display* Graphics hold committed strokes.
     * Overlay tick labels in memory are not sufficient.
     */
    private hasCommittedAxisStrokes;
    private presentTimeFormatChange;
    setProtocol(protocol: IProtocol): void;
    getObservablePreferences(observableId: string): IGraphPreferences | null;
    updateObservablePreference(observableId: string, preference: Partial<IGraphPreferences>, options?: {
        redraw?: boolean;
    }): void;
    redrawCategory(_categoryId: string): void;
    redrawObservable(_observableId: string): void;
    isDrawInProgress(): boolean;
    /** Planifie un redraw complet. Réarme l'auto-retry pour cette tentative. */
    retryDraw(): void;
    /** Emit once per draw with the full error list (empty array on success). */
    private emitDrawErrors;
    /**
     * Present-only: display the last committed scene (axis strokes included).
     * Never starts a world rebuild. Hover, pan, zoom, and time-format labels
     * must go through this path. If the scene is mutating, failed, still
     * mid-draw, or has no committed axis strokes, skip: the in-flight build
     * will present, or retryDraw / autoRetry will rebuild.
     */
    requestRender(reason?: PaintReason): void;
    /** Build entry: rebuild the world, then present once. Never called from requestRender. */
    private scheduleDraw;
    draw(): Promise<void>;
    /** Queues an exclusive full redraw on drawChain (used by draw + export). */
    private enqueueDrawBody;
    private executeDrawBody;
    /**
     * Forces Pixi world matrices up to date after viewport pan/zoom.
     * Needed so hover `toGlobal`/`toLocal` (plot bounds, crosshair) stay correct.
     * Pixi 8: use getGlobalTransform() rather than a no-arg updateTransform().
     */
    private collectAxisLabelDescriptors;
    private syncAxisLabelOverlay;
    private refreshAxisLabelOverlay;
    /**
     * Étiquettes des frises et des traits verticaux : candidats relus à chaque scène construite,
     * placement recalculé à chaque reprojection. Sans l'option : rien.
     */
    private syncFriezeLabelOverlay;
    /** Zone utile des étiquettes de frise, en px overlay. */
    private getFriezeLabelBounds;
    private scheduleViewportPaint;
    private cancelViewportPaintRaf;
    private updateWorldTransforms;
    clear(): Promise<void>;
    private usesAxisLabelBounds;
    private getAxisLabelDescriptors;
    private getCanvasSize;
    /**
     * Hauteur totale requise pour un rendu hors-écran complet (export, mobile),
     * en tenant compte de la marge réelle nécessaire sous l'axe X pour les
     * labels selon leur taille et leur orientation (peut dépasser les 20px de
     * `YAxis.getRequiredHeight()` selon le format de temps choisi, ex. "Full").
     */
    private getRequiredCanvasHeight;
    private updateWorldBounds;
    private recalculateFitViewport;
    /** Selection is a persistent screen-space overlay, independent of hover and world builds. */
    setSelectedReadingTime(time: number | null): void;
    private syncSelectedReadingMarker;
    private getPlotBoundsInOverlay;
    private setViewportTransform;
    private setupZoomAndPan;
    /**
     * Active le retour visuel de l'interaction avec le tracé (curseur pointeur
     * au-dessus d'une ligne cliquable). `plotClick` est émis dans tous les cas.
     */
    setPlotInteraction(enabled: boolean): void;
    isPlotInteractionEnabled(): boolean;
    /**
     * Test de position sur le tracé pour un point du repère du plot (monde).
     * `null` tant qu'aucune scène cohérente n'est affichée.
     */
    hitTestPlotPoint(point: {
        x: number;
        y: number;
    }): PlotHit | null;
    /** Test de position pour un point écran (coordonnées client du navigateur). */
    hitTestAtClient(clientX: number, clientY: number): PlotHit | null;
    private emitPlotClickAt;
    /** Curseur au repos : pointeur au-dessus d'une ligne cliquable si l'hôte l'a demandé. */
    private resolveIdleCursor;
    private updateTimeScale;
    /**
     * Plage de temps visible sur l'axe X (zoom temporel, distinct du zoom
     * caméra). `null` = toute la chronique. La plage est ramenée dans les bornes
     * de données ; une plage invalide, de largeur nulle, hors données ou
     * couvrant toutes les données revient à `null`. Les graduations sont
     * recalculées sur la plage et les couches du monde sont découpées au tracé.
     * Émet `timeRange` avec la plage effective quand elle change.
     * @returns la plage effective, après le redessin
     */
    setTimeRange(range: GraphTimeRangeInput | null, options?: {
        redraw?: boolean;
    }): Promise<{
        start: Date;
        end: Date;
    } | null>;
    /** Plage de temps visible effective, ou `null` quand tout est affiché. */
    getTimeRange(): {
        start: Date;
        end: Date;
    } | null;
    /** Bornes de données de la chronique (START → dernier STOP), `null` sans relevés. */
    getDataTimeBounds(): {
        start: Date;
        end: Date;
    } | null;
    private emitTimeRangeIfChanged;
    /** Lifts the visible time range for a « whole chronicle » export. */
    private prepareExportTimeRange;
    isEngineReady(): boolean;
    /**
     * Canvas only after init() has created the renderer. PixiJS v8 `app.canvas`
     * reads `renderer.canvas` and throws if accessed earlier.
     */
    private getInitializedCanvas;
    zoomIn(): void;
    zoomOut(): void;
    resetView(): Promise<void>;
    getZoomLevel(): number;
    /**
     * Étirement indépendant par axe (x = temps, y = catégories), appliqué
     * par-dessus le zoom uniforme existant (pan/molette/+-, inchangé).
     * Redessine les axes/données pour appliquer axisStretch aux marques monde
     * (ticks, frises) ; les labels d'axe sont en screen-space (AxisLabelOverlay).
     * Passer `{ redraw: false }` pour mettre à jour le stretch sans peindre
     * (redrawFromObservation appelle toujours draw() après setData).
     */
    setAxisStretch(next: {
        x?: number;
        y?: number;
    }, options?: {
        redraw?: boolean;
    }): Promise<void>;
    getAxisStretch(): {
        x: number;
        y: number;
    };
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
    exportAsImage(format?: 'png' | 'jpeg', quality?: number, options?: GraphImageExportOptions): Promise<string | null>;
    exportAsSvg(options?: GraphSvgExportOptions): Promise<SvgDocument | null>;
    private queueExport;
    private runExport;
    destroy(): void;
    /**
     * Idempotent teardown. Safe during in-flight init(): if the renderer is not
     * ready yet, a later init() continuation calls this again to destroy the
     * Application created after destroy() returned.
     */
    private teardownPixiResources;
}
export {};
//# sourceMappingURL=index.d.ts.map