import type { Application, Container } from 'pixi.js';
import { computeFitViewport } from '../utils/viewport.utils';
import { unpremultiplyRgba } from '../utils/image-alpha.utils';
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
  /** Faux : image sans les annotations. Vrai par défaut : elles sont exportées si elles sont affichées. */
  annotations?: boolean;
}

export interface GraphSvgExportOptions {
  timeRange?: GraphExportTimeRangeMode;
  /** Faux : image sans les annotations. Vrai par défaut : elles sont exportées si elles sont affichées. */
  annotations?: boolean;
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
  setViewportTransform: (
    transform: { scale?: number; x?: number; y?: number },
    options?: { emitZoom?: boolean; skipRender?: boolean },
  ) => void;
  updateWorldBounds: () => void;
  recalculateFitViewport: () => void;
  getWorldBounds: () => WorldBounds;
  getZoomState: () => { scale: number; minScale: number; maxScale: number };
  getViewportTransform: () => { scale: number; x: number; y: number };
  setHoverSuppressed: (suppressed: boolean) => void;
  resizeRenderer: (width: number, height: number) => void;
  presentCommittedScene: () => void;
}

/**
 * Captures the rendered stage via renderer.extract (not app.canvas.toDataURL).
 */
export class ExportPipeline {
  constructor(private readonly deps: ExportPipelineDeps) {}

  async exportAsImage(
    format: 'png' | 'jpeg',
    quality = 0.92,
    options: GraphImageExportOptions = {},
    prepareScene?: PrepareExportScene,
  ): Promise<string | null> {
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
        if (!context) throw new Error('PNG export: Canvas2D unavailable');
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
  async capturePreparedScene<T>(
    capture: (stage: Container, width: number, height: number) => T | Promise<T>,
    prepareScene?: PrepareExportScene,
  ): Promise<T | null> {
    const { app, isInteractive, setHoverSuppressed } = this.deps;

    const renderer = app.renderer;
    const stage = app.stage;
    if (!renderer || !stage || !app.canvas) {
      return null;
    }
    // Closing the analysis screen can destroy Pixi while draw/extract awaits.
    const isAvailable = () =>
      app.renderer === renderer && app.stage === stage && !stage.destroyed;

    setHoverSuppressed(true);

    const originalWidth = app.screen.width;
    const originalHeight = app.screen.height;

    const savedViewport = this.deps.getViewportTransform();

    let resizedForExport = false;
    let image: T | null = null;
    let restoreScene: (() => void) | null = null;
    try {
      restoreScene = prepareScene?.() ?? null;
      // Après la préparation de la scène : une plage levée change les
      // libellés de l'axe X, donc la hauteur qu'il leur faut.
      const exportHeight = Math.max(originalHeight, this.deps.getRequiredCanvasHeight());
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
        const fitViewport = computeFitViewport(
          this.deps.getWorldBounds(),
          exportCanvasSize,
          zoomState.minScale,
          zoomState.maxScale,
        );
        this.deps.setViewportTransform(
          { scale: fitViewport.scaleX, x: fitViewport.x, y: fitViewport.y },
          { emitZoom: false, skipRender: true },
        );
        // renderer.resize clears the default framebuffer (Windows/ANGLE).
        // Present before the async draw so the CSS box is not left empty.
        this.deps.presentCommittedScene();
      }

      // enqueueDrawBody paints on success via PixiApp.paint('draw-complete').
      await this.deps.enqueueDrawBody();
      if (!isAvailable()) return null;

      image = await capture(stage, app.screen.width, app.screen.height);
    } catch (error) {
      if (!isAvailable()) return null;
      throw error;
    } finally {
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
      } finally {
        if (isAvailable()) setHoverSuppressed(false);
      }
    }
    return isAvailable() ? image : null;
  }
}
