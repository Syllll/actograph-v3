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
import {
  DisplayModeEnum,
  ProtocolItemActionEnum,
  ReadingTypeEnum,
  type IProtocolItem,
  type IReading,
} from '@actograph/core';
import { FriezeLayer } from '../layers/FriezeLayer';
import { SeriesLayer } from '../layers/SeriesLayer';
import { BackgroundLayer } from '../layers/BackgroundLayer';
import {
  getStateEndObservableName,
  iterContinuousDataPairs,
  mergeContinuousCategoryReadings,
} from '../utils/continuous-segments.utils';
import { createMockGraphContext } from './test-helpers/mock-graph-context';
import * as safeGraphicsUtils from '../utils/safe-graphics.utils';
import type { ProtocolItem } from '../utils/protocol.utils';

const END = 'Fin · Poste';
const patternStore = { createTilingSprite: jest.fn(), release: jest.fn() } as never;

function categoryWith(children: IProtocolItem[]): ProtocolItem {
  return {
    id: 'cat-poste',
    name: 'Poste',
    type: 'category',
    action: ProtocolItemActionEnum.Continuous,
    meta: { explicitEnd: true },
    children,
  } as ProtocolItem;
}

const states = [
  { id: 'o1', name: 'Cheffe', type: 'observable' },
  { id: 'o2', name: 'Adjointe', type: 'observable' },
] as IProtocolItem[];
const endObservable = { id: 'o-end', name: END, type: 'observable', meta: { role: 'stateEnd' } } as IProtocolItem;

function at(day: number): Date {
  return new Date(Date.UTC(2020, 0, day));
}

// Chronique inventée : Cheffe (1→5), fin, rien (5→10), Adjointe (10→20), STOP.
const readings: IReading[] = [
  { type: ReadingTypeEnum.DATA, dateTime: at(1), name: 'Cheffe' },
  { type: ReadingTypeEnum.DATA, dateTime: at(5), name: END },
  { type: ReadingTypeEnum.DATA, dateTime: at(10), name: 'Adjointe' },
  { type: ReadingTypeEnum.STOP, dateTime: at(20), name: 'stop' },
] as IReading[];

function ctx(category: ProtocolItem, mode: DisplayModeEnum, list: IReading[] = readings) {
  return createMockGraphContext({
    readingsPerCategory: [{ category, readings: list }],
    getEffectiveDisplayMode: () => mode,
    getDateTimePos: (date) => new Date(date).getUTCDate() * 10,
    getYPos: (_id, name) => (name === 'Cheffe' ? 100 : name === 'Adjointe' ? 70 : -1),
    getObservablePreferences: () => ({ color: '#334455' }),
  });
}

afterEach(() => jest.restoreAllMocks());

describe('iterContinuousDataPairs et fin explicite', () => {
  it('sans observable de fin : paires inchangées', () => {
    const pairs = iterContinuousDataPairs(readings);
    expect(iterContinuousDataPairs(readings, { endObservableName: null })).toEqual(pairs);
    expect(pairs.map(({ from, to }) => [from.name, to.name])).toEqual([
      ['Cheffe', END], [END, 'Adjointe'], ['Adjointe', 'stop'],
    ]);
  });

  it('avec observable de fin : la fin termine l\'état et ne dessine rien ensuite', () => {
    const pairs = iterContinuousDataPairs(readings, { endObservableName: END });
    expect(pairs.map(({ from, to }) => [from.name, to.name])).toEqual([
      ['Cheffe', END], ['Adjointe', 'stop'],
    ]);
  });

  it('trouve l\'observable de fin par son rôle', () => {
    expect(getStateEndObservableName(categoryWith([...states, endObservable]))).toBe(END);
    expect(getStateEndObservableName(categoryWith(states))).toBeNull();
  });
});

