import { required } from '../projects/model';
import {
  analyzeProject,
  calculateCategoryStatistics,
  calculateGeneralStatistics,
  compareProject,
  editProject,
  emptyProject,
  IProtocolItem,
  IReading,
  ObservationModeEnum,
  prepareProjectChronicle,
  projectAfter,
  projectAgreement,
  projectClock,
  projectConditional,
  projectDuplicates,
  projectInterruptions,
  projectRows,
  projectTables,
  ProtocolItemActionEnum as A,
  ProtocolItemTypeEnum as T,
  readProjectFile,
  ReadingTypeEnum as R,
  reconcileProject,
  scopeReadingsForStatistics,
  writeProjectFile,
} from '../index';

const cat = (name: string, names: string[], action = A.Continuous): IProtocolItem => ({
  id: name,
  name,
  type: T.Category,
  action,
  children: names.map((label) => ({
    id: label,
    name: label,
    type: T.Observable,
    graphPreferences: { color: '#bb2200' },
  })),
});
const activity = cat('Activité', ['A', 'B', 'C']);
const epoch = Date.parse('2026-01-01T22:59:59Z');
const mark = (s: number, name: string, type = R.DATA): IReading => ({
  name,
  dateTime: new Date(epoch + s * 1000),
  type,
});
const start = (s = 0) => mark(s, '', R.START),
  stop = (s = 10) => mark(s, '', R.STOP);
const source = (id: number, items = [activity], rows = [start(), mark(0, 'A'), stop()]) =>
  prepareProjectChronicle({ id, name: '=X' + id, items, meta: { timeZone: 'Europe/Paris' } }, rows);
const project = (sources: ReturnType<typeof source>[]) =>
  editProject(emptyProject('Projet'), sources, { add: sources.map((o) => o.id) });
const groups = {
  criteria: [
    {
      id: 'm',
      name: 'Moment',
      values: [
        { id: 'x', name: 'Avant' },
        { id: 'y', name: 'Après' },
      ],
    },
  ],
  groupBy: 'm',
  assignments: [
    { observationId: 1, values: { m: 'x' } },
    { observationId: 2, values: { m: 'y' } },
  ],
};

it('uses exactly the single-chronicle figures with pauses, gaps, ties and explicit ends', () => {
  const state = cat('Action', ['A', 'B', 'Fin']);
  required(state.children)[2].meta = { role: 'stateEnd' };
  const items = [state, cat('Appel', ['X', 'Y'], A.Discrete)];
  const rows = [
    start(),
    mark(0, 'A'),
    mark(1, '', R.PAUSE_START),
    mark(2, 'X'),
    mark(3, '', R.PAUSE_END),
    mark(3, 'B'),
    mark(3, 'Fin'),
    mark(4, 'A'),
    mark(4, 'B'),
    stop(5),
    start(12),
    mark(14, 'A'),
    mark(17, 'X'),
    stop(17),
  ];
  for (const readings of [rows, rows.slice(0, -1)])
    for (const includePauses of [false, true])
      for (const includeSessionGaps of [false, true]) {
        const sources = [source(1, items, readings)];
        const p = project(sources);
        const [row] = analyzeProject(
          { ...p, settings: { includePauses, includeSessionGaps } },
          sources,
        ).rows;
        const { scopedReadings, observationStart, observationEnd } =
          scopeReadingsForStatistics(readings);
        const general = calculateGeneralStatistics(scopedReadings, items, includePauses, {
          includeSessionGaps,
        });
        expect(row.duration).toBe(general.observationDuration);
        expect(row.source.totalReadings).toBe(general.totalReadings);
        expect(row.status).toBe(readings === rows ? 'ready' : 'unfinished');
        for (const c of items) {
          const stats = calculateCategoryStatistics(
            c,
            scopedReadings,
            required(observationStart),
            required(observationEnd),
            includePauses,
            { includeSessionGaps },
          );
          for (const obs of stats.observables) {
            const m = row.metrics[required(new Map(row.bindings).get(obs.observableId))];
            expect(m.onDuration).toBe(obs.onDuration);
            expect(m.onCount).toBe(obs.onCount);
            expect(m.onPercentage).toBe(obs.onPercentage);
            expect(m.perHour).toBe(obs.onCount / (general.observationDuration / 3600000));
          }
        }
      }
});

