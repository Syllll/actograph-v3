import {
  BackgroundPatternEnum,
  DisplayModeEnum,
  ProtocolItemActionEnum,
  ProtocolItemTypeEnum,
  ReadingTypeEnum,
  type IReading,
} from '@actograph/core';
import {
  FRIEZE_LABEL_OUTSIDE_COLOR,
  collectFriezeLabelCandidates,
  contrastTextColor,
  layoutFriezeLabels,
  type FriezeLabelBox,
} from '../utils/frieze-label-layout.utils';
import {
  DEFAULT_GRAPH_RENDER_OPTIONS,
  hasGraphRenderOptionsChanged,
  isTimeFormatOnlyChange,
  normalizeGraphRenderOptions,
} from '../types/graph-render-options';
import { createMockGraphContext } from './test-helpers/mock-graph-context';
import type { ProtocolItem } from '../utils/protocol.utils';

const box = (id: string, left: number, right: number, text = id, overrides: Partial<FriezeLabelBox> = {}): FriezeLabelBox => ({
  id, text, textWidth: text.length * 7, left, right, top: 100, bottom: 126, background: '#60a5fa', ...overrides,
});
const options = { mode: 'auto' as const, fontSize: 12, minX: 80, maxX: 800 };

describe('layoutFriezeLabels', () => {
  it('centres a label that fits inside its band, with a contrasting colour', () => {
    const [label] = layoutFriezeLabels([box('Cheffe', 100, 300)], options);
    expect(label).toEqual({
      id: 'Cheffe', text: 'Cheffe', x: 200, y: 113, fill: '#000000', placement: 'inside', leader: null,
    });
    const [dark] = layoutFriezeLabels([box('A', 100, 300, 'Adjointe', { background: '#1e3a8a' })], options);
    expect(dark?.fill).toBe('#ffffff');
  });

  it('moves a label that does not fit above, then below, then drops it', () => {
    const narrow = [box('a', 100, 110, 'Stagiaire'), box('b', 112, 122, 'Stagiaire'), box('c', 124, 134, 'Stagiaire')];
    const placed = layoutFriezeLabels(narrow, { ...options, minX: 0 });
    expect(placed.map((p) => [p.id, p.placement])).toEqual([['a', 'above'], ['b', 'below']]);
    const above = placed[0]!;
    expect(above.fill).toBe(FRIEZE_LABEL_OUTSIDE_COLOR);
    expect(above.y).toBeLessThan(100);
    expect(above.leader).toEqual({ x1: 105, y1: 100, x2: 105, y2: above.y + 12 * 1.2 / 2 });
    expect(placed[1]!.y).toBeGreaterThan(126);
  });

  it('never writes a label below the X axis line, over the dates', () => {
    const narrow = [box('a', 100, 110, 'Stagiaire'), box('b', 112, 122, 'Stagiaire')];
    const place = (axisY: number) =>
      layoutFriezeLabels(narrow, { ...options, minX: 0, axisY }).map((p) => p.placement);
    // Bandeau jusqu'à 126, étiquette dessous jusqu'à 144,4.
    expect(place(145)).toEqual(['above', 'below']);
    expect(place(144)).toEqual(['above']);
  });

  it('omits labels that do not fit in inside mode', () => {
    const placed = layoutFriezeLabels([box('a', 100, 110, 'Stagiaire'), box('b', 200, 400)], { ...options, mode: 'inside' });
    expect(placed.map((p) => p.id)).toEqual(['b']);
  });

  it('never draws over the Y axis nor past the visible end', () => {
    const placed = layoutFriezeLabels([box('a', 40, 90, 'Stagiaire'), box('b', 790, 900, 'Stagiaire')], options);
    for (const label of placed) {
      const half = label.text.length * 7 / 2;
      expect(label.x - half).toBeGreaterThanOrEqual(options.minX);
      expect(label.x + half).toBeLessThanOrEqual(options.maxX);
    }
    // État entièrement hors de la zone utile : rien.
    expect(layoutFriezeLabels([box('c', 0, 70)], options)).toEqual([]);
  });

  it('clips the band to the visible bounds before deciding where the text goes', () => {
    // 100 px de bandeau, dont 20 px visibles : le texte ne tient plus dedans.
    const [label] = layoutFriezeLabels([box('Cheffe', 60, 100)], { ...options, minX: 80 });
    expect(label?.placement).toBe('above');
  });

  it('avoids collisions with the labels of neighbouring bands', () => {
    // Bandeau étroit entre deux bandeaux dont les étiquettes centrées
    // occupent la place au-dessus puis au-dessous.
    const narrow = box('milieu', 100, 110, 'Stagiaire', { top: 60, bottom: 86 });
    const upper = box('haut', 50, 200, 'Stagiaire', { top: 30, bottom: 56 });
    const lower = box('bas', 50, 200, 'Stagiaire', { top: 96, bottom: 122 });
    expect(layoutFriezeLabels([narrow, upper], { ...options, minX: 0 })
      .find((p) => p.id === 'milieu')?.placement).toBe('below');
    expect(layoutFriezeLabels([narrow, upper, lower], { ...options, minX: 0 })
      .find((p) => p.id === 'milieu')).toBeUndefined();
  });

  it('keeps the widest bands above the cap, whatever their category order', () => {
    const narrow = Array.from({ length: 20 }, (_, i) => box(`n${i}`, 100 + i * 30, 120 + i * 30, 'X'));
    const wide = box('derniere', 100, 700, 'Y', { top: 200, bottom: 226 });
    const ids = layoutFriezeLabels([...narrow, wide], { ...options, maxX: 10_000, maxLabels: 5 }).map((p) => p.id);
    expect(ids).toContain('derniere');
  });

  it('skips bands outside the screen and caps the number of labels', () => {
    expect(layoutFriezeLabels([box('a', 100, 300)], { ...options, minY: 200, maxY: 400 })).toEqual([]);
    const many = Array.from({ length: 50 }, (_, i) => box(`s${i}`, 100 + i * 100, 190 + i * 100, 'X'));
    expect(layoutFriezeLabels(many, { ...options, maxX: 10_000, maxLabels: 10 })).toHaveLength(10);
  });

  it('places 5 000 states quickly', () => {
    const states = Array.from({ length: 5000 }, (_, i) =>
      box(`s${i}`, 80 + i * 3, 80 + i * 3 + (i % 3 === 0 ? 80 : 3), i % 2 ? 'Cheffe' : 'Adjointe', {
        top: 100 + (i % 4) * 40, bottom: 126 + (i % 4) * 40,
      }));
    const start = performance.now();
    const placed = layoutFriezeLabels(states, { ...options, maxX: 20_000 });
    const elapsed = performance.now() - start;
    expect(placed.length).toBeGreaterThan(0);
    expect(placed.length).toBeLessThanOrEqual(2000);
    // Mesure indicative (machine de CI lente) : largement sous une image.
    expect(elapsed).toBeLessThan(200);
  });
});

