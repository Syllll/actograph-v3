import {
  analyzeProject,
  calculateConditionalStatistics,
  ConditionOperatorEnum,
  editProject,
  emptyProject,
  IProtocolItem,
  IReading,
  ObservableStateEnum,
  prepareProjectChronicle,
  projectAfter,
  projectConditional,
  projectConditions,
  projectInterruptions,
  ProtocolItemActionEnum as A,
  ProtocolItemTypeEnum as T,
  ReadingTypeEnum as R,
} from '../index';

const cat = (name: string, codes: string[], action = A.Continuous): IProtocolItem => ({
  id: name,
  name,
  type: T.Category,
  action,
  children: codes.map((code) => ({ id: code, name: code, type: T.Observable })),
});
const items = [
  cat('Regard', ['Écran', 'Papier', 'Collègue']),
  cat('Posture', ['Assis', 'Debout']),
  cat('Alarme', ['Active', 'Coupée']),
  cat('Geste', ['Appel', 'Signe'], A.Discrete),
];
const at = (s: number, type: R, name = ''): IReading => ({
  name,
  type,
  dateTime: new Date(1767225600000 + s * 1000),
});
const row = (id: number, readings: IReading[], protocol = items) =>
  prepareProjectChronicle({ id, name: 'C' + id, items: protocol, meta: { timeZone: 'UTC' } }, readings);
const analyze = (sources: ReturnType<typeof row>[], settings = { includePauses: true, includeSessionGaps: true }) =>
  analyzeProject(
    editProject(emptyProject('P'), sources, { add: sources.map((o) => o.id), settings }),
    sources,
  );
const keyOf = (a: ReturnType<typeof analyze>, name: string) =>
  a.protocol.nodes.find((n) => n.name === name)?.key ?? '';

it('gives the result of the conditional statistics of a chronicle, for 1500 random ones', () => {
  let seed = 7;
  const random = (n: number) => (seed = (seed * 48271) % 2147483647) % n;
  const names = items.flatMap((c) => (c.children ?? []).map((x) => x.name));
  const states = [...(items[1].children ?? []), ...(items[2].children ?? [])].map((x) => x.name);
  let compared = 0;
  for (let run = 0; run < 1500; run++) {
    const readings: IReading[] = [];
    let t = 0;
    for (let session = 0; session <= random(3); session++) {
      readings.push(at(t, R.START));
      let paused = false;
      for (let i = random(14); i > 0; i--) {
        t += random(5);
        if (!random(6)) {
          readings.push(at(t, paused ? R.PAUSE_END : R.PAUSE_START));
          paused = !paused;
          t++;
        } else readings.push(at(t, R.DATA, names[random(names.length)]));
      }
      if (paused) readings.push(at(++t, R.PAUSE_END));
      readings.push(at((t += random(3)), R.STOP));
      t += 1 + random(6);
    }
    const source = row(1, readings);
    if (source.status !== 'ready' || !source.elapsed) continue;
    const settings = { includePauses: !random(2), includeSessionGaps: !random(2) };
    const a = analyze([source], settings);
    const conditions = Array.from({ length: 1 + random(3) }, () => ({
      name: states[random(states.length)],
      on: !!random(3),
    }));
    const operator = random(2) ? ('and' as const) : ('or' as const);
    for (const target of ['Regard', 'Geste']) {
      const expected = calculateConditionalStatistics(
        readings,
        items,
        {
          targetCategoryId: target,
          groupOperator: ConditionOperatorEnum.AND,
          conditionGroups: [
            {
              operator: operator === 'or' ? ConditionOperatorEnum.OR : ConditionOperatorEnum.AND,
              observables: conditions.map((c) => ({
                observableName: c.name,
                state: c.on ? ObservableStateEnum.ON : ObservableStateEnum.OFF,
              })),
            },
          ],
        },
        settings.includePauses,
        { includeSessionGaps: settings.includeSessionGaps },
      ).categoryStatistics;
      const result = projectConditions(
        a,
        keyOf(a, target),
        conditions.map((c) => ({ code: keyOf(a, c.name), on: c.on })),
        operator,
      );
      // Conditions that never hold, or only during time left out, count for nothing.
      if (!expected.observationDuration) {
        expect(result.n).toBe(0);
        continue;
      }
      compared++;
      expect(result.spans[0].mean).toBe(expected.observationDuration);
      for (const o of expected.observables) {
        const line = result.lines.find((l) => l.code === keyOf(a, o.observableName));
        const shown = { run, target, conditions, operator, name: o.observableName };
        expect({ ...shown, count: line?.counts[0].mean }).toEqual({ ...shown, count: o.onCount });
        if (target === 'Geste') continue;
        expect({ ...shown, ms: line?.durations[0].mean }).toEqual({ ...shown, ms: o.onDuration });
        expect(line?.shares[0].mean).toBeCloseTo(o.onPercentage, 8);
      }
    }
  }
  expect(compared).toBeGreaterThan(1200);
});

