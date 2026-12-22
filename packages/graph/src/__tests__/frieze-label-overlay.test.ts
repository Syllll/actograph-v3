// Pixi checks the user agent on import, including under Node 20.
if (typeof navigator === 'undefined') {
  Object.defineProperty(globalThis, 'navigator', { value: { userAgent: 'Node.js' }, configurable: true });
}

// Triangulation is used by the GPU renderer, not by SVG serialization.
jest.mock(require.resolve('earcut', { paths: [require.resolve('pixi.js')] }), () => ({ __esModule: true, default: () => [] }));

import { CanvasTextMetrics, Container, Text } from 'pixi.js';
import { FriezeLabelOverlay } from '../layers/FriezeLabelOverlay';
import { exportSvgScene } from '../engine/svg-scene-exporter';
import type { FriezeLabelCandidate } from '../utils/frieze-label-layout.utils';
import * as layoutUtils from '../utils/frieze-label-layout.utils';
import { PixiApp } from '../pixi-app';

const candidates: FriezeLabelCandidate[] = [
  { id: 'p:1', categoryId: 'p', text: 'Cheffe', x1: 100, x2: 300, top: 100, bottom: 126, background: '#1e3a8a' },
  { id: 'p:2', categoryId: 'p', text: 'Stagiaire', x1: 300, x2: 305, top: 100, bottom: 126, background: '#fde047' },
];

function overlay(zoom = 1) {
  const layer = new FriezeLabelOverlay();
  layer.setProjectors({
    // Zoom caméra : le monde est mis à l'échelle, les étiquettes non.
    worldToOverlay: (p) => ({ x: p.x * zoom, y: p.y * zoom }),
    getBounds: () => ({ minX: 80, maxX: 900, minY: 0, maxY: 600 }),
  });
  return layer;
}

const texts = (layer: FriezeLabelOverlay) =>
  layer.container.children.filter((child): child is Text => child instanceof Text && child.visible);

describe('FriezeLabelOverlay', () => {
  it('draws nothing and creates no text when the option is off', () => {
    const layer = overlay();
    layer.sync(candidates, { mode: 'off', fontSize: 12 });
    expect(layer.getPlacements()).toEqual([]);
    expect(layer.container.children.filter((child) => child instanceof Text)).toHaveLength(0);
  });

  it('places labels in screen space and follows the camera zoom without scaling the text', () => {
    const layer = overlay();
    layer.sync(candidates, { mode: 'auto', fontSize: 12 });
    expect(layer.getPlacements().map((p) => [p.text, p.placement])).toEqual([
      ['Cheffe', 'inside'], ['Stagiaire', 'above'],
    ]);
    const cheffe = texts(layer).find((text) => text.text === 'Cheffe')!;
    expect([cheffe.x, cheffe.y, cheffe.style.fill, cheffe.style.fontSize]).toEqual([200, 113, '#ffffff', 12]);

    const zoomed = overlay(2);
    zoomed.sync(candidates, { mode: 'auto', fontSize: 12 });
    const moved = texts(zoomed).find((text) => text.text === 'Cheffe')!;
    expect([moved.x, moved.y, moved.style.fontSize]).toEqual([400, 226, 12]);
  });

  it('reuses its texts and hides the extra ones on the next pass', () => {
    const layer = overlay();
    layer.sync(candidates, { mode: 'auto', fontSize: 12 });
    const before = layer.container.children.length;
    layer.sync(candidates.slice(0, 1), { mode: 'inside', fontSize: 12 });
    expect(layer.container.children.length).toBe(before);
    expect(texts(layer).map((text) => text.text)).toEqual(['Cheffe']);

    const kept = texts(layer)[0];
    layer.sync(candidates.slice(0, 1), { mode: 'inside', fontSize: 12, recreate: true });
    expect(texts(layer)[0]).not.toBe(kept);
    expect(texts(layer).map((text) => text.text)).toEqual(['Cheffe']);
  });

  it('is included in the SVG export, text and leader line', () => {
    const measure = jest.spyOn(CanvasTextMetrics, 'measureText').mockReturnValue({
      lines: ['Cheffe'], lineWidths: [36], maxLineWidth: 36, lineHeight: 14,
      fontProperties: { ascent: 11, descent: 3, fontSize: 12 },
    } as CanvasTextMetrics);
    try {
      const stage = new Container();
      const layer = overlay();
      stage.addChild(layer.container);
      layer.sync(candidates, { mode: 'auto', fontSize: 12 });
      const { markup } = exportSvgScene(stage, 1000, 600);
      expect(markup).toContain('Cheffe');
      expect(markup).toContain('fill="#ffffff"');
      expect(markup).toContain('#333333');
    } finally {
      measure.mockRestore();
    }
  });
});

describe('PixiApp and frieze labels', () => {
  it('does not even collect candidates without the option (historical rendering)', () => {
    const app = new PixiApp();
    const collect = jest.spyOn(layoutUtils, 'collectFriezeLabelCandidates');
    const layer = new FriezeLabelOverlay();
    const sync = jest.spyOn(layer, 'sync');
    Object.assign(app, { friezeLabelOverlay: layer, graphEngine: { buildContext: () => ({}) } });
    (app as unknown as { syncFriezeLabelOverlay: () => void }).syncFriezeLabelOverlay();
    expect(collect).not.toHaveBeenCalled();
    expect(sync).toHaveBeenCalledWith([], { mode: 'off', fontSize: 12, recreate: false });
    collect.mockRestore();
  });
});
