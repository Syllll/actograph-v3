jest.mock('pixi.js', () => {
  class MockDisplayObject {
    eventMode = 'auto';
    children: unknown[] = [];
    addChild(child: unknown) {
      this.children.push(child);
      return child;
    }
    addChildAt(child: unknown, index: number) {
      this.children.splice(index, 0, child);
      return child;
    }
    removeChild(child: unknown) {
      const idx = this.children.indexOf(child);
      if (idx >= 0) this.children.splice(idx, 1);
      return child;
    }
    destroy() {}
    clear = jest.fn().mockReturnThis();
    rect = jest.fn().mockReturnThis();
    fill = jest.fn().mockReturnThis();
    ellipse = jest.fn().mockReturnThis();
    setFillStyle = jest.fn().mockReturnThis();
    setStrokeStyle = jest.fn().mockReturnThis();
    moveTo = jest.fn().mockReturnThis();
    lineTo = jest.fn().mockReturnThis();
    stroke = jest.fn().mockReturnThis();
  }
  return {
    Application: class {},
    Container: MockDisplayObject,
    Graphics: MockDisplayObject,
    TilingSprite: class extends MockDisplayObject {},
  };
});

import { Application } from 'pixi.js';
import { DisplayModeEnum, ProtocolItemActionEnum, ReadingTypeEnum, type IReading } from '@actograph/core';
import { BackgroundLayer } from '../layers/BackgroundLayer';
import { FriezeLayer } from '../layers/FriezeLayer';
import { SeriesLayer } from '../layers/SeriesLayer';
import { PauseOverlayLayer } from '../layers/PauseOverlayLayer';
import { createMockGraphContext } from './test-helpers/mock-graph-context';
import type { ProtocolItem } from '../utils/protocol.utils';
import type { VisibleXBounds } from '../utils/visible-x-bounds.utils';
import { clipXSpan, isPastVisibleTimeEnd, isXVisible } from '../utils/visible-x-bounds.utils';
import * as safeGraphicsUtils from '../utils/safe-graphics.utils';
import * as pauseOverlayUtils from '../utils/pause-overlay.utils';

const patternStore = { createTilingSprite: jest.fn(), release: jest.fn() } as never;

const category = {
  id: 'cat-long',
  name: 'Longue chronique',
  type: 'category',
  action: ProtocolItemActionEnum.Continuous,
  children: [
    { id: 'obs-a', name: 'A', type: 'observable' },
    { id: 'obs-b', name: 'B', type: 'observable' },
  ],
} as ProtocolItem;

// Abscisses monde inventées : un relevé très en amont (−10^7 px), un dans
// la plage, un très en aval (+10^7 px).
const X_BY_ISO: Record<string, number> = {
  '2000-01-01T00:00:00.000Z': -1e7,
  '2020-01-01T00:00:00.000Z': 300,
  '2040-01-01T00:00:00.000Z': 1e7,
};

const readings: IReading[] = [
  { type: ReadingTypeEnum.DATA, dateTime: new Date('2000-01-01T00:00:00.000Z'), name: 'A' },
  { type: ReadingTypeEnum.DATA, dateTime: new Date('2020-01-01T00:00:00.000Z'), name: 'B' },
  { type: ReadingTypeEnum.STOP, dateTime: new Date('2040-01-01T00:00:00.000Z'), name: 'stop' },
] as IReading[];

const VISIBLE: VisibleXBounds = { left: 100, right: 700 };

function ctxFor(mode: DisplayModeEnum, visible: VisibleXBounds | null) {
  return createMockGraphContext({
    readingsPerCategory: [{ category, readings }],
    getEffectiveDisplayMode: () => mode,
    getDateTimePos: (date) => X_BY_ISO[new Date(date).toISOString()] ?? NaN,
    getYPos: (_categoryId, name) => (name === 'A' ? 200 : 150),
    getVisibleXBounds: () => visible,
    getObservablePreferences: () => ({ color: '#123456' }),
  });
}

function rectXs(spy: jest.SpyInstance): Array<[number, number]> {
  return spy.mock.calls.map((call) => [call[1] as number, call[3] as number]);
}

afterEach(() => jest.restoreAllMocks());

