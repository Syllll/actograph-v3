import { Container } from 'pixi.js';
import { type SvgDocument } from '../utils/svg-document';
/** Serializes only the committed, visible scene. No bitmap fallback. */
export declare function exportSvgScene(stage: Container, width: number, height: number, excluded?: ReadonlySet<Container>, origin?: {
    x: number;
    y: number;
}): SvgDocument;
//# sourceMappingURL=svg-scene-exporter.d.ts.map