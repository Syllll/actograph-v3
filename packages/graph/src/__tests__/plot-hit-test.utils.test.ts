import {
  DisplayModeEnum,
  ProtocolItemActionEnum,
  ProtocolItemTypeEnum,
  ReadingTypeEnum,
  type IProtocolItem,
  type IReading,
} from '@actograph/core';
import { hitTestPlot, type PlotHitContext } from '../utils/plot-hit-test.utils';
import { createMockGraphContext } from './test-helpers/mock-graph-context';
import type { ProtocolItem } from '../utils/protocol.utils';

const DAY = 86_400_000;
const T0 = Date.UTC(2024, 0, 1);
const at = (day: number) => new Date(T0 + day * DAY);
/** Abscisse monde d'un jour : 10 px par jour à partir de x = 100. */
const xOf = (day: number) => 100 + day * 10;

const observable = (name: string, meta?: Record<string, unknown>): IProtocolItem => ({
  id: `o-${name}`,
  name,
  type: ProtocolItemTypeEnum.Observable,
  ...(meta ? { meta } : {}),
}) as IProtocolItem;

const category = (
  id: string,
  children: IProtocolItem[],
  options: { mode?: DisplayModeEnum; discrete?: boolean } = {},
): ProtocolItem => ({
  id,
  name: id,
  type: ProtocolItemTypeEnum.Category,
  action: options.discrete ? ProtocolItemActionEnum.Discrete : ProtocolItemActionEnum.Continuous,
  graphPreferences: { displayMode: options.mode ?? DisplayModeEnum.Normal },
  children,
}) as ProtocolItem;

const data = (name: string, day: number, id: number): IReading => ({
  id, name, type: ReadingTypeEnum.DATA, dateTime: at(day),
});
const stop = (day: number): IReading => ({ type: ReadingTypeEnum.STOP, dateTime: at(day) });

const END = 'Fin · Poste';
const frieze = category('poste', [
  observable('A'), observable('B'), observable(END, { role: 'stateEnd' }),
], { mode: DisplayModeEnum.Frieze });
const normal = category('lieu', [observable('X'), observable('Y')]);
const background = category('fond', [observable('Z')], { mode: DisplayModeEnum.Background });
const discrete = category('evt', [observable('E')], { discrete: true });

function context(overrides: Partial<PlotHitContext> = {}): PlotHitContext {
  const rows: Record<string, number> = { 'lieu:X': 200, 'lieu:Y': 240, 'evt:E': 300, 'fond:Z': 80 };
  return {
    ...createMockGraphContext({
      readingsPerCategory: [
        {
          category: frieze,
          readings: [data('A', 0, 1), data('B', 10, 2), data(END, 20, 3), data('A', 30, 4), stop(40)],
        },
        { category: normal, readings: [data('X', 0, 10), data('Y', 10, 11), data('X', 20, 12), stop(30)] },
        { category: background, readings: [data('Z', 0, 20), stop(40)] },
        { category: discrete, readings: [data('E', 5, 30)] },
      ],
      getAxisBounds: () => ({ bottomLeft: { x: 100, y: 400 }, topRight: { x: 900, y: 20 } }),
      getYPos: (categoryId, name) => rows[`${categoryId}:${name}`] ?? -1,
      getDateTimePos: (date) => xOf((new Date(date).getTime() - T0) / DAY),
      getFriezeInfo: (categoryId) => categoryId === 'poste'
        ? { startY: 100, endY: 60, height: 40, centerY: 80 }
        : null,
      getEffectiveDisplayMode: (item) =>
        (item.graphPreferences?.displayMode as DisplayModeEnum) ?? DisplayModeEnum.Normal,
    }),
    getDateTimeFromPos: (x) => at((x - 100) / 10),
    ...overrides,
  };
}

