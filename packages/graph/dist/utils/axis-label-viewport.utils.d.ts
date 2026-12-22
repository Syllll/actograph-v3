import type { AxisLabelDescriptor } from '../layers/AxisLabelOverlay';
import { type CanvasSize, type ViewportState, type WorldBounds } from './viewport.utils';
/** Labels keep their pixel size while their anchor positions follow the camera. */
export declare function axisLabelViewportBounds(world: WorldBounds, labels: AxisLabelDescriptor[], scaleX: number, scaleY: number): {
    left: number;
    top: number;
    width: number;
    height: number;
};
export declare function fitAxisLabelViewport(world: WorldBounds, canvas: CanvasSize, labels: AxisLabelDescriptor[], stretch: {
    x: number;
    y: number;
}, minScale: number, maxScale: number): ViewportState;
export declare function clampAxisLabelViewport(viewport: ViewportState, world: WorldBounds, canvas: CanvasSize, labels: AxisLabelDescriptor[]): ViewportState;
//# sourceMappingURL=axis-label-viewport.utils.d.ts.map