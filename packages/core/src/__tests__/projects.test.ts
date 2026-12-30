import { required } from '../projects/model';
import { colorDistance } from '../projects/colors';
import {
  analyzeProject,
  bindProjectFile,
  calculateCategoryStatistics,
  calculateGeneralStatistics,
  compareProject,
  editProject,
  emptyProject,
  IProtocolItem,
  IReading,
  ObservationModeEnum,
  PROJECT_WEB_MAX_READINGS,
  prepareProjectChronicle,
  ProjectError,
  projectAfter,
  projectAgreement,
  projectClock,
  projectConditional,
  projectDuplicateGroups,
  projectDuplicates,
  projectErrorMessage,
  projectFileMaxBytes,
  projectMessages,
  projectOverlap,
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

it('retains existing fine-to-broad matches through a category match', () => {
  const sources = [
    source(1, [cat('Action', ['Lire'])], [start(), mark(0, 'Lire'), stop()]),
    source(2, [cat('Tâche', ['Lire', 'L1'])], [start(), mark(0, 'L1'), stop()]),
  ];
  const p = project(sources);
  const [action, task] = reconcileProject(p, sources).categories;
  const [whole, part] = task.codes;
  const linked = editProject(p, sources, { link: { from: part.key, to: whole.key } });
  const merged = editProject(linked, sources, { link: { from: task.key, to: action.key } });
  const result = analyzeProject(merged, sources);
  expect(result.lines).toHaveLength(1);
  expect(result.lines[0].shares[0].mean).toBe(100);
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
  expect(a.shared.flatMap((l) => l.gap ?? [])).toEqual([50]);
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
  expect(analyzeProject(editProject(project(disjoint), disjoint, groups), disjoint).shared).toEqual(
    [],
  );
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
  expect(projectDuplicates(p, [s, merged])).toEqual([{ sourceId: 1, mergedId: 2, kind: 'inside' }]);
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
  expect(view.shared.flatMap((l) => l.gap ?? [])).toEqual([]);
  const cleared = editProject(p, sources, { criteria: [] });
  expect(cleared.groupBy).toBeNull();
  expect(cleared.members.map((m) => m.values)).toEqual([{}, {}]);
  for (const edit of [
    { criteria: [null] },
    { display: [] },
    { display: { ...p.display, friezeHeight: 5 } },
    {
      display: {
        ...p.display,
        categories: {
          [view.protocol.categories[0].key]: { visible: true, mode: 'frieze', imposed: false },
        },
      },
    },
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
    display: {
      ...p.display,
      friezeHeight: 30,
      colors: { [whole.key]: '#456789' },
      categories: { [whole.category as string]: { visible: true, mode: 'frieze', imposed: true } },
    },
  });
  const v = analyzeProject(p, sources);
  expect(v.rows[1].metrics[whole.key]).toMatchObject({
    onCount: 1,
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
  expect(file.project).not.toHaveProperty('separate');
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
    {
      id: 4,
      name: 'Vidéo',
      items: [activity],
      mode: ObservationModeEnum.Chronometer,
      videoPath: 'session.mp4',
    },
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
  expect(after.nodes.map((n) => n.name)).not.toContain('Entree');
  expect(after.data.members[0].dormant).toEqual([[required(two).id, extra.key]]);
  expect(after.data.links).toEqual({ [extra.key]: 'apart' });
  expect(after.categories[0].codes.map((n) => n.name)).toEqual(['Entrée', 'Suite']);
  const gone = editProject(separate, [source(1, [left]), sources[1]], { remove: [1] });
  expect(gone.links).toEqual({});
});

const named = (name: string, labels: string[], action = A.Continuous): IProtocolItem => ({
  id: name,
  name,
  type: T.Category,
  action,
  children: labels.map((label) => ({ id: 'id-' + label, name: label, type: T.Observable })),
});
const own = (r: ReturnType<typeof reconcileProject>) =>
  r.nodes
    .filter((n) => n.category)
    .every((n) => new Set(n.sources.map((x) => x.observationId)).size === n.sources.length);

describe('observables of one chronicle', () => {
  const rows = [start(), mark(0, 'Déchiffrer'), mark(5, 'Lire'), stop()];
  const renamed = () => {
    const first = named('Act', ['Lire', 'Saisir']);
    const sources = [source(1, [first]), source(2, [named('Act', ['Lire', 'Saisir'])])];
    const p = project(sources);
    required(first.children)[0].name = 'Déchiffrer';
    required(first.children).push({ id: 'new', name: 'Lire', type: T.Observable });
    return { p, sources: [source(1, [first], rows), sources[1]] };
  };

  it('are never merged after a rename and a new observable with the old name', () => {
    const { p, sources } = renamed();
    const r = reconcileProject(p, sources);
    expect(own(r)).toBe(true);
    expect(r.pending.map((n) => n.name)).toEqual(['Lire']);
    const metrics = Object.values(analyzeProject(p, sources).rows[0].metrics);
    expect(metrics.map((m) => m.onPercentage).sort()).toEqual([0, 50, 50]);
  });

  it('are separated again in an already saved project', () => {
    const { p, sources } = renamed();
    const key = required(p.members[0].bindings.find(([id]) => id === 'id-Lire'))[1];
    const damaged = {
      ...p,
      members: p.members.map((m, i) =>
        i === 0 ? { ...m, bindings: [...m.bindings, ['new', key] as [string, string]] } : m,
      ),
    };
    const fixed = reconcileProject(damaged, sources);
    expect(own(fixed)).toBe(true);
    expect(fixed.data.members[0].bindings.find(([id]) => id === 'new')?.[1]).not.toBe(key);
    expect(reconcileProject(fixed.data, sources).data).toEqual(fixed.data);
  });

  it('stay apart when only the case differs, in the project and in its file', () => {
    const sources = [
      source(1, [named('Act', ['Lire', 'lire'])]),
      source(2, [named('Act', ['Lire'])]),
    ];
    const p = project(sources);
    const r = reconcileProject(p, sources);
    expect(own(r)).toBe(true);
    expect(r.pending.map((n) => n.name)).toEqual(['lire']);
    const portable = sources.map((x) => ({
      version: '1.0.0',
      exportedAt: new Date(epoch).toISOString(),
      observation: {
        name: x.name,
        createdAt: new Date(epoch).toISOString(),
        updatedAt: new Date(epoch).toISOString(),
      },
      protocol: {
        name: 'P',
        items: x.items.map((c) => ({
          type: 'category',
          name: c.name,
          children: required(c.children).map((o) => ({ type: 'observable', name: o.name })),
        })),
      },
    }));
    const file = readProjectFile(writeProjectFile(p, sources, portable));
    const bound = bindProjectFile(
      file,
      sources.map((x) => ({ ...x })),
    );
    expect(bound.members.map((m) => m.bindings)).toEqual(p.members.map((m) => m.bindings));
  });
});

it('divides a conditional share by the time the condition holds', () => {
  const state = cat('Action', ['Lire', 'Saisir', 'Fin']);
  required(state.children)[2].meta = { role: 'stateEnd' };
  const sources = [
    source(
      1,
      [state, cat('Lieu', ['Bureau', 'Accueil'])],
      [start(), mark(0, 'Bureau'), mark(0, 'Lire'), mark(15, 'Fin'), mark(50, 'Saisir'), stop(60)],
    ),
  ];
  const a = analyzeProject(project(sources), sources);
  const [action, place] = a.protocol.categories;
  const [read, enter] = action.codes;
  const result = projectConditional(a, action.key, place.codes[0].key);
  expect(result.find((l) => l.code === read.key)?.groups[0].mean).toBe(25);
  expect(result.find((l) => l.code === enter.key)?.groups[0].mean).toBeCloseTo(100 / 6);
});

it('counts a finer coding joined into one period once, and a repeated observable twice', () => {
  const sources = [
    source(1, [cat('Action', ['ABC'])], [start(), mark(0, 'ABC'), stop()]),
    source(2, [cat('Action', ['A', 'B'])], [start(), mark(0, 'A'), mark(5, 'B'), stop()]),
    source(3, [cat('Action', ['A', 'B'])], [start(), mark(0, 'A'), mark(5, 'A'), stop()]),
  ];
  let p = project(sources);
  const [whole, a, b] = reconcileProject(p, sources).categories[0].codes;
  for (const n of [a, b]) p = editProject(p, sources, { link: { from: n.key, to: whole.key } });
  const v = analyzeProject(p, sources);
  expect(v.rows[1].metrics[whole.key].onCount).toBe(1);
  expect(v.rows[1].segments[v.protocol.categories[0].key]).toHaveLength(1);
  const stats = calculateCategoryStatistics(
    sources[2].items[0],
    scopeReadingsForStatistics([start(), mark(0, 'A'), mark(5, 'A'), stop()]).scopedReadings,
    new Date(epoch),
    new Date(epoch + 10000),
    true,
    { includeSessionGaps: true },
  );
  const times = stats.observables.find((o) => o.observableName === 'A');
  expect(v.rows[2].metrics[whole.key].onCount).toBe(times?.onCount);
});

describe('project files', () => {
  const date = new Date(epoch).toISOString();
  const chronicle = (name: string, items: unknown[]) => ({
    version: '1.0.0',
    exportedAt: date,
    observation: { name, createdAt: date, updatedAt: date },
    protocol: { name: 'P', items },
    readings: [],
  });
  const item = (name: string, labels: string[], extra = {}) => ({
    type: 'category',
    name,
    ...extra,
    children: labels.map((l) => ({ type: 'observable', name: l, ...extra })),
  });
  const trip = (specs: { name: string; labels: string[]; extra?: object }[]) => {
    const items = specs.map(({ name, labels, extra }) => item(name, labels, extra));
    const raw = chronicle('Chronique', items);
    const flat: IProtocolItem[] = specs.map((c, i) => ({
      id: 'c' + i,
      name: c.name,
      type: T.Category,
      action: A.Continuous,
      children: c.labels.map((x, j) => ({
        id: 'c' + i + 'o' + j,
        name: x,
        type: T.Observable,
        graphPreferences: (c.extra as IProtocolItem | undefined)?.graphPreferences,
      })),
    }));
    const src = prepareProjectChronicle({ id: 1, name: 'Chronique', items: flat }, []);
    const text = writeProjectFile(project([src]), [src], [raw] as never);
    expect(bindProjectFile(readProjectFile(text), [src]).members).toHaveLength(1);
  };

  it('round-trip what the ordinary import accepts', () => {
    trip([
      { name: 'Activité', labels: ['Autre', 'Lire'] },
      { name: 'Lieu', labels: ['Autre'] },
    ]);
    trip([{ name: 'Activité', labels: ['Même', 'Même'] }]);
    trip([{ name: 'Activité', labels: ['', 'B'] }]);
    trip([{ name: 'Activité', labels: ['A'], extra: { order: null } }]);
    trip([
      {
        name: 'Activité',
        labels: ['A'],
        extra: { graphPreferences: { color: 'rgba(1,2,3,0.5)' } },
      },
    ]);
  });

  it('name the chronicle that cannot be exported', () => {
    const src = source(1);
    const bad = { ...chronicle('Chronique fautive', []), exportedAt: 'demain' };
    let error: unknown;
    try {
      writeProjectFile(project([src]), [{ ...src, name: 'Chronique fautive' }], [bad] as never);
    } catch (e) {
      error = e;
    }
    expect(error).toBeInstanceOf(ProjectError);
    expect(error).toMatchObject({
      code: 'PROJECT_EXPORT_CHRONICLE',
      chronicle: 'Chronique fautive',
    });
    expect(projectErrorMessage(error as ProjectError, 'fr')).toContain('Chronique fautive');
  });

  it('expose their limits and messages', () => {
    expect(projectFileMaxBytes(true)).toBe(25 * 1024 * 1024);
    expect(projectFileMaxBytes(false)).toBe(100 * 1024 * 1024);
    expect(PROJECT_WEB_MAX_READINGS).toBe(300000);
    expect(projectMessages.fr.PROJECT_OWN).toContain('sans les comparer');
    expect(projectMessages.en.PROJECT_OWN).toContain('without comparing');
  });
});

describe('agreement between two codings', () => {
  const chrono = (id: number, rows: IReading[]) =>
    prepareProjectChronicle(
      { id, name: 'C' + id, items: [activity], mode: ObservationModeEnum.Chronometer },
      rows,
    );
  const agree = (sources: ReturnType<typeof source>[]) => {
    const p = editProject(project(sources), sources, {
      assignments: [{ observationId: 2, secondOf: 1 }],
    });
    const a = analyzeProject(p, sources);
    return required(projectAgreement(a, a.protocol.categories[0].key, 2, 1));
  };

  it('aligns on the real time when both chronicles have one', () => {
    const first = source(
      1,
      [activity],
      [start(), mark(0, 'A'), mark(70, 'B'), mark(90, 'A'), stop(100)],
    );
    const late = source(
      2,
      [activity],
      [start(60), mark(60, 'A'), mark(70, 'B'), mark(90, 'A'), stop(100)],
    );
    expect(agree([first, late])).toMatchObject({
      alignment: 'clock',
      po: 1,
      codedByBothMs: 40000,
      observedMs: 100000,
    });
  });

  it('keeps the clock on calendar recordings with an inactive video path', () => {
    const first = source(1);
    for (const mode of [ObservationModeEnum.Calendar, null, undefined]) {
      const late = prepareProjectChronicle(
        {
          id: 2,
          name: 'Saisie importée',
          items: [activity],
          mode,
          videoPath: 'ancienne.mp4',
          meta: { entryMode: 'manual', timeZone: 'Europe/Paris' },
        },
        [start(3), mark(3, 'A'), stop(10)],
      );
      expect(projectClock(late)).toBe(2000);
      expect(agree([first, late])).toMatchObject({ alignment: 'clock', codedByBothMs: 7000 });
    }
  });

  it('keeps elapsed time for a stopwatch and reports how much both coded', () => {
    const first = chrono(1, [start(), mark(0, 'A'), mark(50, 'B'), stop(100)]);
    const short = chrono(2, [start(), mark(0, 'A'), mark(50, 'B'), stop(70)]);
    expect(agree([first, short])).toMatchObject({
      alignment: 'elapsed',
      codedByBothMs: 70000,
      observedMs: 100000,
    });
  });
});

it('compares the counted time of a return and keeps a never-recorded longest run at zero', () => {
  const items = [cat('Act', ['Saisir', 'Répondre'])];
  const rows = [
    start(),
    mark(0, 'Saisir'),
    mark(100, 'Répondre'),
    mark(120, '', R.PAUSE_START),
    mark(720, '', R.PAUSE_END),
    mark(760, 'Saisir'),
    stop(800),
  ];
  const sources = [source(1, items, rows)];
  const p = {
    ...project(sources),
    settings: { includePauses: false, includeSessionGaps: false },
  };
  const a = analyzeProject(p, sources);
  const [save, reply] = a.protocol.categories[0].codes;
  const cut = projectInterruptions(a, a.protocol.categories[0].key, reply.key, [save.key]);
  expect(cut.details[0]).toMatchObject({ lost: 0, back: 60000 });
  const quiet = [source(1, [activity], [start(), mark(0, 'C'), stop()])];
  const q = analyzeProject(project(quiet), quiet);
  const [x, y] = q.protocol.categories[0].codes;
  const none = projectInterruptions(q, q.protocol.categories[0].key, y.key, [x.key]);
  expect(none.details[0].longest).toBe(0);
  expect(none.longest[0].mean).toBe(0);
});

describe('protocol memory', () => {
  const link = () => {
    const sources = [source(1, [named('Act', ['Lire'])]), source(2, [named('Act', ['L1', 'L2'])])];
    let p = project(sources);
    const r = reconcileProject(p, sources);
    const to = required(r.nodes.find((n) => n.name === 'Lire')).key;
    for (const n of ['L1', 'L2'])
      p = editProject(p, sources, {
        link: { from: required(r.nodes.find((x) => x.name === n)).key, to },
      });
    return { p, sources };
  };

  it('keeps the decisions of a chronicle converted to a Parcours and back', () => {
    const { p, sources } = link();
    const away = editProject(p, [sources[0], { ...sources[1], parcours: true }], {});
    expect(away.members[1].bindings).toEqual([]);
    const back = editProject(away, sources, {});
    expect(back.links).toEqual(p.links);
    expect(back.members[1].bindings).toEqual(p.members[1].bindings);
    expect(back.members[1].dormant).toBeUndefined();
  });

  it('suspends incoming links when their target becomes a Parcours and restores them on return', () => {
    const { p, sources } = link();
    const converted = prepareProjectChronicle(
      { ...sources[0], meta: { entryMode: 'manual', chronicleType: 'parcours' } },
      [],
    );
    const remaining = source(2, sources[1].items, [start(), mark(0, 'L1'), mark(5, 'L2'), stop()]);
    const away = editProject(p, [converted, remaining], {});
    const result = analyzeProject(away, [converted, remaining]);
    expect(result.protocol.categories[0].codes.map((c) => c.name)).toEqual(['L1', 'L2']);
    expect(result.lines.map((l) => l.shares[0].mean)).toEqual([50, 50]);
    const back = editProject(away, [sources[0], remaining], {});
    expect(back.links).toEqual(p.links);
    const restored = analyzeProject(back, [sources[0], remaining]);
    expect(restored.protocol.categories[0].codes.map((c) => c.name)).toEqual(['Lire']);
    expect(restored.rows[1].metrics[restored.lines[0].code].onPercentage).toBe(100);
  });

  it('still computes a shared observable when the one it counted with is absent', () => {
    const first = source(1, [named('Act', ['Lire', 'L1'])]);
    const second = source(2, [named('Act', ['L1'])], [start(), mark(0, 'L1'), stop()]);
    const sources = [first, second];
    const p = project(sources);
    const [whole, part] = reconcileProject(p, sources).categories[0].codes;
    const linked = editProject(p, sources, { link: { from: part.key, to: whole.key } });
    const remaining = [source(1, [], []), second];
    const away = editProject(linked, remaining, {});
    const result = analyzeProject(away, remaining);
    expect(result.rows[1].metrics[part.key].onDuration).toBe(10000);
    expect(editProject(away, sources, {}).links).toEqual(linked.links);
  });

  it('lets a new match override an unavailable target', () => {
    const { p, sources } = link();
    const remaining = [source(1, [], []), sources[1]];
    const away = editProject(p, remaining, {});
    const [one, two] = reconcileProject(away, remaining).categories[0].codes;
    const paired = editProject(away, remaining, { link: { from: two.key, to: one.key } });
    expect(paired.links).toEqual({ [two.key]: one.key });
    expect(editProject(paired, sources, {}).links).toEqual(paired.links);
  });

  it('keeps the decision about an observable removed for a while', () => {
    const { p, sources } = link();
    const fewer = source(2, [named('Act', ['L1'])]);
    const away = editProject(p, [sources[0], fewer], {});
    expect(reconcileProject(away, [sources[0], fewer]).nodes.map((n) => n.name)).not.toContain(
      'L2',
    );
    const back = editProject(away, sources, {});
    expect(back.links).toEqual(p.links);
    expect(back.members[1].bindings).toEqual(p.members[1].bindings);
  });

  it('does not export what is dormant', () => {
    const { p, sources } = link();
    const fewer = source(2, [named('Act', ['L1'])]);
    const away = editProject(p, [sources[0], fewer], {});
    const portable = [sources[0], fewer].map((x) => ({
      version: '1.0.0',
      exportedAt: new Date(epoch).toISOString(),
      observation: {
        name: x.name,
        createdAt: new Date(epoch).toISOString(),
        updatedAt: new Date(epoch).toISOString(),
      },
      protocol: {
        name: 'P',
        items: x.items.map((c) => ({
          type: 'category',
          name: c.name,
          children: required(c.children).map((o) => ({ type: 'observable', name: o.name })),
        })),
      },
    }));
    const file = readProjectFile(writeProjectFile(away, [sources[0], fewer], portable));
    expect(Object.keys(file.project.links)).toHaveLength(1);
    expect(file.project.members.every((m) => !('dormant' in m))).toBe(true);
  });
});

describe('duplicates', () => {
  it('flags an exact copy once and ignores a short stopwatch session', () => {
    const one = source(1);
    const copy = { ...one, id: 2 };
    expect(projectDuplicates(project([one, copy]), [one, copy])).toEqual([
      { sourceId: 1, mergedId: 2, kind: 'same' },
    ]);
    const watch = (id: number, rows: IReading[]) =>
      prepareProjectChronicle(
        { id, name: 'C' + id, items: [activity], mode: ObservationModeEnum.Chronometer },
        rows,
      );
    const short = watch(1, [start(), mark(2, 'A'), stop(9)]);
    const long = watch(2, [start(), mark(1, 'B'), mark(2, 'A'), mark(4, 'C'), stop(50)]);
    expect(projectDuplicates(project([short, long]), [short, long])).toEqual([]);
    const third = watch(3, [start(), mark(1, 'B'), mark(2, 'A'), mark(4, 'C'), stop(9)]);
    expect(projectDuplicates(project([third, long]), [third, long])).toEqual([
      { sourceId: 2, mergedId: 3, kind: 'same' },
    ]);
  });

  it('asks one question per set of chronicles, whatever links them', () => {
    const rows = [start(), mark(0, 'A'), mark(2, 'B'), stop(9)];
    const other = [start(20), mark(21, 'C'), stop(30)];
    const copies = [1, 2, 3].map((id) => source(id, undefined, rows));
    const merged = source(4, undefined, [...rows, ...other]);
    const apart = [5, 6].map((id) =>
      source(id, undefined, [start(60), mark(61, 'A'), stop(69 + id)]),
    );
    const alone = source(7, undefined, [start(100), mark(101, 'A'), stop(110)]);
    const ask = (all: ReturnType<typeof source>[]) =>
      projectDuplicateGroups(projectDuplicates(project(all), all));
    expect(ask(copies)).toEqual([{ ids: [1, 2, 3], readings: 'same' }]);
    expect(ask([...copies, merged, ...apart, alone])).toEqual([
      { ids: [1, 2, 3, 4], readings: 'some' },
      { ids: [5, 6], readings: 'same' },
    ]);
    expect(projectDuplicateGroups([])).toEqual([]);
  });
});

describe('chronicles of one session', () => {
  const at = (id: number, from: number, to: number, name = 'A') =>
    source(id, undefined, [start(from), mark(from + 1, name), stop(to)]);
  const asked = (p: ReturnType<typeof project>, all: ReturnType<typeof source>[]) =>
    projectDuplicateGroups(projectDuplicates(p, all));
  const refs = (p: ReturnType<typeof project>) =>
    p.members.map((m) => [m.observationId, m.secondOf]);

  it('asks when recordings share half of the shorter one, not for the time between sessions', () => {
    const a = at(1, 0, 100, 'A');
    const kinds = (b: ReturnType<typeof source>) =>
      projectDuplicates(project([a, b]), [a, b]).map((d) => d.kind);
    expect(kinds(at(2, 60, 140, 'B'))).toEqual(['overlap']);
    expect(kinds(at(2, 61, 140, 'B'))).toEqual([]);
    expect(kinds(at(2, 100, 140, 'B'))).toEqual([]);
    const around = [start(-50), mark(-49, 'B'), stop(-10), start(120), mark(121, 'C'), stop(150)];
    expect(kinds(source(2, undefined, around))).toEqual([]);
    const watch = prepareProjectChronicle(
      { id: 2, name: 'W', items: [activity], mode: ObservationModeEnum.Chronometer },
      [start(), mark(1, 'B'), stop(100)],
    );
    expect(kinds(watch)).toEqual([]);
  });

  it('counts only the reference, which can change and leaves its values to the next one', () => {
    const all = [at(1, 0, 10), at(2, 2, 12, 'B'), at(3, 1, 11, 'C'), at(4, 50, 60)];
    const { criteria, groupBy } = groups;
    let p = editProject(project(all), all, {
      criteria,
      groupBy,
      assignments: [1, 4].map((observationId) => ({ observationId, values: { m: 'x' } })),
    });
    expect(asked(p, all)).toEqual([{ ids: [1, 2, 3], readings: 'different' }]);
    p = editProject(p, all, { session: { reference: 1, others: [2, 3] } });
    expect(refs(p)).toEqual([
      [1, null],
      [2, 1],
      [3, 1],
      [4, null],
    ]);
    expect(asked(p, all)).toEqual([]);
    const view = analyzeProject(p, all);
    expect(view.groups[0].items.map((o) => o.observationId)).toEqual([1, 4]);
    expect(view.rows.map((o) => o.shift)).toEqual([0, 2000, 1000, 0]);

    p = editProject(p, all, { session: { reference: 2, others: [1] } });
    expect(refs(p)).toEqual([
      [1, 2],
      [2, null],
      [3, 2],
      [4, null],
    ]);
    expect(p.members[1].values).toEqual({ m: 'x' });
    p = editProject(p, all, { remove: [2] });
    expect(refs(p)).toEqual([
      [1, null],
      [3, 1],
      [4, null],
    ]);
    expect(p.members[0].values).toEqual({ m: 'x' });
    for (const session of [
      { reference: 1, others: [] },
      { reference: 1, others: [1] },
      { reference: 1, others: [9] },
      { reference: 1, others: [3, 3] },
    ])
      expect(() => editProject(p, all, { session })).toThrow(ProjectError);
  });

  it('closes the question for different situations, also for the other codings of a session', () => {
    const all = [at(1, 0, 10), at(2, 0, 10, 'B'), at(3, 0, 10, 'C'), at(4, 0, 10, 'B')];
    let p = editProject(project(all), all, { session: { reference: 1, others: [2] } });
    p = editProject(p, all, { separate: [1, 3] });
    expect(p.separate).toEqual([[1, 2, 3]]);
    expect(asked(p, all).map((g) => g.ids)).toEqual([[1, 3, 4]]);
    p = editProject(p, all, { separate: [1, 3, 4] });
    expect(p.separate).toEqual([[1, 2, 3, 4]]);
    expect(asked(p, all)).toEqual([]);
    // The reference changes or leaves: the answer still holds.
    p = editProject(p, all, { session: { reference: 2, others: [1] } });
    expect(asked(p, all)).toEqual([]);
    p = editProject(p, all, { remove: [2] });
    expect(asked(p, all)).toEqual([]);
    expect(p.separate).toEqual([[1, 3, 4]]);
    // Two codings of one session declared different: both count again.
    p = editProject(p, all, { session: { reference: 1, others: [3] } });
    p = editProject(p, all, { separate: [1, 3] });
    expect(refs(p).map((r) => r[1])).toEqual([null, null, null]);
    expect(asked(p, all)).toEqual([]);
    expect(editProject(p, all, { remove: [3, 4] })).not.toHaveProperty('separate');
    // Taken back: the sets given replace the others, and the question comes again.
    expect(asked(editProject(p, all, { separated: [] }), all).map((g) => g.ids)).toEqual([
      [1, 3, 4],
    ]);
    expect(editProject(p, all, { separated: [] })).not.toHaveProperty('separate');
    expect(editProject(p, all, { separated: [[3, 4]] }).separate).toEqual([[3, 4]]);
    for (const separated of [[1, 3], [[1]], [[1, 1]], null])
      expect(() => editProject(p, all, { separated } as never)).toThrow(ProjectError);
    expect(() => editProject(p, all, { separate: [1] })).toThrow(ProjectError);
    expect(() => editProject(p, all, { separate: [1, 9] })).toThrow(ProjectError);
  });

  it('keeps every answer in a project file', () => {
    const all = [1, 2, 3].map((id) => at(id, 0, 10, 'ABC'[id - 1]));
    let p = editProject(project(all), all, { session: { reference: 2, others: [1] } });
    p = editProject(p, all, { separate: [2, 3] });
    const text = writeProjectFile(
      p,
      all,
      all.map((o) => ({
        version: '1.0.0',
        exportedAt: '2026-01-01T00:00:00Z',
        observation: {
          name: o.name,
          createdAt: '2026-01-01T00:00:00Z',
          updatedAt: '2026-01-01T00:00:00Z',
        },
        protocol: {
          name: 'P',
          items: o.items.map((c) => ({
            type: 'category',
            name: c.name,
            children: required(c.children).map((x) => ({ type: 'observable', name: x.name })),
          })),
        },
      })),
    );
    const file = readProjectFile(text);
    expect(file.project.separate).toEqual([[0, 1, 2]]);
    const moved = all.map((o) => ({ ...o, id: o.id + 40 }));
    const imported = bindProjectFile(file, moved);
    expect(refs(imported)).toEqual([
      [41, 42],
      [42, null],
      [43, null],
    ]);
    expect(imported.separate).toEqual([[41, 42, 43]]);
    const broken = JSON.parse(text);
    broken.project.separate = [[0, 7]];
    expect(() => readProjectFile(JSON.stringify(broken))).toThrow(ProjectError);
  });

  it('keeps the place of the session in the comparison when its reference changes', () => {
    const all = [at(1, 0, 10), at(2, 0, 10, 'B')];
    const { criteria, groupBy } = groups;
    const values = (id: number, v: string) => ({
      assignments: [{ observationId: id, values: { m: v } }],
    });
    let p = editProject(project(all), all, { criteria, groupBy, ...values(1, 'x') });
    p = editProject(p, all, { session: { reference: 1, others: [2] } });
    p = editProject(p, all, { session: { reference: 2, others: [1] } });
    p = editProject(p, all, values(2, 'y'));
    p = editProject(p, all, { session: { reference: 1, others: [2] } });
    expect(p.members[0].values).toEqual({ m: 'y' });
  });

  it('keeps an answer given before a coding joined the session', () => {
    const all = [at(1, 0, 10), at(2, 0, 10, 'B'), at(3, 0, 10, 'C')];
    let p = editProject(project(all), all, { separate: [1, 3] });
    p = editProject(p, all, { session: { reference: 1, others: [2] } });
    p = editProject(p, all, { remove: [1] });
    expect(asked(p, all)).toEqual([]);
  });

  it('starts codings together when their clocks cannot match them', () => {
    const all = [at(1, 0, 10), at(2, 604800, 604810)];
    const p = editProject(project(all), all, { session: { reference: 1, others: [2] } });
    const view = analyzeProject(p, all);
    expect(view.rows[1].shift).toBe(0);
    const key = view.protocol.categories[0].key;
    expect(required(projectAgreement(view, key, 2))).toMatchObject({ po: 1, alignment: 'elapsed' });
  });

  it('does not call same a stopwatch recording with one reading more', () => {
    const watch = (id: number, more: ReturnType<typeof mark>[]) =>
      prepareProjectChronicle(
        { id, name: 'W' + id, items: [activity], mode: ObservationModeEnum.Chronometer },
        [start(), mark(1, 'A'), mark(2, 'B'), mark(3, 'C'), stop(10), ...more],
      );
    const all = [watch(1, []), watch(2, [start(20), mark(21, 'A'), stop(30)])];
    expect(projectDuplicates(project(all), all).map((d) => d.kind)).toEqual(['inside']);
  });

  it('names what a single protocol has when it measures the agreement', () => {
    const rows = [start(), mark(0, 'A'), stop()];
    const all = [source(1, undefined, rows), source(2, [cat('Activité', ['A', 'Z'])], rows)];
    const p = editProject(project(all), all, { session: { reference: 1, others: [2] } });
    const view = analyzeProject(p, all);
    const result = required(projectAgreement(view, view.protocol.categories[0].key, 2));
    expect(result.po).toBe(1);
    expect(result.onlyOne).toEqual([
      { name: 'B', observationId: 1 },
      { name: 'C', observationId: 1 },
      { name: 'Z', observationId: 2 },
    ]);
  });
});

describe('questions and colours of the protocol', () => {
  it('asks only about observables present in half of the chronicles or fewer', () => {
    const labels = [['A', 'B', 'C', 'D'], ['A', 'B', 'C'], ['A', 'B'], ['A']];
    const sources = labels.map((l, i) => source(i + 1, [named('Act', l)]));
    const p = project(sources);
    const r = reconcileProject(p, sources);
    expect(r.pending.map((n) => n.name)).toEqual(['C', 'D']);
    const c = required(r.nodes.find((n) => n.name === 'C'));
    const q = editProject(p, sources, { split: { key: c.key, observationIds: [1] } });
    expect(reconcileProject(q, sources).pending.map((n) => n.name)).toEqual(['D']);
  });

  it('gives every observable of a category a distinguishable colour', () => {
    const items = named('Act', ['Chercher', 'Préparer', 'Soins', 'Injectables']);
    ['#dc9c00', '#e69f00', '#3f9d72', '#009e73'].forEach((color, i) => {
      required(items.children)[i].graphPreferences = { color };
    });
    const sources = [source(1, [items])];
    const codes = reconcileProject(project(sources), sources).categories[0].codes;
    for (const a of codes)
      for (const b of codes)
        if (a !== b)
          expect(colorDistance(required(a.color), required(b.color))).toBeGreaterThanOrEqual(20);
  });

  it('continues the palette from one category to the next and keeps points black', () => {
    const items = [
      named('Un', ['A', 'B', 'C']),
      named('Deux', ['D', 'E', 'F']),
      named('Trois', ['G', 'H', 'I']),
      named('Points', ['P', 'Q'], A.Discrete),
    ];
    const sources = [source(1, items)];
    const r = reconcileProject(project(sources), sources);
    const continuous = r.categories.slice(0, 3).flatMap((c) => c.codes.map((n) => n.color));
    expect(new Set(continuous).size).toBe(9);
    expect(r.categories[3].codes.map((n) => n.color)).toEqual(['#111827', '#111827']);
  });

  it('describes what a candidate adds or lacks', () => {
    const base = [source(1, [named('Act', ['A', 'B'])]), source(2, [named('Act', ['A', 'B'])])];
    const near = source(3, [named('Act', ['A', 'Z'])]);
    const result = projectOverlap(near, base);
    expect(result.same).toBe(false);
    expect(result.extra).toEqual(['Z']);
    expect(result.missing).toEqual(['B']);
    expect(result.differences).toEqual(['Z', 'B']);
    expect(result.common).toEqual(['Act']);
  });
});