describe('hitTestPlot', () => {
  it('finds the state under the pointer inside a frieze band', () => {
    const hit = hitTestPlot(context(), { x: xOf(5), y: 80 });
    expect(hit).toEqual({
      categoryId: 'poste',
      continuous: true,
      observableName: null,
      timeMs: at(5).getTime(),
      range: {
        observableName: 'A',
        startReadingId: 1,
        startReadingTempId: null,
        startMs: at(0).getTime(),
        endMs: at(10).getTime(),
        endKind: 'next',
      },
    });
  });

  it('reports the explicit end and the empty gap that follows it', () => {
    const ctx = context();
    expect(hitTestPlot(ctx, { x: xOf(15), y: 62 })?.range).toMatchObject({
      observableName: 'B', startReadingId: 2, endKind: 'explicit',
    });
    const gap = hitTestPlot(ctx, { x: xOf(25), y: 80 });
    expect(gap).toMatchObject({ categoryId: 'poste', range: null, timeMs: at(25).getTime() });
    expect(hitTestPlot(ctx, { x: xOf(35), y: 80 })?.range).toMatchObject({
      startReadingId: 4, endKind: 'stop',
    });
    // Après le STOP : ligne vide.
    expect(hitTestPlot(ctx, { x: xOf(45), y: 80 })?.range).toBeNull();
  });

  it('prefers the following state at the junction of two states', () => {
    expect(hitTestPlot(context(), { x: xOf(10), y: 80 })?.range?.observableName).toBe('B');
  });

  it('matches only the state of the observable row in normal mode', () => {
    const ctx = context();
    expect(hitTestPlot(ctx, { x: xOf(5), y: 205 })).toMatchObject({
      categoryId: 'lieu', observableName: 'X', range: { observableName: 'X', startReadingId: 10 },
    });
    // Ligne Y pendant l'état X : zone vide de la ligne Y.
    expect(hitTestPlot(ctx, { x: xOf(5), y: 238 })).toMatchObject({
      categoryId: 'lieu', observableName: 'Y', range: null,
    });
    expect(hitTestPlot(ctx, { x: xOf(15), y: 240 })?.range).toMatchObject({ observableName: 'Y' });
  });

  it('returns nothing between rows, outside the axes and on background categories', () => {
    const ctx = context();
    expect(hitTestPlot(ctx, { x: xOf(5), y: 150 })).toBeNull();
    expect(hitTestPlot(ctx, { x: 50, y: 80 })).toBeNull();
    expect(hitTestPlot(ctx, { x: xOf(5), y: 10 })).toBeNull();
    // La bande Z (arrière-plan) n'a pas de ligne : y = 80 tombe dans la frise.
    expect(hitTestPlot(ctx, { x: xOf(5), y: 80 })?.categoryId).toBe('poste');
    const onlyBackground = context({
      readingsPerCategory: [{ category: background, readings: [data('Z', 0, 20), stop(40)] }],
    });
    expect(hitTestPlot(onlyBackground, { x: xOf(5), y: 80 })).toBeNull();
  });

  it('ignores points beyond the visible time range and clips states to it', () => {
    const ctx = context({ getVisibleXBounds: () => ({ left: xOf(0), right: xOf(12) }) });
    expect(hitTestPlot(ctx, { x: xOf(20), y: 80 })).toBeNull();
    expect(hitTestPlot(ctx, { x: xOf(11), y: 80 })?.range?.observableName).toBe('B');
  });

  it('gives discrete categories a hit without any state', () => {
    expect(hitTestPlot(context(), { x: xOf(5), y: 300 })).toMatchObject({
      categoryId: 'evt', continuous: false, observableName: 'E', range: null,
    });
  });

  it('skips hidden categories', () => {
    const hidden = { ...frieze, graphPreferences: { ...frieze.graphPreferences, visible: false } };
    const ctx = context({
      readingsPerCategory: [{ category: hidden as ProtocolItem, readings: [data('A', 0, 1), stop(10)] }],
    });
    expect(hitTestPlot(ctx, { x: xOf(5), y: 80 })).toBeNull();
  });
});
