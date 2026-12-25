jest.mock('pixi.js', () => {
  class MockDisplayObject {
    eventMode = 'auto';
    visible = true;
    alpha = 1;
    x = 0;
    y = 0;
    rotation = 0;
    scale = { set: jest.fn() };
    children: unknown[] = [];
    addChild(child: unknown) {
      this.children.push(child);
      return child;
    }
    addChildAt(child: unknown, index: number) {
      this.children.splice(index, 0, child);
      return child;
    }
    getChildIndex() {
      return 0;
    }
    removeChild(child: unknown) {
      const idx = this.children.indexOf(child);
      if (idx >= 0) this.children.splice(idx, 1);
      return child;
    }
    destroy() {}
    clear = jest.fn().mockReturnThis();
    closePath = jest.fn().mockReturnThis();
    rect = jest.fn().mockReturnThis();
    fill = jest.fn().mockReturnThis();
    ellipse = jest.fn().mockReturnThis();
    setFillStyle = jest.fn().mockReturnThis();
    setStrokeStyle = jest.fn().mockReturnThis();
    moveTo = jest.fn().mockReturnThis();
    lineTo = jest.fn().mockReturnThis();
    stroke = jest.fn().mockReturnThis();
    getLocalBounds() { return { width: 10, height: 10 }; }
  }
  return {
    Application: class {},
    Container: MockDisplayObject,
    Graphics: MockDisplayObject,
    TilingSprite: class extends MockDisplayObject {},
  };
});

import { Application, Container } from 'pixi.js';
import {
  DisplayModeEnum,
  ProtocolItemActionEnum,
  ProtocolItemTypeEnum,
  ReadingTypeEnum,
  getEffectiveDisplayMode,
  type IProtocolItem,
  type IReading,
} from '@actograph/core';
import { VerticalLineLayer } from '../layers/VerticalLineLayer';
import { GraphEngine } from '../engine/GraphEngine';
import type { DataArea } from '../pixi-app/data-area';
import { YAxis } from '../pixi-app/axis/y-axis';
import {
  collectCategoryVerticalLines,
  hitTestVerticalLines,
  verticalLineReadingById,
  collectVerticalLineLabelCandidates,
  collectVerticalLines,
} from '../utils/vertical-line.utils';
import { getBackgroundZoneForCategory } from '../utils/background-zone.utils';
import { hitTestPlot } from '../utils/plot-hit-test.utils';
import { Y_AXIS_LAYOUT } from '../lib/axis-layout.constants';
import * as safeGraphicsUtils from '../utils/safe-graphics.utils';
import { createMockGraphContext } from './test-helpers/mock-graph-context';
import type { ProtocolItem } from '../utils/protocol.utils';

const FULL_TOP = 0;
const FULL_BOTTOM = 400;
const HALF_ROW = Y_AXIS_LAYOUT.OBSERVABLE_HEIGHT / 2;
const patternStore = { createTilingSprite: jest.fn(), release: jest.fn() } as never;

const observable = (name: string, meta?: Record<string, unknown>) =>
  ({ id: `o-${name}`, name, type: ProtocolItemTypeEnum.Observable, ...(meta ? { meta } : {}) });

function category(
  id: string,
  options: {
    group?: string;
    discrete?: boolean;
    prefs?: Record<string, unknown>;
    children?: Array<ReturnType<typeof observable>>;
  } = {},
): ProtocolItem {
  return {
    id,
    name: id,
    type: 'category',
    action: options.discrete ? ProtocolItemActionEnum.Discrete : ProtocolItemActionEnum.Continuous,
    ...(options.group ? { meta: { group: options.group } } : {}),
    graphPreferences: { ...(options.prefs ?? {}) },
    children: options.children ?? [observable('A')],
  } as ProtocolItem;
}

const jalon = (prefs: Record<string, unknown> = {}) =>
  category('jalons', {
    discrete: true,
    prefs: { displayMode: DisplayModeEnum.VerticalLine, ...prefs },
    children: [observable('Déménagement'), observable('Naissance')],
  });

