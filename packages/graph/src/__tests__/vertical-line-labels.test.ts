// Pixi checks the user agent on import, including under Node 20.
if (typeof navigator === 'undefined') {
  Object.defineProperty(globalThis, 'navigator', { value: { userAgent: 'Node.js' }, configurable: true });
}

// Triangulation is used by the GPU renderer, not by SVG serialization.
jest.mock(require.resolve('earcut', { paths: [require.resolve('pixi.js')] }), () => ({ __esModule: true, default: () => [] }));

import { Application, CanvasTextMetrics, Container } from 'pixi.js';
import {
  DisplayModeEnum,
  ProtocolItemActionEnum,
  ProtocolItemTypeEnum,
  ReadingTypeEnum,
  getEffectiveDisplayMode,
  type IReading,
} from '@actograph/core';
import { FriezeLabelOverlay } from '../layers/FriezeLabelOverlay';
import { VerticalLineLayer } from '../layers/VerticalLineLayer';
import { exportSvgScene } from '../engine/svg-scene-exporter';
import {
  FRIEZE_LABEL_OFFSET,
  VERTICAL_LINE_LABEL_OFFSET,
  layoutFriezeLabels,
  type FriezeLabelBox,
} from '../utils/frieze-label-layout.utils';
import { collectVerticalLineLabelCandidates } from '../utils/vertical-line.utils';
import { createMockGraphContext } from './test-helpers/mock-graph-context';
import type { ProtocolItem } from '../utils/protocol.utils';

const FONT = 10;
const TEXT_HEIGHT = FONT * 1.2;

const line = (id: string, x: number, width = 40, top = 0, bottom = 300): FriezeLabelBox => ({
  id, text: id, textWidth: width, left: x, right: x, top, bottom, background: '#ffffff', kind: 'verticalLine',
});

const layout = (boxes: FriezeLabelBox[], mode: 'auto' | 'inside' = 'auto') =>
  layoutFriezeLabels(boxes, { mode, fontSize: FONT, minX: 0, maxX: 500, minY: 0, maxY: 400 });

describe('placement des étiquettes de trait vertical', () => {
  it('pose l\'étiquette en haut du trait, à sa droite, sans trait de rappel', () => {
    const [placement] = layout([line('A', 100)]);
    expect(placement).toEqual({
      id: 'A', text: 'A', x: 100 + VERTICAL_LINE_LABEL_OFFSET + 20, y: FRIEZE_LABEL_OFFSET + TEXT_HEIGHT / 2,
      fill: '#333333', placement: 'line', leader: null,
    });
  });

  it('passe à gauche du trait contre le bord droit', () => {
    const [placement] = layout([line('A', 480)]);
    expect(placement!.x).toBe(480 - VERTICAL_LINE_LABEL_OFFSET - 20);
  });

  it('descend d\'une rangée pour éviter un chevauchement, sinon omet', () => {
    const placements = layout([line('A', 100), line('B', 110), line('C', 120, 40, 0, 20)]);
    expect(placements.map((p) => p.id)).toEqual(['A', 'B']);
    expect(placements[1]!.y).toBeGreaterThan(placements[0]!.y + TEXT_HEIGHT);
  });

  it('s\'applique aussi en mode « inside », et ignore un trait hors de l\'écran', () => {
    expect(layout([line('A', 100)], 'inside')).toHaveLength(1);
    expect(layout([line('A', -10), line('B', 600)])).toEqual([]);
  });

  it('ne déplace pas les étiquettes des frises (non-régression)', () => {
    const state: FriezeLabelBox = {
      id: 's', text: 'Cheffe', textWidth: 30, left: 10, right: 200, top: 100, bottom: 126, background: '#000000',
    };
    expect(layout([state, line('A', 300)]).find((p) => p.id === 's'))
      .toEqual(layout([state]).find((p) => p.id === 's'));
  });
});

describe('export SVG des traits verticaux', () => {
  it('contient les traits et leurs étiquettes', () => {
    const measure = jest.spyOn(CanvasTextMetrics, 'measureText').mockReturnValue({
      lines: ['Déménagement'], lineWidths: [70], maxLineWidth: 70, lineHeight: 14,
      fontProperties: { ascent: 11, descent: 3, fontSize: 12 },
    } as CanvasTextMetrics);
    try {
      const jalons = {
        id: 'jalons', name: 'Jalons', type: 'category', action: ProtocolItemActionEnum.Discrete,
        graphPreferences: { displayMode: DisplayModeEnum.VerticalLine },
        children: [{ id: 'o', name: 'Déménagement', type: ProtocolItemTypeEnum.Observable }],
      } as ProtocolItem;
      const readings = [
        { type: ReadingTypeEnum.DATA, dateTime: new Date('2020-01-12T00:00:00.000Z'), name: 'Déménagement' },
      ] as IReading[];
      const ctx = createMockGraphContext({
        readingsPerCategory: [{ category: jalons, readings }],
        getEffectiveDisplayMode: (item) => getEffectiveDisplayMode(item),
        getDateTimePos: () => 120,
        getObservablePreferences: () => ({ color: '#ab1234' }),
      });
      const stage = new Container();
      const layer = new VerticalLineLayer({} as Application, { createTilingSprite: jest.fn(), release: jest.fn() } as never);
      stage.addChild(layer.container);
      layer.prepare(ctx);
      layer.commit();

      const labels = new FriezeLabelOverlay();
      labels.setProjectors({
        worldToOverlay: (p) => p,
        getBounds: () => ({ minX: 0, maxX: 800, minY: 0, maxY: 400 }),
      });
      stage.addChild(labels.container);
      labels.sync(collectVerticalLineLabelCandidates(ctx), { mode: 'auto', fontSize: 12 });

      const { markup } = exportSvgScene(stage, 800, 400);
      expect(markup).toContain('#ab1234');
      expect(markup).toContain('M120 0');
      expect(markup).toContain('Déménagement');
    } finally {
      measure.mockRestore();
    }
  });
});