describe('visible-x-bounds utils', () => {
  it('sans plage renvoie le segment et la visibilité inchangés', () => {
    expect(clipXSpan(-1e7, 1e7, null)).toEqual({ x1: -1e7, x2: 1e7 });
    expect(isXVisible(-1e7, null)).toBe(true);
  });

  it('tronque, ignore et garde le sens du segment', () => {
    expect(clipXSpan(-1e7, 300, VISIBLE)).toEqual({ x1: 100, x2: 300 });
    expect(clipXSpan(300, -1e7, VISIBLE)).toEqual({ x1: 300, x2: 100 });
    expect(clipXSpan(-1e7, 50, VISIBLE)).toBeNull();
    expect(clipXSpan(800, 1e7, VISIBLE)).toBeNull();
    expect(isXVisible(700, VISIBLE)).toBe(true);
    expect(isXVisible(701, VISIBLE)).toBe(false);
  });

  it('survol : seule la zone après la borne de fin d\'une plage est exclue', () => {
    expect(isPastVisibleTimeEnd(710, 700)).toBe(true);
    expect(isPastVisibleTimeEnd(700, 700)).toBe(false);
    expect(isPastVisibleTimeEnd(5000, null)).toBe(false);
  });
});

describe('couches du monde et plage visible', () => {
  it('frise : géométrie strictement identique sans plage', () => {
    const spy = jest.spyOn(safeGraphicsUtils, 'safeRect');
    new FriezeLayer({} as Application, patternStore).prepare(ctxFor(DisplayModeEnum.Frieze, null));
    expect(rectXs(spy)).toEqual([[-1e7, 300 + 1e7], [300, 1e7 - 300]]);
  });

  it('frise : segments tronqués aux bornes de la plage', () => {
    const spy = jest.spyOn(safeGraphicsUtils, 'safeRect');
    new FriezeLayer({} as Application, patternStore).prepare(ctxFor(DisplayModeEnum.Frieze, VISIBLE));
    expect(rectXs(spy)).toEqual([[100, 200], [300, 400]]);
  });

  it('arrière-plan : identique sans plage, tronqué avec', () => {
    const spy = jest.spyOn(safeGraphicsUtils, 'safeRect');
    new BackgroundLayer({} as Application, patternStore)
      .prepare(ctxFor(DisplayModeEnum.Background, null));
    expect(rectXs(spy)).toEqual([[-1e7, 300 + 1e7], [300, 1e7 - 300]]);
    spy.mockClear();
    new BackgroundLayer({} as Application, patternStore)
      .prepare(ctxFor(DisplayModeEnum.Background, VISIBLE));
    expect(rectXs(spy)).toEqual([[100, 200], [300, 400]]);
  });

  it('segment entièrement hors plage : ignoré', () => {
    const spy = jest.spyOn(safeGraphicsUtils, 'safeRect');
    new FriezeLayer({} as Application, patternStore)
      .prepare(ctxFor(DisplayModeEnum.Frieze, { left: 400, right: 500 }));
    expect(rectXs(spy)).toEqual([[400, 100]]);
  });

  it('série : traits identiques sans plage, bornés avec', () => {
    const spy = jest.spyOn(safeGraphicsUtils.SafeStrokeBatch.prototype, 'addLine');
    // L'axe X finit à 800 : la série ramène déjà les relevés tardifs à cette borne.
    new SeriesLayer({} as Application, patternStore).prepare(ctxFor(DisplayModeEnum.Normal, null));
    const unbounded = spy.mock.calls.map((call) => call.slice(0, 4));
    expect(unbounded).toEqual([
      [-1e7, 200, 300, 200],
      [300, 150, 800, 150],
      [300, 200, 300, 150],
    ]);

    spy.mockClear();
    new SeriesLayer({} as Application, patternStore).prepare(ctxFor(DisplayModeEnum.Normal, VISIBLE));
    const bounded = spy.mock.calls.map((call) => call.slice(0, 4));
    expect(bounded).toEqual([
      [100, 200, 300, 200],
      [300, 150, 700, 150],
      [300, 200, 300, 150],
    ]);
    for (const [x1, , x2] of bounded as number[][]) {
      expect(Math.abs(x1!)).toBeLessThan(1000);
      expect(Math.abs(x2!)).toBeLessThan(1000);
    }
  });

  it('pauses : bornées à la plage visible quand elle est active', () => {
    const spy = jest.spyOn(pauseOverlayUtils, 'computePauseOverlayRects');
    const layer = new PauseOverlayLayer({} as Application);
    layer.prepare(ctxFor(DisplayModeEnum.Normal, null));
    expect(spy.mock.calls[0]![1]).toMatchObject({ leftX: 0, rightX: 800 });
    layer.prepare(ctxFor(DisplayModeEnum.Normal, VISIBLE));
    expect(spy.mock.calls[1]![1]).toMatchObject({ leftX: 100, rightX: 700 });
  });
});
