import { ConditionOperatorEnum, ObservableStateEnum, ObservationModeEnum, ProtocolItemActionEnum, ProtocolItemTypeEnum, ReadingTypeEnum } from '../../enums';
import type { IProtocolItem, IReading } from '../../types';
import { calculateConditionalStatistics } from '../../statistics/conditional-statistics';
import { calculateGeneralStatistics } from '../../statistics/general-statistics';
import { closeOpenSession, isReadingSessionOpen } from '../../utils/reading-graph-scope';

/** Données inventées, en jours depuis le début. */
const DAY = 86_400_000;
const T0 = Date.parse('2020-01-01T12:00:00.000Z');
const at = (day: number) => new Date(T0 + day * DAY);
const mk = (type: ReadingTypeEnum, day: number, name?: string, id?: number): IReading => ({ type, dateTime: at(day), name, id });
const category = (id: string, names: string[]): IProtocolItem => ({
  id, name: id, type: ProtocolItemTypeEnum.Category, action: ProtocolItemActionEnum.Continuous,
  children: names.map((name) => ({ id: `o-${name}`, name, type: ProtocolItemTypeEnum.Observable })),
});
const items = [category('poste', ['A', 'B']), category('lieu', ['X'])];
const readings = [
  mk(ReadingTypeEnum.START, 0, 'Début', 1), mk(ReadingTypeEnum.DATA, 0, 'A', 2),
  mk(ReadingTypeEnum.DATA, 4, 'X', 3), mk(ReadingTypeEnum.DATA, 6, 'B', 4),
];
const open = (nowDay: number, source = readings) =>
  closeOpenSession(source, { openStateEnd: 'axisEnd', nowMs: +at(nowDay) });

describe('chronique restée ouverte', () => {
  it('rend les relevés tels quels sans l’option, en chronomètre ou avec un STOP', () => {
    expect(closeOpenSession(readings, { nowMs: +at(10) })).toBe(readings);
    expect(closeOpenSession(readings, { openStateEnd: 'lastReading', nowMs: +at(10) })).toBe(readings);
    expect(closeOpenSession(readings, { openStateEnd: 'axisEnd', mode: ObservationModeEnum.Chronometer, nowMs: +at(10) })).toBe(readings);
    const closed = [...readings, mk(ReadingTypeEnum.STOP, 8)];
    expect(open(10, closed)).toBe(closed);
    expect(open(10, [])).toEqual([]);
  });

  it('compte les états ouverts jusqu’à maintenant, sans compter le STOP synthétique', () => {
    const stats = calculateGeneralStatistics(open(10), items);
    expect(isReadingSessionOpen(open(10))).toBe(false);
    expect(stats.totalDuration).toBe(10 * DAY);
    expect(stats.totalReadings).toBe(4);
    expect(stats.categories.map((c) => c.totalDuration)).toEqual([10 * DAY, 6 * DAY]);
    // Sans l'option : arrêt au dernier relevé, comme avant.
    expect(calculateGeneralStatistics(readings, items).totalDuration).toBe(6 * DAY);
  });

  it('ne rouvre pas une chronique pour un relevé hors de son périmètre', () => {
    const afterStop = [...readings, mk(ReadingTypeEnum.STOP, 8), mk(ReadingTypeEnum.DATA, 9, 'A', 9)];
    expect(open(20, afterStop)).toBe(afterStop);
    const beforeStart = [mk(ReadingTypeEnum.DATA, -5, 'A', 1), mk(ReadingTypeEnum.START, 0, 'Début', 2)];
    expect(open(20, beforeStart)).toBe(beforeStart);
  });

  it('s’arrête au dernier relevé quand il est dans l’avenir', () => {
    const stats = calculateGeneralStatistics(open(5), items);
    expect(stats.totalDuration).toBe(6 * DAY);
    expect(stats.categories.map((c) => c.totalDuration)).toEqual([6 * DAY, 2 * DAY]);
  });

  it('vaut aussi pour les statistiques conditionnelles', () => {
    const { categoryStatistics, filteredPeriods } = calculateConditionalStatistics(open(10), items, {
      targetCategoryId: 'poste', groupOperator: ConditionOperatorEnum.AND,
      conditionGroups: [{ operator: ConditionOperatorEnum.AND, observables: [{ observableName: 'X', state: ObservableStateEnum.ON }] }],
    });
    expect(filteredPeriods).toEqual([{ start: at(4), end: at(10) }]);
    expect(categoryStatistics.observables.map((o) => o.onDuration)).toEqual([2 * DAY, 4 * DAY]);
  });
});
