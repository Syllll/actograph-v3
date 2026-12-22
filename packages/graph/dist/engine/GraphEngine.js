import { Container, Graphics } from 'pixi.js';
import { DisplayModeEnum, getEffectiveDisplayMode, mergeGraphPreferences, } from '@actograph/core';
import { AxisLayer } from '../layers/AxisLayer';
import { BackgroundLayer } from '../layers/BackgroundLayer';
import { FriezeLayer } from '../layers/FriezeLayer';
import { VerticalLineLayer } from '../layers/VerticalLineLayer';
import { SeriesLayer } from '../layers/SeriesLayer';
import { PauseOverlayLayer } from '../layers/PauseOverlayLayer';
/**
 * Rectangle de découpe des couches monde : de l'axe Y à la borne de fin de
 * l'axe X, toute la hauteur du tracé (avec marge verticale : seul le
 * débordement horizontal est visé).
 */
export function computeWorldClipRect(bounds, timeEndX, verticalMargin) {
    const left = bounds.bottomLeft.x;
    const right = timeEndX;
    const top = Math.min(bounds.topRight.y, bounds.bottomLeft.y) - verticalMargin;
    const bottom = Math.max(bounds.topRight.y, bounds.bottomLeft.y) + verticalMargin;
    if (![left, right, top, bottom].every(Number.isFinite) || right <= left || bottom <= top) {
        return null;
    }
    return { x: left, y: top, width: right - left, height: bottom - top };
}
export class GraphEngine {
    constructor(options) {
        this.lastDrawErrors = [];
        /**
         * Masque rectangulaire des couches monde quand une plage de temps visible
         * est active : rien ne déborde à gauche de l'axe Y ni après la borne de fin.
         * Absent (null) sans plage : scène strictement identique à l'historique.
         */
        this.worldClip = null;
        this.worldClipRect = null;
        this.dataArea = options.dataArea;
        this.yAxis = options.yAxis;
        this.xAxis = options.xAxis;
        this.patternStore = options.patternStore;
        this.worldRoot = new Container();
        this.backgroundLayer = new BackgroundLayer(options.app, this.patternStore);
        this.verticalLineLayer = new VerticalLineLayer(options.app, this.patternStore);
        this.friezeLayer = new FriezeLayer(options.app, this.patternStore);
        this.seriesLayer = new SeriesLayer(options.app, this.patternStore);
        this.pauseLayer = new PauseOverlayLayer(options.app);
        this.worldRoot.addChild(this.backgroundLayer.container);
        // Traits verticaux : au-dessus des arrière-plans, sous les frises et séries.
        this.worldRoot.addChild(this.verticalLineLayer.container);
        this.worldRoot.addChild(this.friezeLayer.container);
        this.worldRoot.addChild(this.seriesLayer.container);
        this.worldRoot.addChild(this.pauseLayer.container);
        const plotChildIndex = options.plot.getChildIndex(options.dataArea);
        options.plot.addChildAt(this.worldRoot, plotChildIndex);
        this.axisLayer = new AxisLayer(this.yAxis, this.xAxis);
    }
    buildContext() {
        const dataArea = this.dataArea;
        const yAxis = this.yAxis;
        const xAxis = this.xAxis;
        return {
            observation: dataArea.getObservation(),
            protocol: dataArea.getProtocol(),
            patternStore: this.patternStore,
            graphRenderOptions: dataArea.getGraphRenderOptions(),
            axisStretch: dataArea.getAxisStretch(),
            pausePeriods: dataArea.getPausePeriods(),
            readingsPerCategory: dataArea.getReadingsPerCategory(),
            getYPos: (categoryId, observableName) => 
            // Lookup scopé : un "On"/"Off" d'une autre catégorie ne doit pas
            // servir de repli (bande d'arrière-plan ou série sur la mauvaise ligne).
            yAxis.getPosFromCategoryObservable(categoryId, observableName),
            getDateTimePos: (date) => xAxis.getPosFromDateTime(date),
            getAxisBounds: () => {
                const yAxisStart = yAxis.getAxisStart();
                const yAxisEnd = yAxis.getAxisEnd();
                if (!yAxisStart || !yAxisEnd) {
                    return null;
                }
                const xAxisEnd = xAxis.getAxisEnd();
                if (typeof xAxisEnd?.x !== 'number') {
                    return null;
                }
                return {
                    bottomLeft: yAxisStart,
                    topRight: {
                        x: xAxisEnd.x,
                        y: yAxisEnd.y,
                    },
                };
            },
            getVisibleXBounds: () => {
                if (!xAxis.isTimeRangeActive())
                    return null;
                const yAxisStart = yAxis.getAxisStart();
                const right = xAxis.getTimeEndPos();
                if (!yAxisStart || right === null || !Number.isFinite(yAxisStart.x))
                    return null;
                return right > yAxisStart.x ? { left: yAxisStart.x, right } : null;
            },
            getFriezeInfo: (categoryId) => yAxis.getFriezeInfo(categoryId),
            getObservablePreferences: (category, observableName) => this.getObservablePreferencesForReading(category, observableName),
            getCategoryById: (categoryId) => dataArea.getCategoryById(categoryId),
            getEffectiveDisplayMode: (category) => getEffectiveDisplayMode(category),
        };
    }
    getLastDrawErrors() {
        return this.lastDrawErrors;
    }
    /**
     * Rebuilds the world scene into paint buffers, then commits atomically.
     * @returns false when axis bounds are unavailable (no commit; display unchanged).
     */
    prepareWorld() {
        const errors = [];
        const prepareOptions = {
            onCategoryError: (error) => errors.push(error),
        };
        const ctx = this.buildContext();
        // Axes first: getAxisStart/End are only set inside yAxis/xAxis.draw().
        // Checking bounds before that made the first (and every) prepareWorld
        // return early with an empty scene.
        this.axisLayer.prepare(ctx);
        const bounds = ctx.getAxisBounds();
        if (!bounds) {
            this.lastDrawErrors = errors;
            return false;
        }
        this.dataArea.prepareHitArea(bounds.bottomLeft, bounds.topRight);
        this.backgroundLayer.prepare(ctx, prepareOptions);
        this.verticalLineLayer.prepare(ctx, prepareOptions);
        this.friezeLayer.prepare(ctx, prepareOptions);
        this.seriesLayer.prepare(ctx, prepareOptions);
        this.pauseLayer.prepare(ctx);
        const clipRect = this.xAxis.isTimeRangeActive()
            ? computeWorldClipRect(bounds, this.xAxis.getTimeEndPos() ?? bounds.topRight.x, Math.max(1, Math.abs(bounds.bottomLeft.y - bounds.topRight.y)))
            : null;
        this.axisLayer.commit();
        this.backgroundLayer.commit();
        this.verticalLineLayer.commit();
        this.friezeLayer.commit();
        this.seriesLayer.commit();
        this.pauseLayer.commit();
        // Applied with the commit so the clip and the world stay coherent.
        this.applyWorldClip(clipRect);
        this.lastDrawErrors = errors;
        return true;
    }
    /**
     * Legacy teardown: destroys category graphics on the visible display buffer
     * immediately. Not wired from PixiApp; full-paint path uses prepareWorld only.
     */
    pruneStaleCategories(activeCategoryIds) {
        this.backgroundLayer.pruneStaleCategories(activeCategoryIds);
        this.verticalLineLayer.pruneStaleCategories(activeCategoryIds);
        this.friezeLayer.pruneStaleCategories(activeCategoryIds);
        this.seriesLayer.pruneStaleCategories(activeCategoryIds);
    }
    /**
     * Legacy teardown: destroys category graphics on the visible display buffer
     * immediately. Not used by the full-paint path (prepareWorld / commit).
     */
    clearCategoryAllLayers(categoryId) {
        this.backgroundLayer.clearCategory(categoryId);
        this.verticalLineLayer.clearCategory(categoryId);
        this.friezeLayer.clearCategory(categoryId);
        this.seriesLayer.clearCategory(categoryId);
    }
    redrawCategory(_categoryId) {
        return this.prepareWorld();
    }
    redrawObservable(_observableId) {
        return this.prepareWorld();
    }
    hasPatternSprites() {
        return this.backgroundLayer.hasPatternSprites() || this.friezeLayer.hasPatternSprites();
    }
    clearPatternSprites() {
        this.backgroundLayer.clearPatternSprites();
        this.friezeLayer.clearPatternSprites();
    }
    /** Rectangle de découpe courant (null sans plage visible). */
    getWorldClipRect() {
        return this.worldClipRect ? { ...this.worldClipRect } : null;
    }
    applyWorldClip(rect) {
        this.worldClipRect = rect;
        if (!rect) {
            if (this.worldClip) {
                this.worldRoot.mask = null;
                this.worldRoot.removeChild(this.worldClip);
                this.worldClip.destroy();
                this.worldClip = null;
            }
            return;
        }
        if (!this.worldClip) {
            this.worldClip = new Graphics();
            this.worldClip.label = 'world-time-range-clip';
            this.worldRoot.addChild(this.worldClip);
            this.worldRoot.mask = this.worldClip;
        }
        this.worldClip.clear();
        this.worldClip.rect(rect.x, rect.y, rect.width, rect.height).fill({ color: 0xffffff });
    }
    clearAll() {
        this.applyWorldClip(null);
        this.backgroundLayer.clearAll();
        this.verticalLineLayer.clearAll();
        this.friezeLayer.clearAll();
        this.seriesLayer.clearAll();
        this.pauseLayer.clear();
    }
    /** Legacy teardown — destroys display immediately; not used by full-paint path. */
    clearCategoryInOtherLayers(categoryId, mode) {
        if (mode !== DisplayModeEnum.Background) {
            this.backgroundLayer.clearCategory(categoryId);
        }
        if (mode !== DisplayModeEnum.VerticalLine) {
            this.verticalLineLayer.clearCategory(categoryId);
        }
        if (mode !== DisplayModeEnum.Frieze) {
            this.friezeLayer.clearCategory(categoryId);
        }
        if (mode !== DisplayModeEnum.Normal) {
            this.seriesLayer.clearCategory(categoryId);
        }
    }
    getObservablePreferencesForReading(category, observableName) {
        const protocol = this.dataArea.getProtocol();
        if (!protocol || !category.children?.length || !observableName) {
            return null;
        }
        const observable = category.children.find((obs) => {
            if (obs.name !== observableName) {
                return false;
            }
            const type = (obs.type || '').toLowerCase();
            return type === '' || type === 'observable';
        });
        if (!observable) {
            return null;
        }
        return mergeGraphPreferences(category.graphPreferences, observable.graphPreferences);
    }
}
//# sourceMappingURL=GraphEngine.js.map