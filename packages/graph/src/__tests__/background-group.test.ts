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
import {
  DisplayModeEnum,
  ProtocolItemActionEnum,
  ProtocolItemTypeEnum,
  ReadingTypeEnum,
  type IReading,
} from '@actograph/core';
import { BackgroundLayer } from '../layers/BackgroundLayer';
import {
  getBackgroundTargetKind,
  getBackgroundZoneForCategory,
  sortBackgroundsForDrawing,
} from '../utils/background-zone.utils';
import { Y_AXIS_LAYOUT } from '../lib/axis-layout.constants';
import * as safeGraphicsUtils from '../utils/safe-graphics.utils';
import { spyOnRects } from './test-helpers/rect-calls';
import { createMockGraphContext } from './test-helpers/mock-graph-context';
import type { ProtocolItem } from '../utils/protocol.utils';

const FULL_TOP = 0;
const FULL_BOTTOM = 400;
const HALF_ROW = Y_AXIS_LAYOUT.OBSERVABLE_HEIGHT / 2;
/** Débord d'un arrière-plan autour d'une frise : un demi-écart entre catégories. */
const OVERHANG = Y_AXIS_LAYOUT.CATEGORY_SPACING / 2;
const patternStore = { createTilingSprite: jest.fn(), release: jest.fn() } as never;

const observable = (name: string) => ({ id: `o-${name}`, name, type: ProtocolItemTypeEnum.Observable });

function category(
  id: string,
  options: { group?: string; mode?: DisplayModeEnum; prefs?: Record<string, unknown>; children?: string[] } = {},
): ProtocolItem {
  return {
    id,
    name: id,
    type: 'category',
    action: ProtocolItemActionEnum.Continuous,
    ...(options.group ? { meta: { group: options.group } } : {}),
    graphPreferences: { displayMode: options.mode ?? DisplayModeEnum.Normal, ...(options.prefs ?? {}) },
    children: (options.children ?? ['A']).map(observable),
  } as ProtocolItem;
}

// Chronique inventée : groupe « Emploi » = une frise (60→100) et une ligne
// normale à y = 200 ; une catégorie hors groupe à y = 300.
const poste = category('poste', { group: 'Emploi', mode: DisplayModeEnum.Frieze });
const lieu = category('lieu', { group: 'Emploi', children: ['X', 'Y'] });
const sante = category('sante');
const rows: Record<string, number> = { 'lieu:X': 170, 'lieu:Y': 200, 'sante:A': 300 };

function context(categories: ProtocolItem[], readings: IReading[] = []) {
  return createMockGraphContext({
    readingsPerCategory: categories.map((item) => ({ category: item, readings })),
    getEffectiveDisplayMode: (item) =>
      (item.graphPreferences?.displayMode as DisplayModeEnum) ?? DisplayModeEnum.Normal,
    getFriezeInfo: (id) => (id === 'poste' ? { startY: 100, endY: 60, height: 40, centerY: 80 } : null),
    getYPos: (id, name) => rows[`${id}:${name}`] ?? -1,
    getCategoryById: (id) => categories.find((item) => item.id === id) ?? null,
    getAxisBounds: () => ({ bottomLeft: { x: 0, y: FULL_BOTTOM }, topRight: { x: 800, y: FULL_TOP } }),
    getDateTimePos: (date) => new Date(date).getUTCDate() * 10,
  });
}

const background = (id: string, prefs: Record<string, unknown> = {}) =>
  category(id, { mode: DisplayModeEnum.Background, prefs });

describe('arrière-plan ciblant un groupe', () => {
  it('couvre toutes les catégories du groupe, écarts internes compris', () => {
    const fond = background('fond', { supportGroupName: 'Emploi' });
    expect(getBackgroundZoneForCategory(context([poste, lieu, sante, fond]), fond, FULL_TOP, FULL_BOTTOM))
      .toEqual({ topY: 60, height: 200 + HALF_ROW - 60 });
  });

  it('se replie sur tout le graphe quand le groupe n\'existe plus', () => {
    const fond = background('fond', { supportGroupName: 'Disparu' });
    expect(getBackgroundZoneForCategory(context([poste, lieu, sante, fond]), fond, FULL_TOP, FULL_BOTTOM))
      .toEqual({ topY: FULL_TOP, height: FULL_BOTTOM - FULL_TOP });
  });

  it('ignore les catégories masquées ou en arrière-plan du groupe', () => {
    const hidden = { ...lieu, graphPreferences: { ...lieu.graphPreferences, visible: false } } as ProtocolItem;
    const otherBackground = category('autre', { group: 'Emploi', mode: DisplayModeEnum.Background });
    const fond = background('fond', { supportGroupName: 'Emploi' });
    expect(getBackgroundZoneForCategory(
      context([poste, hidden, otherBackground, fond]), fond, FULL_TOP, FULL_BOTTOM,
    )).toEqual({ topY: 60, height: 40 });
  });

  it('donne la priorité à la catégorie cible si les deux cibles sont présentes', () => {
    const fond = background('fond', { supportGroupName: 'Emploi', supportCategoryId: 'sante' });
    expect(getBackgroundTargetKind(fond)).toBe('category');
    expect(getBackgroundZoneForCategory(context([poste, lieu, sante, fond]), fond, FULL_TOP, FULL_BOTTOM))
      .toEqual({ topY: 300 - HALF_ROW, height: 2 * HALF_ROW });
  });

  it('sans cible : zone inchangée (tout le graphe)', () => {
    const fond = background('fond');
    expect(getBackgroundTargetKind(fond)).toBe('all');
    expect(getBackgroundZoneForCategory(context([poste, fond]), fond, FULL_TOP, FULL_BOTTOM))
      .toEqual({ topY: FULL_TOP, height: FULL_BOTTOM });
  });
});