describe('contrastTextColor', () => {
  it('chooses black on light colours and white on dark ones', () => {
    expect(contrastTextColor('#ffffff')).toBe('#000000');
    expect(contrastTextColor('#fde047')).toBe('#000000');
    expect(contrastTextColor('#000')).toBe('#ffffff');
    expect(contrastTextColor('#7c3aed')).toBe('#ffffff');
    expect(contrastTextColor('rouge')).toBe('#000000');
  });
});

describe('collectFriezeLabelCandidates', () => {
  const DAY = 86_400_000;
  const at = (day: number) => new Date(Date.UTC(2020, 0, 1) + day * DAY);
  const frieze = {
    id: 'poste', name: 'Poste', type: 'category', action: ProtocolItemActionEnum.Continuous,
    graphPreferences: { displayMode: DisplayModeEnum.Frieze },
    children: [
      { id: 'a', name: 'Cheffe', type: ProtocolItemTypeEnum.Observable },
      { id: 'b', name: 'Adjointe', type: ProtocolItemTypeEnum.Observable },
    ],
  } as ProtocolItem;
  const readings = [
    { type: ReadingTypeEnum.DATA, name: 'Cheffe', dateTime: at(0) },
    { type: ReadingTypeEnum.DATA, name: 'Adjointe', dateTime: at(10) },
    { type: ReadingTypeEnum.STOP, name: 'stop', dateTime: at(20) },
  ] as IReading[];
  const ctx = (overrides = {}) => createMockGraphContext({
    readingsPerCategory: [{ category: frieze, readings }],
    getEffectiveDisplayMode: (item) => item.graphPreferences?.displayMode as DisplayModeEnum,
    getDateTimePos: (date) => 100 + (new Date(date).getTime() - at(0).getTime()) / DAY * 10,
    getFriezeInfo: () => ({ startY: 140, endY: 100, height: 40, centerY: 120 }),
    getObservablePreferences: (_category, name) => (name === 'Cheffe' ? { color: '#fde047' } : { color: '#1e3a8a' }),
    ...overrides,
  });

  it('lists the drawn states of continuous friezes in world coordinates', () => {
    expect(collectFriezeLabelCandidates(ctx())).toEqual([
      { id: 'poste:1', categoryId: 'poste', text: 'Cheffe', x1: 100, x2: 200, top: 100, bottom: 140, background: '#fde047' },
      { id: 'poste:2', categoryId: 'poste', text: 'Adjointe', x1: 200, x2: 300, top: 100, bottom: 140, background: '#1e3a8a' },
    ]);
  });

  it('honours showLabel = false, patterns, the visible range and other display modes', () => {
    expect(collectFriezeLabelCandidates(ctx({
      getObservablePreferences: (_c: ProtocolItem, name: string) =>
        (name === 'Cheffe' ? { showLabel: false } : { backgroundPattern: BackgroundPatternEnum.Grid }),
    })).map((c) => [c.text, c.background])).toEqual([['Adjointe', '#ffffff']]);
    expect(collectFriezeLabelCandidates(ctx({ getVisibleXBounds: () => ({ left: 150, right: 250 }) }))
      .map((c) => [c.x1, c.x2])).toEqual([[150, 200], [200, 250]]);
    expect(collectFriezeLabelCandidates(ctx({ getEffectiveDisplayMode: () => DisplayModeEnum.Normal }))).toEqual([]);
  });
});

describe('graphFriezeLabels render option', () => {
  it('is off by default and triggers a redraw only when it changes', () => {
    expect(normalizeGraphRenderOptions({}).graphFriezeLabels).toBe('off');
    expect(normalizeGraphRenderOptions({ graphFriezeLabels: 'nope' as never }).graphFriezeLabels).toBe('off');
    const base = { ...DEFAULT_GRAPH_RENDER_OPTIONS };
    expect(hasGraphRenderOptionsChanged(base, { ...base })).toBe(false);
    expect(hasGraphRenderOptionsChanged(base, { ...base, graphFriezeLabels: 'off' })).toBe(false);
    expect(hasGraphRenderOptionsChanged(base, { ...base, graphFriezeLabels: 'auto' })).toBe(true);
    expect(isTimeFormatOnlyChange(base, { ...base, graphFriezeLabels: 'auto' })).toBe(false);
  });
});
