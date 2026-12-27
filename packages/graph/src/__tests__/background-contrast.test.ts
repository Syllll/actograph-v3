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
    getChildIndex(child: unknown) {
      return this.children.indexOf(child);
    }
    removeChild(child: unknown) {
      const idx = this.children.indexOf(child);
      if (idx >= 0) this.children.splice(idx, 1);
      return child;
    }
    destroy() {}
    clear = jest.fn().mockReturnThis();
    rect = jest.fn().mockReturnThis();
    ellipse = jest.fn().mockReturnThis();
    fill = jest.fn().mockReturnThis();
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

import { Application, TilingSprite } from 'pixi.js';
import {
  BackgroundPatternEnum,
  DisplayModeEnum,
  ProtocolItemActionEnum,
  ProtocolItemTypeEnum,
  ReadingTypeEnum,
  type IReading,
} from '@actograph/core';
import type { CategoryReadingsEntry, GraphContext } from '../engine/GraphContext';
import { BackgroundLayer } from '../layers/BackgroundLayer';
import { SeriesLayer } from '../layers/SeriesLayer';
import { VerticalLineLayer } from '../layers/VerticalLineLayer';
import { BackgroundContrast, HALO_OVERHANG } from '../utils/background-contrast.utils';
import * as safeGraphics from '../utils/safe-graphics.utils';
import type { ProtocolItem } from '../utils/protocol.utils';
import { createMockGraphContext } from './test-helpers/mock-graph-context';
import { spyOnRects } from './test-helpers/rect-calls';

const BLACK = '#000000';
const YELLOW = '#ffff57';
/** Hauteur du graphe ; un jour = 10 unités en abscisse. */
const FULL_BOTTOM = 400;
const app = {} as Application;
const patternStore = {
  createTilingSprite: jest.fn(() => new TilingSprite()),
  release: jest.fn(),
} as never;

interface CategoryOptions {
  mode: DisplayModeEnum;
  action?: ProtocolItemActionEnum;
  prefs?: Record<string, unknown>;
}

/** Catégorie dont chaque observable porte le nom de sa couleur ; états donnés par [jour, couleur]. */
function entry(id: string, states: Array<[number, string]>, options: CategoryOptions): CategoryReadingsEntry {
  const colors = [...new Set(states.map(([, color]) => color))];
  const at = (day: number) => new Date(Date.UTC(2020, 0, day));
  return {
    category: {
      id,
      name: id,
      type: 'category',
      action: options.action ?? ProtocolItemActionEnum.Continuous,
      graphPreferences: { displayMode: options.mode, ...options.prefs },
      children: colors.map((color) => ({
        id: `${id}-${color}`, name: color, type: ProtocolItemTypeEnum.Observable,
      })),
    } as ProtocolItem,
    readings: [
      ...states.map(([day, name]) => ({ type: ReadingTypeEnum.DATA, name, dateTime: at(day) })),
      ...(options.action === ProtocolItemActionEnum.Discrete
        ? []
        : [{ type: ReadingTypeEnum.STOP, name: 'stop', dateTime: at(20) }]),
    ] as IReading[],
  };
}

function context(entries: CategoryReadingsEntry[]) {
  return createMockGraphContext({
    patternStore,
    readingsPerCategory: entries,
    getEffectiveDisplayMode: (item) => item.graphPreferences?.displayMode as DisplayModeEnum,
    getCategoryById: (id) => entries.find(({ category }) => category.id === id)?.category ?? null,
    getObservablePreferences: (category, name) => ({
      color: name,
      strokeWidth: 2,
      backgroundPattern: category.graphPreferences?.backgroundPattern,
    }),
    getDateTimePos: (date) => new Date(date).getUTCDate() * 10,
    getYPos: () => 200,
  });
}

const background = (id: string, states: Array<[number, string]>, prefs?: Record<string, unknown>) =>
  entry(id, states, { mode: DisplayModeEnum.Background, prefs });
/** Noir du 1 au 10, jaune du 10 au 20. */
const fond = background('fond', [[1, BLACK], [10, YELLOW]]);

/** Traits [x1, y1, x2, y2, couleur, épaisseur], dans l'ordre de dessin. */
function drawnLines(layer: SeriesLayer | VerticalLineLayer, entries: CategoryReadingsEntry[]) {
  const spy = jest.spyOn(safeGraphics.SafeStrokeBatch.prototype, 'addLine');
  layer.prepare(context(entries));
  const lines = spy.mock.calls.map(([x1, y1, x2, y2, style]) => [x1, y1, x2, y2, style.color, style.width]);
  spy.mockRestore();
  return lines;
}