describe('cumul de plusieurs arrière-plans', () => {
  const surCategorie = background('sur-sante', { supportCategoryId: 'sante' });
  const surGroupe = background('sur-emploi', { supportGroupName: 'Emploi' });
  const surTout = background('sur-tout');
  const surTout2 = background('sur-tout-2');

  it('trie du plus large au plus étroit, ordre du protocole à égalité', () => {
    const sorted = sortBackgroundsForDrawing(
      [surCategorie, surGroupe, surTout, surTout2].map((item) => ({ category: item })),
    );
    expect(sorted.map((entry) => entry.category.id))
      .toEqual(['sur-tout', 'sur-tout-2', 'sur-emploi', 'sur-sante']);
  });

  it('dessine les zones dans cet ordre', () => {
    const readings = [
      { type: ReadingTypeEnum.DATA, name: 'A', dateTime: new Date(Date.UTC(2020, 0, 1)) },
      { type: ReadingTypeEnum.STOP, name: 'stop', dateTime: new Date(Date.UTC(2020, 0, 5)) },
    ] as IReading[];
    const ctx = context([poste, lieu, sante, surCategorie, surGroupe, surTout], readings);
    const spy = spyOnRects();
    new BackgroundLayer({} as Application, patternStore).prepare(ctx);
    // [topY, height] de chaque zone, dans l'ordre de dessin.
    expect(spy.mock.calls.map((call) => [call[2], call[4]])).toEqual([
      [FULL_TOP, FULL_BOTTOM],
      // Débord au-dessus de la frise du haut ; ligne normale en bas : inchangée.
      [60 - OVERHANG, 200 + HALF_ROW - 60 + OVERHANG],
      [300 - HALF_ROW, 2 * HALF_ROW],
    ]);
    spy.mockRestore();
  });
});

// Une frise pleine est opaque et dessinée devant : un arrière-plan calé sur le
// bandeau d'une frise seule était dessiné, mais entièrement caché.
describe('arrière-plan derrière une seule frise', () => {
  const readings = [
    { type: ReadingTypeEnum.DATA, name: 'A', dateTime: new Date(Date.UTC(2020, 0, 1)) },
    { type: ReadingTypeEnum.STOP, name: 'stop', dateTime: new Date(Date.UTC(2020, 0, 5)) },
  ] as IReading[];

  /** Bandes [haut, bas] dessinées pour l'arrière-plan `fond`. */
  function drawnBands(fond: ProtocolItem, titleTop: number | null = null): number[][] {
    const ctx = { ...context([poste, sante, fond], readings), getGroupTitleTop: () => titleTop };
    const spy = spyOnRects();
    new BackgroundLayer({} as Application, patternStore).prepare(ctx);
    const bands = spy.mock.calls.map((call) => [call[2] as number, (call[2] as number) + (call[4] as number)]);
    spy.mockRestore();
    return bands;
  }

  // La catégorie passée en arrière-plan quitte les lignes de son groupe : il
  // ne reste que la frise « poste » (60→100).
  const dansSonGroupe = category('fond', {
    group: 'Emploi', mode: DisplayModeEnum.Background, prefs: { supportGroupName: 'Emploi' },
  });

  it('dépasse la frise restante de son propre groupe', () => {
    expect(drawnBands(dansSonGroupe)).toEqual([[60 - OVERHANG, 100 + OVERHANG]]);
  });

  it('couvre aussi le bandeau de titre du groupe quand il est affiché', () => {
    expect(drawnBands(dansSonGroupe, 20)).toEqual([[20, 100 + OVERHANG]]);
  });

  it('dépasse la frise d\'une catégorie cible', () => {
    expect(drawnBands(background('fond', { supportCategoryId: 'poste' }), 20))
      .toEqual([[60 - OVERHANG, 100 + OVERHANG]]);
  });

  it('laisse la zone de base (trait vertical, ancrage) sur la frise', () => {
    expect(getBackgroundZoneForCategory(
      context([poste, sante, dansSonGroupe]), dansSonGroupe, FULL_TOP, FULL_BOTTOM,
    )).toEqual({ topY: 60, height: 40 });
  });
});
