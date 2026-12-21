import {
  ProtocolItemActionEnum,
  ProtocolItemTypeEnum,
  ReadingTypeEnum,
  readingsToRanges,
  type IProtocolItem,
  type IReading,
} from '@actograph/core';
import type { PlotHit } from '@actograph/graph';
import { resolvePlotEditTarget, roundPlotClickTime } from './graph-plot-edit';

/** Chronique inventée : une catégorie continue à fin explicite, une ponctuelle. */
const END = 'Fin · Poste';
const protocol: IProtocolItem[] = [
  {
    id: 'poste', name: 'Poste', type: ProtocolItemTypeEnum.Category,
    action: ProtocolItemActionEnum.Continuous, meta: { explicitEnd: true },
    children: [
      { id: 'a', name: 'Cheffe', type: ProtocolItemTypeEnum.Observable },
      { id: 'b', name: 'Adjointe', type: ProtocolItemTypeEnum.Observable },
      { id: 'end', name: END, type: ProtocolItemTypeEnum.Observable, meta: { role: 'stateEnd' } },
    ],
  },
  {
    id: 'evt', name: 'Événement', type: ProtocolItemTypeEnum.Category,
    action: ProtocolItemActionEnum.Discrete,
    children: [{ id: 'e', name: 'Appel', type: ProtocolItemTypeEnum.Observable }],
  },
];
const day = (n: number) => new Date(Date.UTC(2020, 0, n, 11));
const readings: IReading[] = [
  { id: 1, name: 'Cheffe', type: ReadingTypeEnum.DATA, dateTime: day(1) },
  { id: 2, name: END, type: ReadingTypeEnum.DATA, dateTime: day(10) },
  { tempId: 'n1', name: 'Adjointe', type: ReadingTypeEnum.DATA, dateTime: day(20) },
];
const ranges = readingsToRanges(readings, protocol);
const calendar = { timeKind: 'calendar' as const, timeZone: 'Europe/Paris' };

const hit = (overrides: Partial<PlotHit>): PlotHit => ({
  categoryId: 'poste', continuous: true, observableName: null, timeMs: day(5).getTime(), range: null,
  ...overrides,
});

describe('resolvePlotEditTarget', () => {
  it('opens the clicked state for editing, by reading id or temporary id', () => {
    const byId = resolvePlotEditTarget(hit({
      range: {
        observableName: 'Cheffe', startReadingId: 1, startReadingTempId: null,
        startMs: day(1).getTime(), endMs: day(10).getTime(), endKind: 'explicit',
      },
    }), ranges, calendar);
    expect(byId).toMatchObject({ kind: 'edit', range: { id: 'id:1', end: day(10), endKind: 'explicit' } });

    const byTemp = resolvePlotEditTarget(hit({
      range: {
        observableName: 'Adjointe', startReadingId: null, startReadingTempId: 'n1',
        startMs: day(20).getTime(), endMs: day(30).getTime(), endKind: 'stop',
      },
    }), ranges, calendar);
    expect(byTemp).toMatchObject({ kind: 'edit', range: { id: 'tmp:n1' } });
  });

  it('creates a range on an empty zone, start rounded to the second', () => {
    const target = resolvePlotEditTarget(
      hit({ timeMs: day(15).getTime() + 1_499, observableName: 'Adjointe' }), ranges, calendar);
    expect(target).toEqual({
      kind: 'create',
      initial: { categoryId: 'poste', observableName: 'Adjointe', start: new Date(day(15).getTime() + 1_000), end: null },
    });
  });

  it('rounds to the civil day at noon for date-only chronicles', () => {
    const late = Date.UTC(2020, 0, 15, 22, 30); // 23 h 30 à Paris
    expect(roundPlotClickTime(late, { timeKind: 'date', timeZone: 'Europe/Paris' }))
      .toEqual(new Date(Date.UTC(2020, 0, 15, 11)));
    const afterMidnight = Date.UTC(2020, 0, 15, 23, 30); // 0 h 30 le 16 à Paris
    expect(roundPlotClickTime(afterMidnight, { timeKind: 'date', timeZone: 'Europe/Paris' }))
      .toEqual(new Date(Date.UTC(2020, 0, 16, 11)));
  });

  it('rounds chronometer times relative to the origin', () => {
    const origin = new Date(500);
    expect(roundPlotClickTime(3_400, { timeKind: 'duration', timeZone: 'UTC', durationOrigin: origin }))
      .toEqual(new Date(3_500));
  });

  it('ignores discrete and unknown categories', () => {
    expect(resolvePlotEditTarget(hit({ categoryId: 'evt', continuous: false }), ranges, calendar)).toBeNull();
    expect(resolvePlotEditTarget(hit({ categoryId: 'autre' }), ranges, calendar)).toBeNull();
  });

  it('drops an observable that is not a state of the category', () => {
    const target = resolvePlotEditTarget(hit({ observableName: END }), ranges, calendar);
    expect(target).toMatchObject({ kind: 'create', initial: { observableName: null } });
  });
});
