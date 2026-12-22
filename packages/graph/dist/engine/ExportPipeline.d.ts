import type { Application, Container } from 'pixi.js';
import type { WorldBounds } from '../utils/viewport.utils';
/**
 * Étendue temporelle exportée : `visible` (défaut) suit la plage de temps
 * visible si elle est active ; `full` exporte toute la chronique.
 */
export type GraphExportTimeRangeMode = 'visible' | 'full';
export interface GraphImageExportOptions {
    /** Only PNG can have a transparent global background. Data fills are preserved. */
    transparentBackground?: boolean;
    timeRange?: GraphExportTimeRangeMode;
}
export interface GraphSvgExportOptions {
    timeRange?: GraphExportTimeRangeMode;
}
/**
 * Temporary scene change applied before the export draw (e.g. lift the
 * visible time range). Returns the restore callback, or null when nothing
 * changed.
 */
export type PrepareExportScene = () => (() => void) | null;
export interface ExportPipelineDeps {
    app: Application;
    isInteractive: () => boolean;
    getRequiredCanvasHeight: () => number;
    enqueueDrawBody: () => Promise<void>;
    setViewportTransform: (transform: {
        scale?: number;
        x?: number;
        y?: number;
    }, options?: {
        emitZoom?: boolean;
        skipRender?: boolean;
    }) => void;
    updateWorldBounds: () => void;
    recalculateFitViewport: () => void;
    getWorldBounds: () => WorldBounds;
    getZoomState: () => {
        scale: number;
        minScale: number;
        maxScale: number;
    };
    getViewportTransform: () => {
        scale: number;
        x: number;
        y: number;
    };
    setHoverSuppressed: (suppressed: boolean) => void;
    resizeRenderer: (width: number, height: number) => void;
    presentCommittedScene: () => void;
}
/**
 * Captures the rendered stage via renderer.extract (not app.canvas.toDataURL).
 */
export declare class ExportPipeline {
    private readonly deps;
    constructor(deps: ExportPipelineDeps);
    exportAsImage(format: 'png' | 'jpeg', quality?: number, options?: GraphImageExportOptions, prepareScene?: PrepareExportScene): Promise<string | null>;
    /** Shared export transaction: fit all categories, capture, restore even on error. */
    capturePreparedScene<T>(capture: (stage: Container, width: number, height: number) => T | Promise<T>, prepareScene?: PrepareExportScene): Promise<T | null>;
}
//# sourceMappingURL=ExportPipeline.d.ts.map