describe('couleur d\'un arrière-plan', () => {
  function drawnFills(entries: CategoryReadingsEntry[]) {
    const spy = spyOnRects();
    new BackgroundLayer(app, patternStore).prepare(context(entries));
    const fills = spy.mock.calls.map((call) => call[5]?.fill);
    spy.mockRestore();
    return fills;
  }

  it('est exactement celle choisie, sans transparence', () => {
    expect(drawnFills([fond])).toEqual([{ color: BLACK, alpha: 1 }, { color: YELLOW, alpha: 1 }]);
  });

  it('se partage à parts égales entre les arrière-plans de la même bande', () => {
    expect(drawnFills(['a', 'b', 'c'].map((id) => background(id, [[1, YELLOW]]))))
      .toEqual([1, 1 / 2, 1 / 3].map((alpha) => ({ color: YELLOW, alpha })));
  });

  it('reste entière quand l\'autre arrière-plan de la bande n\'a pas de relevé', () => {
    const vide = { ...background('vide', [[1, BLACK]]), readings: [] };
    expect(drawnFills([vide, background('b', [[1, YELLOW]])])).toEqual([{ color: YELLOW, alpha: 1 }]);
  });

  it('ne se partage que pendant les moments communs', () => {
    // « a » s'arrête au jour 5 : « b » retrouve ensuite sa pleine couleur.
    const full = background('a', [[1, BLACK]]);
    const a = {
      ...full,
      readings: full.readings.map((reading) =>
        reading.type === ReadingTypeEnum.STOP ? { ...reading, dateTime: new Date(Date.UTC(2020, 0, 5)) } : reading),
    };
    const spy = spyOnRects();
    new BackgroundLayer(app, patternStore).prepare(context([a, background('b', [[1, YELLOW]])]));
    expect(spy.mock.calls.map(([, x, , width, , style]) => [x, width, style?.fill])).toEqual([
      [10, 40, { color: BLACK, alpha: 1 }],
      [10, 40, { color: YELLOW, alpha: 1 / 2 }],
      [50, 150, { color: YELLOW, alpha: 1 }],
    ]);
    spy.mockRestore();
  });

  it('signale une catégorie en erreur sans priver les autres de leur fond', () => {
    const base = context([background('casse', [[1, BLACK]]), background('b', [[1, YELLOW]])]);
    const ctx: GraphContext = {
      ...base,
      getObservablePreferences: (category, name) => {
        if (category.id === 'casse') throw new Error('illisible');
        return base.getObservablePreferences(category, name);
      },
    };
    const onCategoryError = jest.fn();
    const spy = spyOnRects();
    new BackgroundLayer(app, patternStore).prepare(ctx, { onCategoryError });
    expect(spy.mock.calls.map((call) => call[5]?.fill)).toEqual([{ color: YELLOW, alpha: 1 }]);
    expect(onCategoryError.mock.calls.map(([error]) => error.categoryId)).toEqual(['casse']);
    spy.mockRestore();
  });

  it('reste entière quand les bandes diffèrent', () => {
    const ligne = entry('ligne', [[1, BLACK]], { mode: DisplayModeEnum.Normal });
    expect(drawnFills([
      ligne, background('tout', [[1, YELLOW]]), background('cible', [[1, BLACK]], { supportCategoryId: 'ligne' }),
    ])).toEqual([{ color: YELLOW, alpha: 1 }, { color: BLACK, alpha: 1 }]);
  });

  it('laisse un motif visible par-dessus un fond plein de la même bande', () => {
    const layer = new BackgroundLayer(app, patternStore);
    layer.prepare(context([
      fond, background('motif', [[1, YELLOW]], { backgroundPattern: BackgroundPatternEnum.Diagonal }),
    ]));
    layer.commit();
    const drawn = (layer.container.children as unknown as Array<{ children: unknown[] }>)
      .flatMap((buffer) => buffer.children);
    // Fond plein, puis motif, puis tracés de la catégorie à motif.
    expect(drawn).toHaveLength(3);
    expect(drawn.findIndex((child) => child instanceof TilingSprite)).toBe(1);
  });
});

