import { ReadingTypeEnum } from '../../enums';
import { IReading } from '../../types';
import {
  filterReadingsForGraphDisplay,
  getLastStopReading,
  getGraphDisplayTimeBounds,
  hasReadingsAfterLastStop,
  hasSessionStartAfterLastStop,
} from '../../utils/reading-graph-scope';

function mk(
  partial: Pick<IReading, 'type' | 'dateTime'> &
    Partial<Omit<IReading, 'type' | 'dateTime'>>
): IReading {
  return {
    name: partial.name ?? 'obs',
    type: partial.type,
    dateTime: partial.dateTime,
    id: partial.id,
    tempId: partial.tempId,
    description: partial.description,
  };
}

describe('reading-graph-scope', () => {
  it('returns the last STOP chronologically', () => {
    const readings = [
      mk({ type: ReadingTypeEnum.START, dateTime: new Date('2024-01-01T10:00:00Z') }),
      mk({ type: ReadingTypeEnum.STOP, dateTime: new Date('2024-01-01T10:30:00Z') }),
      mk({ type: ReadingTypeEnum.START, dateTime: new Date('2024-01-01T11:00:00Z') }),
      mk({ type: ReadingTypeEnum.STOP, dateTime: new Date('2024-01-01T11:30:00Z') }),
    ];

    expect(getLastStopReading(readings)?.dateTime).toEqual(new Date('2024-01-01T11:30:00Z'));
  });

  it('detects orphan readings after the last STOP', () => {
    const readings = [
      mk({ type: ReadingTypeEnum.START, dateTime: new Date('2024-01-01T10:00:00Z') }),
      mk({ type: ReadingTypeEnum.STOP, dateTime: new Date('2024-01-01T10:30:00Z') }),
      mk({ type: ReadingTypeEnum.DATA, dateTime: new Date('2024-01-01T10:40:00Z') }),
    ];

    expect(hasReadingsAfterLastStop(readings)).toBe(true);
  });

  it('does not warn for an in-progress session after the last STOP', () => {
    const readings = [
      mk({ type: ReadingTypeEnum.START, dateTime: new Date('2024-01-01T10:00:00Z') }),
      mk({ type: ReadingTypeEnum.STOP, dateTime: new Date('2024-01-01T10:30:00Z') }),
      mk({ type: ReadingTypeEnum.START, dateTime: new Date('2024-01-01T11:00:00Z') }),
      mk({ type: ReadingTypeEnum.DATA, dateTime: new Date('2024-01-01T11:10:00Z') }),
    ];

    expect(hasSessionStartAfterLastStop(readings)).toBe(true);
    expect(hasReadingsAfterLastStop(readings)).toBe(false);
  });

  it('warns for orphans between STOP and the next START', () => {
    const readings = [
      mk({ type: ReadingTypeEnum.START, dateTime: new Date('2024-01-01T10:00:00Z') }),
      mk({ type: ReadingTypeEnum.STOP, dateTime: new Date('2024-01-01T10:30:00Z') }),
      mk({
        type: ReadingTypeEnum.DATA,
        dateTime: new Date('2024-01-01T10:35:00Z'),
        tempId: 'orphan',
      }),
      mk({ type: ReadingTypeEnum.START, dateTime: new Date('2024-01-01T11:00:00Z') }),
      mk({ type: ReadingTypeEnum.DATA, dateTime: new Date('2024-01-01T11:10:00Z') }),
    ];

    const filtered = filterReadingsForGraphDisplay(readings);

    expect(filtered.some((r) => r.tempId === 'orphan')).toBe(false);
    expect(hasReadingsAfterLastStop(readings)).toBe(true);
  });

  it('filters graph readings through the last STOP across completed sessions', () => {
    const readings = [
      mk({ type: ReadingTypeEnum.START, dateTime: new Date('2024-01-01T10:00:00Z') }),
      mk({ type: ReadingTypeEnum.DATA, dateTime: new Date('2024-01-01T10:10:00Z') }),
      mk({ type: ReadingTypeEnum.STOP, dateTime: new Date('2024-01-01T10:30:00Z') }),
      mk({ type: ReadingTypeEnum.START, dateTime: new Date('2024-01-01T11:00:00Z') }),
      mk({ type: ReadingTypeEnum.DATA, dateTime: new Date('2024-01-01T11:10:00Z') }),
      mk({ type: ReadingTypeEnum.STOP, dateTime: new Date('2024-01-01T11:30:00Z') }),
      mk({ type: ReadingTypeEnum.DATA, dateTime: new Date('2024-01-01T12:00:00Z') }),
    ];

    const filtered = filterReadingsForGraphDisplay(readings);

    expect(filtered).toHaveLength(6);
    expect(filtered.filter((r) => r.type === ReadingTypeEnum.STOP)).toHaveLength(2);
    expect(filtered[filtered.length - 1]?.dateTime).toEqual(new Date('2024-01-01T11:30:00Z'));
  });

  it('includes an in-progress session after the last STOP', () => {
    const readings = [
      mk({ type: ReadingTypeEnum.START, dateTime: new Date('2024-01-01T10:00:00Z') }),
      mk({ type: ReadingTypeEnum.STOP, dateTime: new Date('2024-01-01T10:30:00Z') }),
      mk({ type: ReadingTypeEnum.START, dateTime: new Date('2024-01-01T11:00:00Z') }),
      mk({ type: ReadingTypeEnum.DATA, dateTime: new Date('2024-01-01T11:10:00Z') }),
    ];

    const filtered = filterReadingsForGraphDisplay(readings);
    const bounds = getGraphDisplayTimeBounds(readings);

    expect(filtered).toHaveLength(4);
    expect(bounds?.endMs).toBe(new Date('2024-01-01T11:10:00Z').getTime());
  });

  it('keeps all readings when there is no STOP', () => {
    const readings = [
      mk({ type: ReadingTypeEnum.START, dateTime: new Date('2024-01-01T10:00:00Z') }),
      mk({ type: ReadingTypeEnum.DATA, dateTime: new Date('2024-01-01T10:10:00Z') }),
    ];

    expect(filterReadingsForGraphDisplay(readings)).toHaveLength(2);
  });
});