it('keeps stable matches across renames and splits, never across natures', () => {
  const second = cat('  ACTIVITÉ ', ['a', 'b', 'D']);
  const sources = [source(1), source(2, [second]), source(3, [cat('Activité', ['A'], A.Discrete)])];
  const p = project(sources);
  const old = reconcileProject(p, sources);
  expect(old.categories).toHaveLength(2);
  expect(old.pending.map((x) => x.name)).toEqual(['C', 'D']);
  const [a, b, c, d] = old.categories[0].codes;
  expect(new Set([a, b, c, d].map((n) => n.color)).size).toBe(4);
  required(second.children)[0].name = 'Autre sens';
  required(second.children).push({ id: 'extra', name: 'E', type: T.Observable });
  const changed = [sources[0], source(2, [second]), sources[2]];
  const q = editProject(p, changed, { split: { key: a.key, observationIds: [2] } });
  const split = reconcileProject(q, changed);
  const separate = required(split.nodes.find((n) => n.name === 'Autre sens'));
  expect(separate.link).toBe('apart');
  expect(split.pending.some((n) => n.name === 'E')).toBe(true);
  const joined = editProject(q, changed, { link: { from: separate.key, to: a.key } });
  expect(reconcileProject(joined, changed).categories[0].codes[0].ids).toEqual([1, 2]);
  expect(() => editProject(joined, changed, { link: { from: a.key, to: separate.key } })).toThrow();
  expect(() =>
    editProject(p, sources, { link: { from: old.categories[0].key, to: old.categories[1].key } }),
  ).toThrow();
  const linked = editProject(p, sources, { link: { from: d.key, to: c.key } });
  expect(reconcileProject(linked, sources).pending).toHaveLength(0);
  const removed = editProject(linked, sources, { remove: [1] });
  expect(removed.links).toEqual({});
});

it('merges and undoes categories and their homonyms', () => {
  const sources = [source(1), source(2, [cat('Tâche', ['A', 'Z'])])];
  const p = project(sources);
  const [a, b] = reconcileProject(p, sources).categories;
  const merged = editProject(p, sources, { link: { from: b.key, to: a.key } });
  const cats = reconcileProject(merged, sources).categories;
  expect(cats).toHaveLength(1);
  expect(cats[0].codes[0].ids).toEqual([1, 2]);
  const undone = editProject(merged, sources, { link: { from: b.key, to: null } });
  expect(reconcileProject(undone, sources).categories).toHaveLength(2);
});

it('never fills an absent observable, averages chronicles, keeps unset and private profiles apart', () => {
  const sources = [
    source(1),
    source(2, [cat('Activité', ['A', 'D'])]),
    source(3, [activity], [start(), mark(0, 'B'), stop(1000)]),
    source(4),
  ];
  const p = editProject(project(sources), sources, {
    ...groups,
    assignments: [...groups.assignments, { observationId: 3, values: { m: 'x' } }],
  });
  const prepared = projectRows(p, sources);
  const a = compareProject(prepared);
  expect(a.unset.map((o) => o.observationId)).toEqual([4]);
  expect(a.biggest.map((l) => l.gap)).toEqual([50]);
  expect(a.own).toHaveLength(3);
  expect(a.own[0].shares[0].mean).toBe(50);
  expect(a.own[1].shares[0].mean).toBe(0);
  expect(compareProject(prepared, null).lines[1].shares[0].n).toBe(3);
  expect(projectTables(a).chronicles[0]).toMatchObject({
    chronicle: "'=X1",
    onPercentage: 100,
    onCount: 1,
  });
  const disjoint = [source(1), source(2, [cat('Posture', ['Debout'])])];
  expect(
    analyzeProject(editProject(project(disjoint), disjoint, groups), disjoint).biggest,
  ).toEqual([]);
});

it('computes interruptions, transitions and a conditional distribution by hand', () => {
  const sources = [
    source(
      1,
      [activity, cat('Posture', ['X', 'Y'])],
      [
        start(),
        mark(0, 'A'),
        mark(0, 'X'),
        mark(2, 'B'),
        mark(4, 'A'),
        mark(5, 'Y'),
        mark(6, 'B'),
        mark(306, 'A'),
        mark(310, 'B'),
        mark(611, 'A'),
        mark(612, 'C'),
        stop(613),
      ],
    ),
  ];
  const a = analyzeProject(project(sources), sources);
  const [c, d] = a.protocol.categories;
  const [x, y] = c.codes;
  const cuts = projectInterruptions(a, c.key, y.key, [x.key]);
  expect(cuts.details[0]).toMatchObject({ lost: 1, back: 151000, longest: 4000 });
  expect(cuts.rate[0].mean).toBeCloseTo((3 * 3600) / 613);
  expect(projectAfter(a, c.key, x.key)[0].groups[0].mean).toBe(0.75);
  expect(projectConditional(a, c.key, d.codes[0].key)[0].groups[0].mean).toBe(60);
});

