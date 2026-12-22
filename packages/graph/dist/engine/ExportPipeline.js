import { computeFitViewport } from '../utils/viewport.utils';
import { unpremultiplyRgba } from '../utils/image-alpha.utils';
/**
 * Captures the rendered stage via renderer.extract (not app.canvas.toDataURL).
 */
export class ExportPipeline {
    constructor(deps) {
        this.deps = deps;
    }
    async exportAsImage(format, quality = 0.92, options = {}, prepareScene) {
        const transparent = format === 'png' && options.transparentBackground === true;
        return this.capturePreparedScene(async (stage) => {
            if (transparent) {
                // Pixi 8 WebGL readback keeps premultiplied RGB. Canvas2D ImageData
                // expects straight alpha; WebGPU/Canvas readbacks already provide it.
                const { pixels, width, height } = this.deps.app.renderer.extract.pixels({
                    target: stage, clearColor: [0, 0, 0, 0],
                });
                const canvas = document.createElement('canvas');
                canvas.width = width;
                canvas.height = height;
                const context = canvas.getContext('2d');
                if (!context)
                    throw new Error('PNG export: Canvas2D unavailable');
                const image = context.createImageData(width, height);
                image.data.set('gl' in this.deps.app.renderer ? unpremultiplyRgba(pixels) : pixels);
                context.putImageData(image, 0, 0);
                return canvas.toDataURL('image/png');
            }
            return this.deps.app.renderer.extract.base64({
                target: stage,
                format: format === 'jpeg' ? 'jpg' : 'png',
                quality,
                clearColor: '#ffffff',
            });
        }, prepareScene);
    }
    /** Shared export transaction: fit all categories, capture, restore even on error. */
    async capturePreparedScene(capture, prepareScene) {
        const { app, isInteractive, setHoverSuppressed } = this.deps;
        const renderer = app.renderer;
        const stage = app.stage;
        if (!renderer || !stage || !app.canvas) {
            return null;
        }
        // Closing the analysis screen can destroy Pixi while draw/extract awaits.
        const isAvailable = () => app.renderer === renderer && app.stage === stage && !stage.destroyed;
        setHoverSuppressed(true);
        const originalWidth = app.screen.width;
        const originalHeight = app.screen.height;
        const requiredHeight = this.deps.getRequiredCanvasHeight();
        const exportHeight = Math.max(originalHeight, requiredHeight);
        const savedViewport = this.deps.getViewportTransform();
        let resizedForExport = false;
        let image = null;
        let restoreScene = null;
        try {
            restoreScene = prepareScene?.() ?? null;
            if (isInteractive()) {
                if (exportHeight !== originalHeight) {
                    this.deps.resizeRenderer(originalWidth, exportHeight);
                    resizedForExport = true;
                }
                this.deps.updateWorldBounds();
                const exportCanvasSize = {
                    width: originalWidth,
                    height: exportHeight,
                };
                const zoomState = this.deps.getZoomState();
                const fitViewport = computeFitViewport(this.deps.getWorldBounds(), exportCanvasSize, zoomState.minScale, zoomState.maxScale);
                this.deps.setViewportTransform({ scale: fitViewport.scaleX, x: fitViewport.x, y: fitViewport.y }, { emitZoom: false, skipRender: true });
                // renderer.resize clears the default framebuffer (Windows/ANGLE).
                // Present before the async draw so the CSS box is not left empty.
                this.deps.presentCommittedScene();
            }
            // enqueueDrawBody paints on success via PixiApp.paint('draw-complete').
            await this.deps.enqueueDrawBody();
            if (!isAvailable())
                return null;
            image = await capture(stage, app.screen.width, app.screen.height);
        }
        catch (error) {
            if (!isAvailable())
                return null;
            throw error;
        }
        finally {
            try {
                const sceneChanged = restoreScene !== null;
                if (restoreScene) {
                    restoreScene();
                    restoreScene = null;
                }
                if (isAvailable() && !isInteractive() && sceneChanged) {
                    await this.deps.enqueueDrawBody();
                }
                if (isAvailable() && isInteractive()) {
                    if (resizedForExport) {
                        this.deps.resizeRenderer(originalWidth, originalHeight);
                        this.deps.updateWorldBounds();
                        this.deps.recalculateFitViewport();
                    }
                    this.deps.setViewportTransform(savedViewport, { emitZoom: false, skipRender: true });
                    this.deps.presentCommittedScene();
                    await this.deps.enqueueDrawBody();
                }
            }
            finally {
                if (isAvailable())
                    setHoverSuppressed(false);
            }
        }
        return isAvailable() ? image : null;
    }
}
//# sourceMappingURL=ExportPipeline.js.map