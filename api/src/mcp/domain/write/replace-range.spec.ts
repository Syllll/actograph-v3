import { readingsToRanges, type IProtocolItem } from '@actograph/core';
import type { SnapshotReading } from '../../contracts/snapshot';
import { toCoreReadings } from '../read/chronicle-view';
import { planReplacement, RangeRow } from './replace-range';
import type { LoadedChronicle } from './snapshot-codec';

const T0 = Date.parse('2026-12-14T08:00:00Z');
const MINUTE = 60_000;
const NAMES = ['A', 'B', 'C'];
const END = 'Fin · X';

/** Suite reproductible de nombres entiers. */
const randomFrom = (seed: number) => {
  let value = seed;
  return (below: number) => {
    value = (value * 48_271) % 2_147_483_647;
    return value % below;
  };
};

const categoryWith = (explicitEnd: boolean) =>
  ({
    type: 'category',
    id: 'x',
    name: 'X',
    action: 'continuous',
    meta: { explicitEnd },
    children: [
      ...NAMES.map((name) => ({ type: 'observable', id: name, name })),
      ...(explicitEnd
        ? [
            {
              type: 'observable',
              id: 'end',
              name: END,
              meta: { role: 'stateEnd' },
            },
          ]
        : []),
    ],
  } as unknown as IProtocolItem);

const row = (
  id: number,
  minute: number,
  name: string,
  type = 'data',
): SnapshotReading => ({
  id,
  type,
  name,
  description: null,
  dateTime: new Date(T0 + minute * MINUTE).toISOString(),
  sortOrder: id,
  tempId: null,
});

describe('planReplacement', () => {
  it.each([true, false])(
    'changes nothing outside the period (end marker: %s)',
    (explicitEnd) => {
      const category = categoryWith(explicitEnd);
      const chronicle = {} as LoadedChronicle;
      const states = (readings: SnapshotReading[]) => {
        const [{ ranges }] = readingsToRanges(
          toCoreReadings({ ...chronicle, readings }),
          [category],
        ).categories;
        return (minute: number) =>
          ranges
            .filter(
              ({ start, end }) =>
                start.getTime() <= T0 + (minute + 0.5) * MINUTE &&
                (!end || end.getTime() > T0 + (minute + 0.5) * MINUTE),
            )
            .map(({ observableName }) => observableName)
            .join();
      };
      let open = 0;
      for (let seed = 1; seed <= 400; seed += 1) {
        const random = randomFrom(seed * 7_919);
        random(2);
        const names = explicitEnd ? [...NAMES, END] : NAMES;
        const readings = [
          row(1, 0, 'Début', 'start'),
          ...Array.from({ length: random(7) }, (_, index) => index)
            .map((index) =>
              row(index + 2, random(30), names[random(names.length)]),
            )
            .sort((a, b) => a.dateTime.localeCompare(b.dateTime))
            .map((reading, index) => ({ ...reading, sortOrder: index + 2 })),
          row(99, 30, 'Fin', 'stop'),
        ];
        const from = random(29);
        const to = from + 1 + random(30 - from);
        const rows: RangeRow[] = Array.from({ length: random(4) }, () => ({
          ms: T0 + (from + random(to - from)) * MINUTE,
          name: NAMES[random(3)],
          description: null,
        }));
        const plan = planReplacement(
          chronicle,
          readings,
          [category],
          category,
          { fromMs: T0 + from * MINUTE, toMs: T0 + to * MINUTE },
          rows,
        );
        if (typeof plan === 'string') throw new Error(`${seed}: ${plan}`);
        const moved = new Set(plan.placed.map(({ id }) => id));
        const after = [
          ...readings.filter(
            ({ id }) => !plan.removed.has(id) && !moved.has(id),
          ),
          ...plan.placed.map(({ id, ms, name }, index) =>
            row(id ?? 1000 + index, (ms - T0) / MINUTE, name),
          ),
        ];
        const [old, now] = [states(readings), states(after)];
        const show = (state: (minute: number) => string) => (minute: number) =>
          `${seed} ${minute} ${state(minute)}`;
        const [wanted, got] = [show(old), show(now)];
        for (let minute = 0; minute < from; minute += 1) {
          expect(got(minute)).toBe(wanted(minute));
        }
        if (plan.openEnd) open += 1;
        for (let minute = to; minute < 30 && !plan.openEnd; minute += 1) {
          expect(got(minute)).toBe(wanted(minute));
        }
        // Dans la période : exactement les lignes envoyées.
        const inside = after
          .filter(({ type, dateTime }) => {
            const minute = (Date.parse(dateTime) - T0) / MINUTE;
            return type === 'data' && minute >= from && minute < to;
          })
          .map(({ name, dateTime }) => `${dateTime} ${name}`);
        expect(inside.sort()).toEqual(
          rows
            .map(({ ms, name }) => `${new Date(ms).toISOString()} ${name}`)
            .sort(),
        );
      }
      expect(open > 0).toBe(!explicitEnd);
    },
  );
});