it('averages chronicles, leaves out those without the observables or where the conditions never hold', () => {
  const s = [
    row(1, [at(0, R.START), at(0, R.DATA, 'Écran'), at(0, R.DATA, 'Debout'), at(4, R.DATA, 'Papier'), at(10, R.STOP)]),
    row(2, [at(0, R.START), at(0, R.DATA, 'Écran'), at(0, R.DATA, 'Debout'), at(20, R.STOP)]),
    row(3, [at(0, R.START), at(0, R.DATA, 'Écran'), at(0, R.DATA, 'Assis'), at(20, R.STOP)]),
    row(4, [at(0, R.START), at(0, R.DATA, 'Écran'), at(20, R.STOP)], [items[0]]),
  ];
  const a = analyze(s);
  const regard = keyOf(a, 'Regard');
  const debout = { code: keyOf(a, 'Debout'), on: true };
  const r = projectConditions(a, regard, [debout]);
  expect(r.n).toBe(2);
  expect(r.lines[0].shares[0]).toMatchObject({ n: 2, size: 4, mean: 70 });
  // Never standing is a time of zero, not a missing one.
  expect(r.spanShares[0].values.map((v) => v.value)).toEqual([100, 100, 0]);
  expect(r.spans[0]).toMatchObject({ n: 3, mean: 10000 });
  expect(r.lines[0].durations[0].mean).toBe(12000);
  expect(r.lines[0].rates[0].mean).toBe((360 + 180) / 2);
  expect(projectConditional(a, regard, debout.code)[0].groups).toEqual(r.lines[0].shares);
  // "Not standing": the sitting one, but never the one that could not note it.
  const off = projectConditions(a, regard, [{ ...debout, on: false }]);
  expect(off.lines[0].shares[0].values.map((v) => v.observationId)).toEqual([3]);
  expect(() => projectConditions(a, regard, [])).toThrow();
  expect(() => projectConditions(a, regard, [{ code: keyOf(a, 'Écran'), on: true }])).toThrow();
  expect(() => projectConditions(a, regard, [{ code: keyOf(a, 'Appel'), on: true }])).toThrow();
});

it('takes several first states as one, and measures a return within the chosen delay', () => {
  const s = [
    row(1, [
      at(0, R.START),
      at(0, R.DATA, 'Écran'),
      at(10, R.DATA, 'Papier'),
      at(20, R.DATA, 'Collègue'),
      at(80, R.DATA, 'Papier'),
      at(100, R.STOP),
    ]),
  ];
  const a = analyze(s);
  const regard = keyOf(a, 'Regard');
  const [ecran, papier, collegue] = ['Écran', 'Papier', 'Collègue'].map((n) => keyOf(a, n));
  const next = projectAfter(a, regard, [ecran, papier]);
  expect(next.map((l) => l.code)).toEqual([collegue]);
  expect(next[0].groups[0]).toMatchObject({ mean: 1, hits: 1, total: 1 });
  expect(projectAfter(a, regard, [papier])).toEqual(projectAfter(a, regard, papier));
  const back = (within?: number) =>
    projectInterruptions(a, regard, collegue, [papier], within).details[0];
  expect(back()).toMatchObject({ back: 60000, lost: 0 });
  expect(back(60000)).toMatchObject({ back: 60000, lost: 0 });
  expect(back(59999)).toMatchObject({ back: null, lost: 1 });
  expect(back(Infinity)).toMatchObject({ back: 60000 });
  expect(() => back(0)).toThrow();
  // Coming back to either of them ends the wait.
  const either = row(2, [
    at(0, R.START),
    at(0, R.DATA, 'Écran'),
    at(10, R.DATA, 'Collègue'),
    at(30, R.DATA, 'Papier'),
    at(90, R.DATA, 'Écran'),
    at(100, R.STOP),
  ]);
  const b = analyze([either]);
  const keys = ['Écran', 'Papier'].map((n) => keyOf(b, n));
  const cuts = projectInterruptions(b, keyOf(b, 'Regard'), keyOf(b, 'Collègue'), keys);
  expect(cuts.details[0]).toMatchObject({ back: 20000, lost: 0 });
  expect(cuts.details[0].cuts[0]).toMatchObject({ direct: true });
});