describe('equal-time session boundaries', () => {
  const start = { type: ReadingTypeEnum.START, dateTime: new Date(0) };
  const stop = { type: ReadingTypeEnum.STOP, dateTime: new Date(1000), sortOrder: 1 };
  const restart = { type: ReadingTypeEnum.START, dateTime: new Date(1000), sortOrder: 2 };
  const data = { type: ReadingTypeEnum.DATA, dateTime: new Date(2000) };

  it('keeps the active session visible when STOP precedes START at the same instant', () => {
    const readings = [start, restart, stop, data];
    expect(hasSessionStartAfterLastStop(readings)).toBe(true);
    expect(filterReadingsForGraphDisplay(readings)).toEqual([start, stop, restart, data]);
    expect(hasReadingsAfterLastStop(readings)).toBe(false);
    expect(getGraphDisplayTimeBounds(readings)).toEqual({ startMs: 0, endMs: 2000 });
    expect(readings[1]).toBe(restart);
  });

  it('keeps the session closed when STOP comes last at that instant', () => {
    const last = { ...stop, sortOrder: 3 };
    const readings = [last, restart, data];
    expect(hasSessionStartAfterLastStop(readings)).toBe(false);
    expect(filterReadingsForGraphDisplay(readings)).toEqual([restart, last]);
    expect(hasReadingsAfterLastStop(readings)).toBe(true);
  });

  it('keeps the input order when timestamps tie without any ordering metadata', () => {
    const readings = [start, { ...stop, sortOrder: null }, { ...restart, sortOrder: null }, data];
    expect(filterReadingsForGraphDisplay(readings)).toEqual(readings);
  });
});

it('reports an orphan between two completed sessions', () => {
  const readings = [
    ReadingTypeEnum.START,
    ReadingTypeEnum.STOP,
    ReadingTypeEnum.DATA,
    ReadingTypeEnum.START,
    ReadingTypeEnum.STOP,
  ].map((type, index) => ({ type, dateTime: new Date(index) }));
  expect(hasReadingsAfterLastStop(readings)).toBe(true);
  expect(filterReadingsForGraphDisplay(readings)).not.toContain(readings[2]);
});

it('does not move the mini graph’s synthetic stop before a persisted point', () => {
  const dateTime = new Date(500);
  const readings = [
    { type: ReadingTypeEnum.START, dateTime: new Date(0), id: 100 },
    { type: ReadingTypeEnum.DATA, dateTime, id: 101 },
    { type: ReadingTypeEnum.STOP, dateTime },
  ];
  expect(filterReadingsForGraphDisplay(readings)).toEqual(readings);
  expect(hasReadingsAfterLastStop(readings)).toBe(false);
});