// Chronique inventée : groupe « Emploi » = une frise (60→100) et une ligne
// normale (170, 200) ; une catégorie hors groupe à y = 300.
const poste = category('poste', { group: 'Emploi', prefs: { displayMode: DisplayModeEnum.Frieze } });
const lieu = category('lieu', { group: 'Emploi', children: [observable('X'), observable('Y')] });
const sante = category('sante');
const rows: Record<string, number> = { 'lieu:X': 170, 'lieu:Y': 200, 'sante:A': 300 };

// Abscisse = jour du mois × 10.
const day = (d: number) => new Date(Date.UTC(2020, 0, d));
const data = (d: number, name: string): IReading =>
  ({ type: ReadingTypeEnum.DATA, dateTime: day(d), name } as IReading);

const jalonReadings: IReading[] = [
  { type: ReadingTypeEnum.START, dateTime: day(1), name: 'start' } as IReading,
  data(5, 'Déménagement'),
  data(20, 'Naissance'),
  data(30, 'Déménagement'),
];

function context(
  categories: ProtocolItem[],
  readingsFor: (item: ProtocolItem) => IReading[] = (item) => (item.id === 'jalons' ? jalonReadings : []),
  overrides: Parameters<typeof createMockGraphContext>[0] = {},
) {
  return createMockGraphContext({
    readingsPerCategory: categories.map((item) => ({ category: item, readings: readingsFor(item) })),
    getEffectiveDisplayMode: (item) => getEffectiveDisplayMode(item),
    getFriezeInfo: (id) => (id === 'poste' ? { startY: 100, endY: 60, height: 40, centerY: 80 } : null),
    getYPos: (id, name) => rows[`${id}:${name}`] ?? -1,
    getCategoryById: (id) => categories.find((item) => item.id === id) ?? null,
    getAxisBounds: () => ({ bottomLeft: { x: 0, y: FULL_BOTTOM }, topRight: { x: 800, y: FULL_TOP } }),
    getDateTimePos: (date) => new Date(date).getUTCDate() * 10,
    getObservablePreferences: (_category, name) =>
      name === 'Naissance' ? { color: '#ff0000', strokeWidth: 4 } : null,
    ...overrides,
  });
}

describe('trait vertical : géométrie', () => {
  it('dessine un trait par relevé DATA, à sa date, sur tout le graphe par défaut', () => {
    const lines = collectVerticalLines(context([poste, lieu, sante, jalon()]));
    expect(lines.map((line) => line.x)).toEqual([50, 200, 300]);
    expect(lines.every((line) => line.top === FULL_TOP && line.bottom === FULL_BOTTOM)).toBe(true);
    expect(lines.map((line) => line.observableName)).toEqual(['Déménagement', 'Naissance', 'Déménagement']);
  });

  it('prend la couleur et l\'épaisseur de l\'observable (épaisseur ramenée à l\'étirement)', () => {
    const lines = collectVerticalLines(context([jalon()], undefined, { axisStretch: { x: 2, y: 1 } }));
    expect(lines[1]).toMatchObject({ color: '#ff0000', width: 2 });
    expect(lines[0]!.width).toBe(1);
    expect(lines[0]!.color).not.toBe('#ff0000');
  });

  it('cible un groupe : de la première à la dernière ligne du groupe', () => {
    const lines = collectVerticalLines(context([poste, lieu, sante, jalon({ supportGroupName: 'Emploi' })]));
    expect(lines[0]).toMatchObject({ top: 60, bottom: 200 + HALF_ROW });
  });

  it('cible une catégorie : la bande de ses lignes, ou rien si elle n\'a pas de ligne', () => {
    expect(collectVerticalLines(context([poste, lieu, sante, jalon({ supportCategoryId: 'sante' })]))[0])
      .toMatchObject({ top: 300 - HALF_ROW, bottom: 300 + HALF_ROW });
    expect(collectVerticalLines(context([poste, lieu, sante, jalon({ supportCategoryId: 'poste' })]))[0])
      .toMatchObject({ top: 60, bottom: 100 });
    const background = category('fond', { prefs: { displayMode: DisplayModeEnum.Background } });
    expect(collectVerticalLines(context([background, jalon({ supportCategoryId: 'fond' })]))).toEqual([]);
    expect(collectVerticalLines(context([jalon({ supportCategoryId: 'disparue' })]))).toEqual([]);
  });

  it('respecte la plage visible, bornes comprises', () => {
    const lines = collectVerticalLines(context([jalon()], undefined, {
      getVisibleXBounds: () => ({ left: 100, right: 300 }),
    }));
    expect(lines.map((line) => line.x)).toEqual([200, 300]);
  });

  it('ignore les catégories masquées, continues, ou discrètes sans ce mode', () => {
    const hidden = jalon({ visible: false });
    const continuous = { ...jalon(), action: ProtocolItemActionEnum.Continuous } as ProtocolItem;
    const normal = category('jalons', { discrete: true });
    for (const item of [hidden, continuous, normal]) {
      expect(collectVerticalLines(context([item]))).toEqual([]);
    }
  });

  it('ignore les relevés d\'un observable de fin', () => {
    const item = jalon();
    item.children = [...item.children!, observable('Fin', { role: 'stateEnd' })] as IProtocolItem[];
    const lines = collectCategoryVerticalLines(context([item]), item, [...jalonReadings, data(50, 'Fin')]);
    expect(lines).toHaveLength(3);
  });
});