it('compares seconds symmetrically, omits undefined kappa and ignores second codings in groups', () => {
  const sources = [
    source(1, [activity], [start(), mark(0, 'A'), mark(5, 'B'), stop()]),
    source(2, [activity], [start(), mark(0, 'A'), mark(6, 'B'), stop()]),
  ];
  const p = editProject(project(sources), sources, {
    assignments: [{ observationId: 2, secondOf: 1 }],
  });
  const a = analyzeProject(p, sources);
  const key = a.protocol.categories[0].key;
  expect(a.groups[0].items).toHaveLength(1);
  expect(projectAgreement(a, key, 2)).toMatchObject({
    po: 0.9,
    k: 0.8,
    n: 10,
    top: [{ duration: 1, count: 1 }],
  });
  expect(projectAgreement(a, key, 2, 1)).toMatchObject({ po: 1, k: 1 });
  expect(projectAgreement(analyzeProject(p, [source(1), source(2)]), key, 2)?.k).toBeNull();
  expect(editProject(p, sources, { remove: [1] }).members[0].secondOf).toBeNull();
});

it('handles local midnight, elapsed recordings, empty and converted chronicles and possible double counts', () => {
  const s = source(1);
  expect(projectClock(s, 86402000)).toBe(172801000);
  const o = { id: 2, name: 'Chronique', items: [activity] };
  expect(
    projectClock(
      prepareProjectChronicle({ ...o, mode: ObservationModeEnum.Chronometer }, [start()]),
    ),
  ).toBeNull();
  expect(source(2, [activity], []).status).toBe('empty');
  const converted = prepareProjectChronicle(
    { ...o, meta: { entryMode: 'manual', chronicleType: 'parcours' } },
    [],
  );
  expect(() => project([converted])).toThrow('PROJECT_PARCOURS');
  const merged = source(
    2,
    [activity],
    [start(), mark(0, 'A'), stop(), start(20), mark(21, 'B'), stop(30)],
  );
  const p = project([s, merged]);
  expect(projectDuplicates(p, [s, merged])).toEqual([{ sourceId: 1, mergedId: 2 }]);
  expect(analyzeProject(p, [s, converted]).rows[1].status).toBe('parcours');
});

it('checks portable references, nested input, dates, version and unexpected fields', () => {
  const s = source(123);
  const date = new Date(epoch).toISOString();
  const file = writeProjectFile(
    project([s]),
    [s],
    [
      {
        version: '1.0.0',
        exportedAt: date,
        observation: { name: s.name, createdAt: date, updatedAt: date },
        protocol: {
          name: 'Étude',
          items: [
            {
              type: 'category',
              name: 'Activité',
              children: ['A', 'B', 'C'].map((name) => ({ type: 'observable', name })),
            },
          ],
        },
      },
    ],
  );
  expect(file).not.toContain('observationId');
  expect(readProjectFile(file).project.members[0].bindings[0][1]).toBe('Activité');
  for (const change of [
    file.replace('"version":1', '"version":2'),
    file.replace('2026-01', '2026-13'),
    file.replace('Activité', 'État'),
    file.replace('"format"', '"__proto__":{},"format"'),
    file.replace('"observation":', '"id":123,"observation":'),
  ]) {
    expect(() => readProjectFile(change)).toThrow('PROJECT_FILE_INVALID');
  }
});

it('rejects malformed edits, clears deleted criteria and keeps missing denominators out of comparisons', () => {
  const sources = [source(1, [activity], [start(), mark(0, 'A'), stop(0)]), source(2)];
  const p = editProject(project(sources), sources, groups);
  const view = analyzeProject(p, sources);
  expect(view.lines[0].rates[0].mean).toBeNull();
  expect(view.lines[0].shares[0].mean).toBeNull();
  expect(view.biggest).toEqual([]);
  const cleared = editProject(p, sources, { criteria: [] });
  expect(cleared.groupBy).toBeNull();
  expect(cleared.members.map((m) => m.values)).toEqual([{}, {}]);
  for (const edit of [
    { criteria: [null] },
    { display: [] },
    { add: [0] },
    { assignments: [{ observationId: 2, values: { m: 'z' } }] },
  ]) {
    expect(() => editProject(p, sources, edit as never)).toThrow('PROJECT_INVALID');
  }
});