describe('frise à motif sur un arrière-plan', () => {
  const frieze = entry('frise', [[1, BLACK], [10, YELLOW]], {
    mode: DisplayModeEnum.Frieze, prefs: { backgroundPattern: BackgroundPatternEnum.Diagonal },
  });

  function whiteSheets(entries: CategoryReadingsEntry[]) {
    const spy = spyOnRects();
    new BackgroundLayer(app, patternStore).prepare(context(entries));
    const sheets = spy.mock.calls
      .filter((call) => (call[5]?.fill as { color: string }).color === '#ffffff')
      .map(([, x, y, width, height]) => [x, y, width, height]);
    spy.mockRestore();
    return sheets;
  }

  it('garde sa feuille blanche, pour que son motif et son nom restent lisibles', () => {
    expect(whiteSheets([frieze, fond])).toEqual([[10, 40, 90, 40], [100, 40, 100, 40]]);
  });

  it('ne reçoit rien sans arrière-plan', () => {
    expect(whiteSheets([frieze])).toEqual([]);
  });
});

describe('liseré des tracés sur un arrière-plan', () => {
  it('souligne un trait noir sur le fond noir seulement, sous le trait', () => {
    const lines = drawnLines(new SeriesLayer(app, patternStore), [
      fond, entry('ligne', [[1, BLACK]], { mode: DisplayModeEnum.Normal }),
    ]);
    expect(lines).toEqual([
      [10, 200, 100, 200, '#ffffff', 2 + 2 * HALO_OVERHANG],
      [10, 200, 200, 200, BLACK, 2],
    ]);
  });

  it('ne change rien sans arrière-plan', () => {
    expect(drawnLines(new SeriesLayer(app, patternStore), [
      entry('ligne', [[1, BLACK]], { mode: DisplayModeEnum.Normal }),
    ])).toEqual([[10, 200, 200, 200, BLACK, 2]]);
  });

  it('entoure un point qui se perdrait dans le fond', () => {
    const spy = jest.spyOn(safeGraphics, 'safeEllipse');
    const points = entry('points', [[5, BLACK], [15, BLACK]], {
      mode: DisplayModeEnum.Normal, action: ProtocolItemActionEnum.Discrete,
    });
    new SeriesLayer(app, patternStore).prepare(context([fond, points]));
    expect(spy.mock.calls.map(([, x, , radius, , style]) => [x, radius, style])).toEqual([
      [50, 1 + HALO_OVERHANG, { fill: { color: '#ffffff' } }],
      [50, 1, { fill: { color: BLACK } }],
      [150, 1, { fill: { color: BLACK } }],
    ]);
    spy.mockRestore();
  });

  it('souligne un trait vertical d\'événement sur le fond noir seulement', () => {
    const lines = drawnLines(new VerticalLineLayer(app, patternStore), [
      fond, entry('evenements', [[5, BLACK], [15, BLACK]], {
        mode: DisplayModeEnum.VerticalLine, action: ProtocolItemActionEnum.Discrete,
      }),
    ]);
    const halos = lines.filter(([, , , , color]) => color === '#ffffff');
    expect(halos.map(([x1, y1, x2, y2]) => [x1, y1, x2, y2])).toEqual([[50, 0, 50, FULL_BOTTOM]]);
    expect(lines.indexOf(halos[0]!)).toBe(0);
  });

  it('compare le trait au mélange des fonds superposés, pas à leurs couleurs', () => {
    const contrast = new BackgroundContrast(context([
      background('noir', [[1, BLACK]]), background('blanc', [[1, '#ffffff']]),
    ]));
    expect(contrast.alongX('#808080', 200, 10, 200)).toEqual([[10, 200]]);
    expect(contrast.alongX(BLACK, 200, 10, 200)).toEqual([]);
  });

  it('ne tient pas compte d\'un fond entièrement recouvert par un fond plus étroit', () => {
    const ligne = entry('ligne', [[1, BLACK]], { mode: DisplayModeEnum.Normal });
    const contrast = new BackgroundContrast(context([
      ligne, background('tout', [[1, BLACK]]), background('cible', [[1, YELLOW]], { supportCategoryId: 'ligne' }),
    ]));
    expect(contrast.at(BLACK, 50, 200)).toBe(false);
    expect(contrast.at(BLACK, 50, 390)).toBe(true);
    expect(contrast.alongY(BLACK, 50, 0, 400).map(([from]) => from)[0]).toBe(0);
    expect(contrast.alongY(BLACK, 50, 0, 400)).toHaveLength(2);
  });

  it('ignore les fonds à motif, qui laissent voir le blanc', () => {
    const motif = background('motif', [[1, BLACK]], { backgroundPattern: BackgroundPatternEnum.Diagonal });
    expect(new BackgroundContrast(context([motif])).alongX(BLACK, 200, 0, 200)).toEqual([]);
  });
});