describe('trait vertical : cibles et axe Y', () => {
  it('une catégorie en trait vertical n\'élargit pas la bande d\'un groupe', () => {
    const lineInGroup = { ...jalon(), meta: { group: 'Emploi' } } as ProtocolItem;
    const fond = category('fond', { prefs: { displayMode: DisplayModeEnum.Background, supportGroupName: 'Emploi' } });
    const ctx = context([poste, lieu, lineInGroup, fond]);
    expect(getBackgroundZoneForCategory(ctx, fond, FULL_TOP, FULL_BOTTOM))
      .toEqual({ topY: 60, height: 200 + HALF_ROW - 60 });
  });

  it('n\'a pas de ligne sur l\'axe Y : mêmes positions que sans la catégorie', () => {
    const items = (withLine: boolean, lineMode = DisplayModeEnum.VerticalLine): IProtocolItem[] => [
      category('a', { children: [observable('A1'), observable('A2')] }),
      ...(withLine ? [category('j', { discrete: true, prefs: { displayMode: lineMode } })] : []),
      category('c', { children: [observable('C1')] }),
    ] as IProtocolItem[];
    const layout = (protocolItems: IProtocolItem[]) => {
      const axis = new YAxis({ screen: { width: 800, height: 600 } } as Application);
      axis.setProtocol({ items: protocolItems });
      axis.beginPaint();
      axis.draw();
      axis.commitPaint();
      const ticks = (axis as unknown as { ticks: Array<{ label: string; pos: number }> }).ticks;
      return { rows: ticks.map((tick) => ({ label: tick.label, pos: tick.pos })), start: axis.getAxisStart() };
    };
    const reference = layout(items(false));
    expect(layout(items(true)).rows).toEqual(reference.rows);
    expect(layout(items(true)).start).toEqual(reference.start);
    // Discrète en mode Normal : une ligne de plus (comportement historique).
    expect(layout(items(true, DisplayModeEnum.Normal)).rows).toHaveLength(reference.rows.length + 1);
  });

  it('n\'est jamais touchée par le test de position du clic', () => {
    const ctx = context([jalon()], undefined, { getYPos: () => 100 });
    expect(hitTestPlot({ ...ctx, getDateTimeFromPos: () => day(20) }, { x: 200, y: 100 })).toBeNull();
  });
});