it('preserves fine-code counts and durations, local links, colors and second codings in a portable file', () => {
  const sources = [
    source(20, [cat('Action', ['ABC'])], [start(), mark(0, 'ABC'), stop()]),
    source(25, [cat('Action', ['A', 'B'])], [start(), mark(0, 'A'), mark(5, 'B'), stop()]),
  ];
  let p = project(sources);
  const [whole, a, b] = reconcileProject(p, sources).categories[0].codes;
  for (const n of [a, b]) p = editProject(p, sources, { link: { from: n.key, to: whole.key } });
  p = editProject(p, sources, {
    assignments: [{ observationId: 25, secondOf: 20 }],
    display: { ...p.display, colors: { [whole.key]: '#456789' } },
  });
  const v = analyzeProject(p, sources);
  expect(v.rows[1].metrics[whole.key]).toMatchObject({
    onCount: 2,
    onPercentage: 100,
    onDuration: 10000,
  });
  expect(projectAgreement(v, v.protocol.categories[0].key, 25)?.po).toBe(1);
  const date = new Date(epoch).toISOString();
  const file = readProjectFile(
    writeProjectFile(
      p,
      sources,
      sources.map((s) => ({
        version: '1.0.0',
        exportedAt: date,
        observation: { name: s.name, createdAt: date, updatedAt: date },
        protocol: {
          name: 'Étude',
          items: [
            {
              type: 'category',
              name: 'Action',
              children: required(s.items[0].children).map((x) => ({
                name: x.name,
                type: 'observable',
              })),
            },
          ],
        },
      })),
    ),
  );
  expect(file.project.members[1].secondOf).toBe(0);
  expect(file.project.links).toEqual(p.links);
  expect(file.project.display).toEqual(p.display);
});

it('keeps independent timelines when adding both sides of an existing category match', () => {
  const sources = [source(1), source(2, [cat('Task', ['X'])])];
  const p = project(sources);
  const [a, b] = reconcileProject(p, sources).categories;
  const merged = editProject(p, sources, { link: { from: b.key, to: a.key } });
  sources.push(
    source(3, [activity, cat('Task', ['X'])], [start(), mark(0, 'A'), mark(0, 'X'), stop()]),
  );
  const added = editProject(merged, sources, { add: [3] });
  const result = analyzeProject(added, sources);
  expect(result.protocol.categories.map((c) => c.ids)).toEqual([[1, 3, 2], [3]]);
  expect(Object.values(result.rows[2].segments).map((s) => s[0].end)).toEqual([10000, 10000]);
  expect(editProject(added, sources, {})).toEqual(added);
});

it('keeps a full project editable after a desktop restore without accepting extra additions', () => {
  const sources = Array.from({ length: 302 }, (_, i) => source(i + 1, [], []));
  const p = project(sources.slice(0, 300));
  p.members.push({ observationId: 301, secondOf: null, bindings: [], values: {} });
  expect(editProject(p, sources, {}).members).toHaveLength(301);
  expect(() => editProject(p, sources, { add: [302] })).toThrow();
  expect(editProject(p, sources, { remove: [1] }).members).toHaveLength(300);
});

it('keeps values by id across renames and excludes unfinished manual and video sessions', () => {
  const readings = [start(), mark(0, 'A')];
  const manual = prepareProjectChronicle(
    { id: 3, name: 'Saisie', items: [activity], meta: { entryMode: 'manual', endRequired: true } },
    readings,
  );
  const video = prepareProjectChronicle(
    { id: 4, name: 'Vidéo', items: [activity], videoPath: 'session.mp4' },
    readings,
  );
  const sources = [source(1), source(2), manual, video];
  const p = editProject(project(sources), sources, groups);
  const renamed = editProject(p, sources, {
    criteria: [{ id: 'm', name: 'Lieu', values: [{ id: 'x', name: 'Ici' }] }],
  });
  const a = analyzeProject(renamed, sources);
  expect(a.groups.map((g) => g.name)).toEqual(['Ici']);
  expect(a.rows.map((r) => r.status)).toEqual(['ready', 'unset', 'unfinished', 'unfinished']);
  expect(a.rows[1].values).toEqual({});
  expect(a.general[0].count).toBe(1);
  expect(projectClock(video)).toBeNull();
  expect(p.members[1].values).toEqual({ m: 'y' });
});

it('matches normalized spaces but keeps accents, honors the first available color and forgets deleted items', () => {
  const left = cat('  À   table', ['Entrée', 'Entree']);
  const right = cat('à table', ['Entrée', 'Suite']);
  const [one, two] = required(left.children);
  delete one.graphPreferences;
  two.graphPreferences = { color: '#123456' };
  required(right.children)[0].graphPreferences = { color: '#aBC' };
  const sources = [source(1, [left]), source(2, [right])];
  const p = project(sources);
  const before = reconcileProject(p, sources);
  expect(before.categories).toHaveLength(1);
  const [common, extra] = before.categories[0].codes;
  expect(common).toMatchObject({ ids: [1, 2], color: '#aabbcc' });
  expect(extra).toMatchObject({ ids: [1], color: '#123456' });
  const separate = editProject(p, sources, { link: { from: extra.key, to: 'apart' } });
  expect(reconcileProject(separate, sources).pending.map((n) => n.name)).toEqual(['Suite']);
  left.children = [one];
  const after = reconcileProject(separate, [source(1, [left]), sources[1]]);
  expect(after.data.links).toEqual({});
  expect(after.categories[0].codes.map((n) => n.name)).toEqual(['Entrée', 'Suite']);
});