describe('couches et fin explicite', () => {
  it('frise : pas de zone entre la fin et l\'état suivant', () => {
    const spy = jest.spyOn(safeGraphicsUtils, 'safeRect');
    new FriezeLayer({} as Application, patternStore)
      .prepare(ctx(categoryWith([...states, endObservable]), DisplayModeEnum.Frieze));
    expect(spy.mock.calls.map((call) => [call[1], call[3]])).toEqual([[10, 40], [100, 100]]);
  });

  it('frise : sans observable de fin, le relevé « Fin » reste un état ordinaire', () => {
    const spy = jest.spyOn(safeGraphicsUtils, 'safeRect');
    new FriezeLayer({} as Application, patternStore)
      .prepare(ctx(categoryWith(states), DisplayModeEnum.Frieze));
    expect(spy.mock.calls.map((call) => [call[1], call[3]])).toEqual([[10, 40], [50, 50], [100, 100]]);
  });

  it('arrière-plan : pas de zone après la fin', () => {
    const spy = jest.spyOn(safeGraphicsUtils, 'safeRect');
    new BackgroundLayer({} as Application, patternStore)
      .prepare(ctx(categoryWith([...states, endObservable]), DisplayModeEnum.Background));
    expect(spy.mock.calls.map((call) => [call[1], call[3]])).toEqual([[10, 40], [100, 100]]);
  });

  it('série : trait jusqu\'à la fin, rien ensuite, reprise sans trait vertical', () => {
    const spy = jest.spyOn(safeGraphicsUtils.SafeStrokeBatch.prototype, 'addLine');
    new SeriesLayer({} as Application, patternStore)
      .prepare(ctx(categoryWith([...states, endObservable]), DisplayModeEnum.Normal));
    expect(spy.mock.calls.map((call) => call.slice(0, 4))).toEqual([
      [10, 100, 50, 100],
      [100, 70, 200, 70],
    ]);
  });

  it('série : une fin en tête ou juste après un STOP ne dessine rien', () => {
    const spy = jest.spyOn(safeGraphicsUtils.SafeStrokeBatch.prototype, 'addLine');
    const list = [
      { type: ReadingTypeEnum.DATA, dateTime: at(1), name: END },
      { type: ReadingTypeEnum.DATA, dateTime: at(2), name: 'Cheffe' },
      { type: ReadingTypeEnum.STOP, dateTime: at(3), name: 'stop' },
      { type: ReadingTypeEnum.DATA, dateTime: at(4), name: END },
      { type: ReadingTypeEnum.DATA, dateTime: at(6), name: 'Adjointe' },
      { type: ReadingTypeEnum.STOP, dateTime: at(8), name: 'stop' },
    ] as IReading[];
    new SeriesLayer({} as Application, patternStore)
      .prepare(ctx(categoryWith([...states, endObservable]), DisplayModeEnum.Normal, list));
    expect(spy.mock.calls.map((call) => call.slice(0, 4))).toEqual([
      [20, 100, 30, 100],
      [60, 70, 80, 70],
    ]);
  });

  it('série : sans observable de fin, tracé historique', () => {
    const spy = jest.spyOn(safeGraphicsUtils.SafeStrokeBatch.prototype, 'addLine');
    new SeriesLayer({} as Application, patternStore)
      .prepare(ctx(categoryWith(states), DisplayModeEnum.Normal));
    // Le relevé « Fin » sans rôle n'a pas de ligne : historique, trait prolongé.
    expect(spy.mock.calls.map((call) => call.slice(0, 4))).toEqual([
      [10, 100, 50, 100],
      [50, 100, 100, 100],
      [100, 70, 200, 70],
      [100, 100, 100, 70],
    ]);
  });
});

describe('fin et nouvel état le même jour, saisis dans les deux ordres', () => {
  // Dates seules : Cheffe le 1, fin de Cheffe et Adjointe le 5, STOP le 20.
  const sameDay = (endFirst: boolean): IReading[] => {
    const end = { id: endFirst ? 2 : 3, type: ReadingTypeEnum.DATA, dateTime: at(5), name: END };
    const next = { id: endFirst ? 3 : 2, type: ReadingTypeEnum.DATA, dateTime: at(5), name: 'Adjointe' };
    return [
      { id: 1, type: ReadingTypeEnum.DATA, dateTime: at(1), name: 'Cheffe' },
      ...(endFirst ? [end, next] : [next, end]),
    ] as IReading[];
  };
  const stop = [{ id: 9, type: ReadingTypeEnum.STOP, dateTime: at(20), name: 'stop' }] as IReading[];
  const merged = (endFirst: boolean, endName: string | null) =>
    mergeContinuousCategoryReadings(sameDay(endFirst), stop, endName);

  it('donne les mêmes paires, la fin passant avant l’état', () => {
    const pairs = (endFirst: boolean) =>
      iterContinuousDataPairs(merged(endFirst, END), { endObservableName: END })
        .map(({ from, to }) => [from.name, to.name]);
    expect(pairs(false)).toEqual(pairs(true));
    expect(pairs(true)).toEqual([['Cheffe', END], ['Adjointe', 'stop']]);
    // Même résultat quand les relevés arrivent sans passer par la fusion.
    expect(iterContinuousDataPairs([...sameDay(false), ...stop], { endObservableName: END })
      .map(({ from, to }) => [from.name, to.name])).toEqual(pairs(true));
  });

  it('dessine la même frise et la même série', () => {
    const category = categoryWith([...states, endObservable]);
    for (const [Layer, mode] of [[FriezeLayer, DisplayModeEnum.Frieze], [SeriesLayer, DisplayModeEnum.Normal]] as const) {
      const draw = (endFirst: boolean) => {
        const rect = jest.spyOn(safeGraphicsUtils, 'safeRect');
        const line = jest.spyOn(safeGraphicsUtils.SafeStrokeBatch.prototype, 'addLine');
        new Layer({} as Application, patternStore).prepare(ctx(category, mode, merged(endFirst, END)));
        const calls = [...rect.mock.calls.map((call) => call.slice(1, 5)), ...line.mock.calls.map((call) => call.slice(0, 4))];
        jest.restoreAllMocks();
        return calls;
      };
      const reference = draw(true);
      expect(reference.length).toBeGreaterThan(0);
      expect(draw(false)).toEqual(reference);
    }
  });

  it('sans observable de fin, garde l’ordre historique (ordre reçu à instant égal)', () => {
    expect(merged(false, null).map((reading) => reading.name)).toEqual(['Cheffe', 'Adjointe', END, 'stop']);
    expect(merged(true, null).map((reading) => reading.name)).toEqual(['Cheffe', END, 'Adjointe', 'stop']);
  });
});