describe('VerticalLineLayer', () => {
  afterEach(() => jest.restoreAllMocks());

  it('trace les traits verticaux, groupés par style', () => {
    const addLine = jest.spyOn(safeGraphicsUtils.SafeStrokeBatch.prototype, 'addLine');
    const layer = new VerticalLineLayer({} as Application, patternStore);
    layer.prepare(context([poste, lieu, sante, jalon({ supportGroupName: 'Emploi' })]));
    const lines = [
      [50, 60, 50, 200 + HALF_ROW],
      [200, 60, 200, 200 + HALF_ROW],
      [300, 60, 300, 200 + HALF_ROW],
    ];
    // D'abord un pixel d'écran, visible sur un graphe très réduit, puis l'épaisseur choisie.
    expect(addLine.mock.calls.map((call) => call.slice(0, 4))).toEqual([...lines, ...lines]);
    expect(addLine.mock.calls.map(([, , , , style]) => !!style.pixelLine))
      .toEqual([true, true, true, false, false, false]);
  });

  it('ne crée aucun graphique sans catégorie en trait vertical (rendu historique)', () => {
    const addLine = jest.spyOn(safeGraphicsUtils.SafeStrokeBatch.prototype, 'addLine');
    const layer = new VerticalLineLayer({} as Application, patternStore);
    layer.prepare(context([poste, lieu, sante, category('jalons', { discrete: true })]));
    layer.commit();
    expect(addLine).not.toHaveBeenCalled();
    const buffers = (layer.container as unknown as { children: Array<{ children: unknown[] }> }).children;
    expect(buffers.every((buffer) => buffer.children.length === 0)).toBe(true);
  });
});

describe('GraphEngine : ordre des couches', () => {
  it('place les traits au-dessus des arrière-plans et des frises, sous les séries', () => {
    const dataArea = {
      getObservation: () => null,
      getProtocol: () => null,
      getGraphRenderOptions: () => ({}),
      getAxisStretch: () => ({ x: 1, y: 1 }),
      getPausePeriods: () => [],
      getSessionGaps: () => [],
      getReadingsPerCategory: () => [],
      getCategoryById: () => null,
      prepareHitArea: jest.fn(),
    } as unknown as DataArea;
    const engine = new GraphEngine({
      app: {} as Application,
      plot: new Container(),
      dataArea,
      yAxis: {} as never,
      xAxis: {} as never,
      patternStore,
    });
    const internals = engine as unknown as Record<string, { container: unknown }>;
    const order = (engine.worldRoot as unknown as { children: unknown[] }).children;
    const indexOf = (key: string) => order.indexOf(internals[key]!.container);
    expect(indexOf('sessionGapLayer')).toBe(0);
    expect(indexOf('backgroundLayer')).toBe(1);
    expect(indexOf('verticalLineLayer')).toBe(3);
    expect(indexOf('friezeLayer')).toBe(2);
    expect(indexOf('seriesLayer')).toBe(4);
    expect(indexOf('pauseLayer')).toBe(5);
  });
});

describe('étiquettes des traits verticaux', () => {
  it('une étiquette par trait, nom de l\'observable, sauf showLabel à false', () => {
    const candidates = collectVerticalLineLabelCandidates(context([jalon()], undefined, {
      getObservablePreferences: (_category, name) => (name === 'Naissance' ? { showLabel: false } : null),
    }));
    expect(candidates.map((candidate) => [candidate.text, candidate.x1, candidate.x2, candidate.kind])).toEqual([
      ['Déménagement', 50, 50, 'verticalLine'],
      ['Déménagement', 300, 300, 'verticalLine'],
    ]);
  });

  it('suit showLabel hérité de la catégorie', () => {
    const candidates = collectVerticalLineLabelCandidates(context([jalon({ showLabel: false })], undefined, {
      getObservablePreferences: (item) => ({ showLabel: item.graphPreferences?.showLabel as boolean }),
    }));
    expect(candidates).toEqual([]);
  });
});

describe('trait vertical : désigner un événement', () => {
  it('trouve le trait le plus proche, à la tolérance près et dans sa hauteur', () => {
    const ctx = context([poste, lieu, sante, jalon()]);
    expect(hitTestVerticalLines(ctx, { x: 203, y: FULL_TOP + 5 }, 5)).toMatchObject({
      categoryId: 'jalons', observableName: 'Naissance',
    });
    expect(hitTestVerticalLines(ctx, { x: 210, y: FULL_TOP + 5 }, 5)).toBeNull();
    expect(hitTestVerticalLines(ctx, { x: 200, y: FULL_BOTTOM + 50 }, 5)).toBeNull();
  });

  it('retrouve le relevé d’un trait par son identifiant', () => {
    const ctx = context([jalon()]);
    const lines = collectVerticalLines(ctx);
    expect(verticalLineReadingById(ctx, lines[1]!.id)).toMatchObject({ observableName: 'Naissance' });
    expect(verticalLineReadingById(ctx, 'jalons:line:99')).toBeNull();
  });
});
