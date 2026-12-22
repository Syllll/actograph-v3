import { Application, Container } from 'pixi.js';
import type { GraphContext } from './GraphContext';
import type { PatternTextureStore } from '../gpu/PatternTextureStore';
import type { DataArea } from '../pixi-app/data-area';
import type { YAxis } from '../pixi-app/axis/y-axis';
import type { xAxis } from '../pixi-app/axis/x-axis';
import type { DrawError } from './types';
export interface GraphEngineOptions {
    app: Application;
    plot: Container;
    dataArea: DataArea;
    yAxis: YAxis;
    xAxis: xAxis;
    patternStore: PatternTextureStore;
}
export interface WorldClipRect {
    x: number;
    y: number;
    width: number;
    height: number;
}
/**
 * Rectangle de découpe des couches monde : de l'axe Y à la borne de fin de
 * l'axe X, toute la hauteur du tracé (avec marge verticale : seul le
 * débordement horizontal est visé).
 */
export declare function computeWorldClipRect(bounds: {
    bottomLeft: {
        x: number;
        y: number;
    };
    topRight: {
        x: number;
        y: number;
    };
}, timeEndX: number, verticalMargin: number): WorldClipRect | null;
export declare class GraphEngine {
    readonly worldRoot: Container;
    private readonly dataArea;
    private readonly yAxis;
    private readonly xAxis;
    private readonly patternStore;
    private readonly axisLayer;
    private readonly backgroundLayer;
    private readonly verticalLineLayer;
    private readonly friezeLayer;
    private readonly seriesLayer;
    private readonly pauseLayer;
    private lastDrawErrors;
    /**
     * Masque rectangulaire des couches monde quand une plage de temps visible
     * est active : rien ne déborde à gauche de l'axe Y ni après la borne de fin.
     * Absent (null) sans plage : scène strictement identique à l'historique.
     */
    private worldClip;
    private worldClipRect;
    constructor(options: GraphEngineOptions);
    buildContext(): GraphContext;
    getLastDrawErrors(): ReadonlyArray<DrawError>;
    /**
     * Rebuilds the world scene into paint buffers, then commits atomically.
     * @returns false when axis bounds are unavailable (no commit; display unchanged).
     */
    prepareWorld(): boolean;
    /**
     * Legacy teardown: destroys category graphics on the visible display buffer
     * immediately. Not wired from PixiApp; full-paint path uses prepareWorld only.
     */
    pruneStaleCategories(activeCategoryIds: Set<string>): void;
    /**
     * Legacy teardown: destroys category graphics on the visible display buffer
     * immediately. Not used by the full-paint path (prepareWorld / commit).
     */
    clearCategoryAllLayers(categoryId: string): void;
    redrawCategory(_categoryId: string): boolean;
    redrawObservable(_observableId: string): boolean;
    hasPatternSprites(): boolean;
    clearPatternSprites(): void;
    /** Rectangle de découpe courant (null sans plage visible). */
    getWorldClipRect(): WorldClipRect | null;
    private applyWorldClip;
    clearAll(): void;
    /** Legacy teardown — destroys display immediately; not used by full-paint path. */
    private clearCategoryInOtherLayers;
    private getObservablePreferencesForReading;
}
//# sourceMappingURL=GraphEngine.d.ts.map