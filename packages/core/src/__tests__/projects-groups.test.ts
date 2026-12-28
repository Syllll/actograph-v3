import { required } from '../projects/model';
import {
  analyzeProject,
  arrangeByDate,
  arrangeByHour,
  arrangeByName,
  arrangeByWeekday,
  arrangementEdit,
  arrangementOf,
  arrangementProblem,
  editProject,
  emptyArrangement,
  emptyProject,
  IProtocolItem,
  IReading,
  nextBox,
  ObservationModeEnum,
  prepareProjectChronicle,
  Project,
  ProjectCandidate,
  ProjectData,
  projectGaps,
  projectKind,
  projectNameColumns,
  projectNameQuestions,
  ProtocolItemActionEnum as A,
  ProtocolItemTypeEnum as T,
  ReadingTypeEnum as R,
  samePeriod,
  scatteredProposal,
  shortProjectNames,
  sortProjectGaps,
} from '../index';

const cat = (name: string, names: string[], action = A.Continuous): IProtocolItem => ({
  id: name,
  name,
  type: T.Category,
  action,
  children: names.map((x) => ({ id: x, name: x, type: T.Observable })),
});
const HOUR = 3600;
const epoch = Date.parse('2026-03-02T08:00:00Z');
/** One hour: shares in percent, then counts. The rest of the time is "Autre". */
function chronicle(
  id: number,
  shares: Record<string, number>,
  counts: Record<string, number> = {},
  name = 'Chronique ' + id,
) {
  const at = (s: number, label: string, type = R.DATA): IReading => ({
    name: label,
    type,
    dateTime: new Date(epoch + s * 1000),
  });
  let t = 0;
  const rows = [at(0, '', R.START)];
  for (const [label, share] of Object.entries(shares)) {
    if (share) rows.push(at(t, label));
    t += (share / 100) * HOUR;
  }
  rows.push(at(t, 'Autre'));
  for (const [label, n] of Object.entries(counts))
    for (let i = 0; i < n; i++) rows.push(at(i + 1, label));
  rows.push(at(HOUR, '', R.STOP));
  const items = [cat('Activité', [...Object.keys(shares), 'Autre'])];
  if (Object.keys(counts).length) items.push(cat('Événements', Object.keys(counts), A.Discrete));
  return prepareProjectChronicle({ id, name, items, meta: { timeZone: 'Europe/Paris' } }, rows);
}
type Source = ReturnType<typeof chronicle>;
function gaps(...groups: Source[][]) {
  const sources = groups.flat();
  const data = editProject(emptyProject('P'), sources, {
    add: sources.map((o) => o.id),
    criteria: [
      { id: 'g', name: 'G', values: groups.map((_, i) => ({ id: 'v' + i, name: 'Groupe ' + i })) },
    ],
    groupBy: 'g',
    assignments: groups.flatMap((list, i) =>
      list.map((o) => ({ observationId: o.id, values: { g: 'v' + i } })),
    ),
  });
  const view = analyzeProject(data, sources);
  const names = new Map(view.protocol.nodes.map((n) => [n.key, n.name]));
  const list = projectGaps(view);
  return {
    list,
    names,
    of: (name: string) => required(list.find((g) => names.get(g.code) === name)),
  };
}
/** Groups of chronicles that differ by one observable, "A". */
const shares = (...groups: number[][]) => {
  let id = 0;
  return gaps(...groups.map((list) => list.map((v) => chronicle(++id, { A: v })))).of('A');
};
const rates = (...groups: number[][]) => {
  let id = 0;
  return gaps(...groups.map((list) => list.map((v) => chronicle(++id, { A: 1 }, { X: v })))).of(
    'X',
  );
};

describe('landmark between groups', () => {
  it('gives the control values of the specification', () => {
    const { of, list, names } = gaps(
      [
        chronicle(1, { Assis: 3.8, Debout: 60, Penché: 14, Chercher: 5 }, { Collègue: 6 }),
        chronicle(2, { Assis: 5, Debout: 62, Penché: 15, Chercher: 6 }, { Collègue: 7 }),
        chronicle(3, { Assis: 6.2, Debout: 64, Penché: 16, Chercher: 7 }, { Collègue: 8 }),
      ],
      [
        chronicle(4, { Assis: 54.7, Debout: 20, Penché: 4.2, Chercher: 4.4 }, { Collègue: 2 }),
        chronicle(5, { Assis: 56, Debout: 22, Penché: 4, Chercher: 4 }, { Collègue: 3 }),
        chronicle(6, { Assis: 57, Debout: 23, Penché: 3, Chercher: 3 }, { Collègue: 4 }),
      ],
    );
    const expected: [string, number][] = [
      ['Assis', 48.5],
      ['Debout', 37],
      ['Penché', 9.8],
      ['Collègue', 2],
    ];
    for (const [name, distance] of expected) {
      expect(of(name).status).toBe('clear');
      expect(of(name).pairs[0].distance).toBeCloseTo(distance, 6);
      expect(of(name).pairs[0].exceptions).toEqual([]);
    }
    expect(of('Assis').pairs[0].high.name).toBe('Groupe 1');
    expect(of('Assis').sides.map((s) => [s.min, s.max].map((v) => +v.toFixed(6)))).toEqual([
      [3.8, 6.2],
      [54.7, 57],
    ]);
    // 0.6 point apart: neither mixed nor clear.
    expect(of('Chercher')).toMatchObject({ status: 'flat', crossing: false, pairs: [] });
    // The order of the protocol, unless the user asks for the other one.
    const order = (x: typeof list) => x.map((g) => names.get(g.code));
    expect(order(list)).toEqual(['Assis', 'Debout', 'Penché', 'Chercher', 'Autre', 'Collègue']);
    const copy = [...list];
    expect(order(sortProjectGaps(list))[0]).toBe('Assis');
    expect(order(sortProjectGaps(list)).pop()).toBe('Collègue');
    expect(list).toEqual(copy);
  });

  it('accepts exactly three points or one time per hour, not less', () => {
    expect(shares([10, 11, 12], [15, 16, 17]).status).toBe('clear');
    // Divisions: 57 - 54 is stored a little under 3.
    expect(shares([52, 53, 54], [57, 58, 59]).status).toBe('clear');
    expect(shares([10, 11, 12], [14.9, 16, 17])).toMatchObject({ status: 'flat', crossing: false });
    expect(shares([10, 11, 15], [15, 16, 17])).toMatchObject({ status: 'flat', crossing: true });
    expect(rates([1, 2, 3], [4, 5, 6])).toMatchObject({ status: 'clear', discrete: true });
    expect(rates([1, 2, 3], [3, 5, 6]).status).toBe('flat');
  });

  it('needs three chronicles in two groups', () => {
    expect(shares([1, 2, 3])).toMatchObject({ status: 'few', pairs: [], crossing: false });
    expect(shares([1, 2], [50, 60, 70]).status).toBe('few');
    // The small group is shown, never compared.
    const three = shares([1, 2, 3], [50, 60], [80, 81, 82]);
    expect(three.sides).toHaveLength(3);
    expect(three.pairs.map((p) => [p.high.key, p.low.key])).toEqual([['v2', 'v0']]);
    expect(gaps().list).toEqual([]);
  });

  it('lists every separated pair, the widest first, up to 20 groups', () => {
    const three = shares([1, 2, 3], [40, 41, 42], [90, 91, 92]);
    expect(three.pairs.map((p) => [p.high.key, p.low.key, Math.round(p.distance)])).toEqual([
      ['v2', 'v0', 87],
      ['v2', 'v1', 48],
      ['v1', 'v0', 37],
    ]);
    const many = shares(...Array.from({ length: 20 }, (_, i) => [i * 4, i * 4 + 0.5, i * 4 + 1]));
    expect(many.sides.map((s) => s.key)).toEqual(Array.from({ length: 20 }, (_, i) => 'v' + i));
    expect(many.pairs).toHaveLength(190);
    expect(many.crossing).toBe(false);
  });

  it('accepts one exception in ten from ten chronicles, only when needed, and names it', () => {
    const low = Array.from({ length: 10 }, (_, i) => 10 + i / 10);
    const high = Array.from({ length: 10 }, (_, i) => 50 + i / 10);
    expect(shares(low, high).pairs[0].exceptions).toEqual([]);
    const one = shares([...low.slice(1), 70], high);
    expect(one).toMatchObject({ status: 'clear', crossing: true });
    expect(one.pairs[0].exceptions).toEqual([10]);
    // The figures keep every chronicle.
    expect(one.sides[0].max).toBeCloseTo(70);
    // One in each group.
    expect(shares([...low.slice(1), 70], [5, ...high.slice(1)]).pairs[0].exceptions.sort()).toEqual(
      [10, 11],
    );
    // Two in one group, or nine chronicles: no.
    expect(shares([...low.slice(2), 70, 71], high).status).toBe('flat');
    expect(shares([...low.slice(2), 70], high).status).toBe('flat');
  });

  it('finds the direction from the values when an exception reverses the means', () => {
    const gap = rates([...Array(9).fill(2), 200], Array(10).fill(10));
    expect(gap.sides[0].mean).toBeGreaterThan(gap.sides[1].mean);
    expect(gap.pairs).toMatchObject([
      { high: { key: 'v1' }, low: { key: 'v0' }, exceptions: [10] },
    ]);
  });

  it('has no value for an observable absent from the protocol, and zero for one never recorded', () => {
    const { of } = gaps(
      [chronicle(1, { A: 0 }), chronicle(2, { A: 0 }), chronicle(3, { A: 0 })],
      [chronicle(4, { A: 20 }), chronicle(5, { A: 20 }), chronicle(6, { B: 20 })],
      [chronicle(7, { B: 20 })],
    );
    const { sides, status } = of('A');
    expect(sides.map((s) => s.key)).toEqual(['v0', 'v1']);
    expect(sides[0].values.map((v) => v.value)).toEqual([0, 0, 0]);
    expect(sides[1].values.map((v) => v.observationId)).toEqual([4, 5]);
    expect(status).toBe('few');
  });
});

const words = {
  locale: 'fr',
  text: (key: string, params: Record<string, string | number> = {}) =>
    key + ('n' in params ? ' ' + params.n : ''),
};
const candidate = (id: number, name: string, iso?: string, timeZone = 'Europe/Paris') =>
  ({
    id,
    name,
    items: [cat('Posture', ['Assis'])],
    parcours: false,
    startMs: iso ? Date.parse(iso) : null,
    timeZone: iso ? timeZone : null,
    elapsed: HOUR * 1000,
  } as ProjectCandidate);
/** Name of the group of each chronicle, '' without one. */
const named = ({ boxes, place }: ReturnType<typeof arrangeByHour>) =>
  Object.fromEntries(
    Object.entries(place).map(([id, box]) => [id, boxes.find((b) => b.id === box)?.name ?? '']),
  );

describe('names', () => {
  it('splits names, keeps dates whole and lists each part once', () => {
    const items = [
      candidate(1, 'Accueil, Avant, 12/03'),
      candidate(2, 'accueil - avant - 13/03/2026'),
      candidate(3, ' Accueil / Après'),
      candidate(4, 'Porte-à-porte'),
    ];
    expect(projectNameColumns(items)).toEqual([
      { index: 0, values: ['Accueil', 'Porte-à-porte'], missing: 0 },
      { index: 1, values: ['Avant', 'Après'], missing: 1 },
      { index: 2, values: ['12/03', '13/03/2026'], missing: 2 },
    ]);
    expect(projectNameColumns([])).toEqual([]);
  });

  it('groups by the part the user pointed at, and leaves the others without a group', () => {
    const items = [
      candidate(1, 'Accueil, avant', '2026-03-03T08:00:00Z'),
      candidate(2, 'Accueil, Après', '2026-03-02T08:00:00Z'),
      candidate(3, 'Accueil,  AVANT', '2026-03-04T08:00:00Z'),
      candidate(4, 'Accueil'),
    ];
    const p = arrangeByName(items, 1, words);
    expect(p.boxes.map((b) => b.name)).toEqual(['Après', 'Avant']);
    expect(named(p)).toEqual({ 1: 'Avant', 2: 'Après', 3: 'Avant', 4: '' });
  });

  it('proposes nothing when there is almost one group per chronicle', () => {
    const items = [1, 2, 3, 4, 5, 6].map((id) => candidate(id, 'Accueil, n' + id));
    expect(scatteredProposal(arrangeByName(items, 1, words))).toBe(true);
    expect(scatteredProposal(arrangeByName(items, 0, words))).toBe(false);
    const pairs = [1, 2, 3, 4, 5, 6].map((id) => candidate(id, 'Accueil, n' + (id % 3)));
    expect(scatteredProposal(arrangeByName(pairs, 1, words))).toBe(false);
    expect(scatteredProposal(arrangeByName(items.slice(0, 3), 1, words))).toBe(false);
  });

  it('shortens names without what they share nor the title of their group', () => {
    const all = [
      'Accueil, Avant, 1',
      'Accueil, Avant, 2',
      'Accueil, Après, 1',
      'Accueil, Après, 2',
    ];
    const short = shortProjectNames(all);
    expect(all.map((n) => short(n))).toEqual(['Avant, 1', 'Avant, 2', 'Après, 1', 'Après, 2']);
    expect(short(all[0], 'Avant le changement')).toBe('1');
    // "Après" is not "Après-midi".
    expect(short(all[2], 'Après-midi')).toBe('Après, 1');
    expect(shortProjectNames(['Accueil, Avant'])('Accueil, Avant')).toBe('Accueil, Avant');
    expect(shortProjectNames(['A', 'A'])('A')).toBe('A');
    expect(shortProjectNames([',', ';'])(',')).toBe(',');
  });
});

describe('help by date and hour, on request', () => {
  it('uses the clock of each chronicle and leaves stopwatches without a group', () => {
    const items = [
      candidate(1, 'A', '2026-03-02T10:59:59Z'), // 11:59 in Paris
      candidate(2, 'B', '2026-03-02T11:00:00Z'), // 12:00
      candidate(3, 'C', '2026-03-02T17:00:00Z'), // 18:00
      candidate(4, 'D', '2026-03-02T17:00:00Z', 'America/Montreal'), // 12:00
      candidate(5, 'E'),
      // The clocks went forward on 29 March 2026: 10:30Z is now 12:30.
      candidate(6, 'F', '2026-03-28T10:30:00Z'),
      candidate(7, 'G', '2026-03-30T10:30:00Z'),
      candidate(8, 'H', '2026-03-29T00:30:00Z'),
    ];
    const p = arrangeByHour(items, words);
    expect(p.boxes.map((b) => b.name)).toEqual(['morning', 'afternoon', 'evening']);
    expect(named(p)).toEqual({
      1: 'morning',
      2: 'afternoon',
      3: 'evening',
      4: 'afternoon',
      5: '',
      6: 'morning',
      7: 'afternoon',
      8: 'morning',
    });
    expect(arrangeByHour([items[4]], words)).toEqual({ boxes: [], place: { 5: '' } });
  });

  it('reads the local day, from Monday to Sunday', () => {
    const items = [
      candidate(1, 'A', '2026-03-01T23:30:00Z'), // Monday in Paris
      candidate(2, 'B', '2026-03-01T23:30:00Z', 'UTC'), // still Sunday
      candidate(3, 'C'),
    ];
    const p = arrangeByWeekday(items, words);
    expect(p.boxes.map((b) => b.name)).toEqual(['Lundi', 'Dimanche']);
    expect(named(p)).toEqual({ 1: 'Lundi', 2: 'Dimanche', 3: '' });
    // Identifiers of days leave holes: a group added by hand takes a free one.
    const next = nextBox({ boxes: p.boxes, kind: 'moment' }, words);
    expect(p.boxes.map((b) => b.id)).not.toContain(next.id);
  });

  it('puts the day of the change after it, and nothing without a date', () => {
    const items = [
      candidate(1, 'A', '2026-03-09T22:59:00Z'),
      candidate(2, 'B', '2026-03-09T23:00:00Z'), // 10 March in Paris
      candidate(3, 'C'),
    ];
    expect(named(arrangeByDate(items, '2026-03-10', words))).toEqual({
      1: 'before',
      2: 'after',
      3: '',
    });
    expect(named(arrangeByDate(items, '', words))).toEqual({ 1: '', 2: '', 3: '' });
  });

  it('asks about chronicles of the same period, never about stopwatches', () => {
    const a = candidate(1, 'A', '2026-03-02T08:00:00Z');
    expect(samePeriod(a, candidate(2, 'B', '2026-03-02T08:30:00Z'))).toBe(true);
    expect(samePeriod(a, candidate(2, 'B', '2026-03-02T08:31:00Z'))).toBe(false);
    expect(samePeriod(a, candidate(2, 'B'))).toBe(false);
    expect(samePeriod(a, a)).toBe(false);
    expect(
      samePeriod(a, { ...candidate(2, 'B', '2026-03-02T08:00:00Z'), items: [cat('Lieu', ['X'])] }),
    ).toBe(false);
  });
});

const sources = [1, 2, 3, 4, 5].map((id) => chronicle(id, { A: id * 10 }));
const saved = (data: ProjectData): Project => ({ ...data, id: 1, revision: 'r', updatedAt: '' });
const existing = () =>
  saved(
    editProject(emptyProject('P'), sources, {
      add: [1, 2, 3, 4, 5],
      criteria: [
        {
          id: 'k',
          name: 'Équipe',
          values: [
            { id: 'x', name: 'Rouge' },
            { id: 'y', name: 'Bleue' },
          ],
        },
        { id: 'lieux', name: 'Lieu', values: [{ id: 'b1', name: 'Gare' }] },
      ],
      groupBy: 'k',
      assignments: [
        { observationId: 1, values: { k: 'x', lieux: 'b1' } },
        { observationId: 2, values: { k: 'x' }, secondOf: 1 },
        { observationId: 3, values: { k: 'y' } },
        { observationId: 4, values: { lieux: 'b1' } },
      ],
      separate: [3, 4],
    }),
  );

describe('groups being prepared', () => {
  it('starts empty: nothing is placed, counted or named for the user', () => {
    const boxes = { avant: 2, gens: 2, lieux: 2, moment: 2, duo: 1, none: 1 } as const;
    for (const [kind, n] of Object.entries(boxes)) {
      const a = emptyArrangement(kind as keyof typeof boxes, words);
      expect(a.boxes).toHaveLength(n);
      expect(new Set(a.boxes.map((b) => b.name)).size).toBe(n);
      expect(a).toMatchObject({ place: {}, second: {}, counted: {}, apart: [] });
      expect(arrangementProblem(a)).not.toBeNull();
    }
  });

  it.each(['avant', 'gens', 'lieux', 'moment'] as const)(
    'creates a project in one edit (%s)',
    (kind) => {
      const a = emptyArrangement(kind, words);
      a.place = { 1: 'b1', 2: 'b1', 3: 'b2', 4: '', 5: 'b2' };
      a.second = { 2: 1 };
      a.apart = [
        [1, 3],
        [3, 5],
      ];
      expect(arrangementProblem(a)).toBeNull();
      const data = editProject(emptyProject('P'), sources, arrangementEdit(a, words));
      expect(projectKind(data)).toBe(kind);
      expect(data.members.map((m) => [m.values[kind], m.secondOf])).toEqual([
        ['b1', null],
        ['b1', 1],
        ['b2', null],
        [undefined, null],
        ['b2', null],
      ]);
      expect(analyzeProject(data, sources).unset.map((r) => r.observationId)).toEqual([4]);
      // Both answers are kept for the whole session, without a word about 1 and 5.
      expect(data.separate).toEqual([
        [1, 2, 3],
        [3, 5],
      ]);
      const again = arrangementOf(saved(data), kind, words);
      expect(again).toEqual({
        ...a,
        apart: [
          [1, 3],
          [2, 3],
          [3, 5],
        ],
      });
      expect(arrangementEdit(again, words, saved(data)).separate).toBeUndefined();
    },
  );

  it.each([undefined, 'none', 'other'] as const)(
    'changes nothing in a project opened then saved (%s)',
    (as) => {
      const p = existing();
      expect(projectKind(p)).toBe('other');
      if (as === 'none') p.groupBy = null;
      const kind = as ?? projectKind(p);
      const edit = arrangementEdit(arrangementOf(p, kind, words), words, p);
      expect(edit.add ?? edit.remove).toBeUndefined();
      expect(editProject(p, sources, edit)).toEqual({
        ...editProject(p, sources, {}),
        ...((kind === 'none' || kind === 'duo') && { ungrouped: kind }),
      });
    },
  );

  it('prepares another comparison and keeps the former one', () => {
    const p = existing();
    const a = arrangementOf(p, 'avant', words);
    expect(a.place).toEqual({ 1: '', 2: '', 3: '', 4: '', 5: '' });
    expect(a.second).toEqual({ 2: 1 });
    Object.assign(a.place, { 1: 'b1', 3: 'b2' });
    const data = editProject(p, sources, arrangementEdit(a, words, p));
    expect(data.criteria.map((c) => c.id)).toEqual(['k', 'lieux', 'avant']);
    expect(data.groupBy).toBe('avant');
    expect(data.members.map((m) => m.values)).toEqual([
      { k: 'x', lieux: 'b1', avant: 'b1' },
      { k: 'x', avant: 'b1' },
      { k: 'y', avant: 'b2' },
      { lieux: 'b1' },
      {},
    ]);
    // Back to the one the user had made, with the identifier they gave it.
    const next = saved(data);
    const back = arrangementOf(next, 'other', words, 'k');
    expect(back.boxes.map((b) => b.name)).toEqual(['Rouge', 'Bleue']);
    const restored = editProject(next, sources, arrangementEdit(back, words, next, 'k'));
    expect(restored).toMatchObject({
      groupBy: 'k',
      criteria: data.criteria,
      members: data.members,
    });
    // One made earlier under a known name comes back filled.
    expect(arrangementOf(p, 'lieux', words).place).toMatchObject({ 1: 'b1', 3: '', 4: 'b1' });
  });

  it('renames, removes and adds groups and chronicles', () => {
    const p = existing();
    const a = arrangementOf(p, 'other', words);
    a.boxes = [{ id: 'y', name: ' Verte ' }, nextBox(a, words)];
    a.place = { 1: '', 2: '', 3: 'y', 4: a.boxes[1].id };
    const data = editProject(p, sources, arrangementEdit(a, words, p));
    expect(data.criteria[0].values.map((v) => v.name)).toEqual(['Verte', 'groupN 3']);
    expect(data.members.map((m) => [m.observationId, m.values.k])).toEqual([
      [1, undefined],
      [2, undefined],
      [3, 'y'],
      [4, a.boxes[1].id],
    ]);
    expect(data.criteria[1].id).toBe('lieux');
    const added = arrangementOf(saved(data), 'other', words);
    added.place[5] = 'y';
    expect(arrangementEdit(added, words, saved(data)).add).toEqual([5]);
  });

  it('keeps a session counted once when its counted chronicle leaves', () => {
    const p = existing();
    const a = arrangementOf(p, 'other', words);
    a.second = { 2: 1, 5: 1 };
    a.place[5] = 'x';
    delete a.place[1];
    const data = editProject(p, sources, arrangementEdit(a, words, p));
    expect(data.members.map((m) => [m.observationId, m.secondOf, m.values.k])).toEqual([
      [2, null, 'x'],
      [3, null, 'y'],
      [4, null, undefined],
      [5, 2, 'x'],
    ]);
  });

  it('never chooses the counted chronicle of two observers', () => {
    const a = emptyArrangement('duo', words);
    expect(arrangementProblem(a)).toBe('missingDuo');
    a.place = { 1: 'b1' };
    expect(arrangementProblem(a)).toBe('missingDuo');
    a.place = { 1: 'b1', 2: 'b1', 3: 'b1' };
    expect(arrangementProblem(a)).toBe('missingCounted');
    expect(arrangementEdit(a, words).assignments?.every((x) => x.secondOf === null)).toBe(true);
    // Chosen, then moved elsewhere: to choose again.
    a.counted = { b1: 4 };
    expect(arrangementProblem(a)).toBe('missingCounted');
    expect(() => editProject(emptyProject('P'), sources, arrangementEdit(a, words))).not.toThrow();
    a.counted = { b1: 2 };
    expect(arrangementProblem(a)).toBeNull();
    const data = editProject(emptyProject('P'), sources, arrangementEdit(a, words));
    expect(data.groupBy).toBeNull();
    expect(data.members.map((m) => m.secondOf)).toEqual([2, null, 2]);
    expect(projectKind(data)).toBe('duo');
    expect(arrangementOf(saved(data), 'duo', words)).toEqual(a);
    // What the user asked to see wins over what the chronicles look like.
    const only = editProject(data, sources, { ungrouped: 'none' });
    expect(projectKind(only)).toBe('none');
    expect(projectKind(editProject(only, sources, { name: 'Q' }))).toBe('none');
    expect(() => editProject(data, sources, { ungrouped: 'x' as 'duo' })).toThrow();
  });
});

describe('questions about names', () => {
  const ask = (...protocols: string[][]) => {
    const list = protocols.map((names, i) =>
      chronicle(i + 1, Object.fromEntries(names.map((n) => [n, 0]))),
    );
    const data = editProject(emptyProject('P'), list, { add: list.map((o) => o.id) });
    const before = JSON.stringify(data);
    const view = analyzeProject(data, list);
    const questions = projectNameQuestions(view);
    // A question changes nothing: no match is recorded.
    expect(JSON.stringify(data)).toBe(before);
    expect(view.protocol.data.links).toEqual({});
    return questions.map((q) => [
      q.nodes.map((n) => n.name),
      q.target.name,
      q.split,
      q.observationIds,
    ]);
  };
  it('asks only when a single name can match', () => {
    const usual = ['Lire', 'Préparer'];
    expect(ask(usual, usual, usual, ['Lire', 'Préparer comprimés', 'Préparer gouttes'])).toEqual([
      [['Préparer comprimés', 'Préparer gouttes'], 'Préparer', true, [4]],
    ]);
    expect(ask(usual, usual, usual, ['Lire', 'Organiser'])).toEqual([
      [['Organiser'], 'Préparer', false, [4]],
    ]);
    // Two missing names, two new names, or half of a word: no question.
    expect(ask(usual, usual, usual, ['Organiser'])).toEqual([]);
    expect(ask(usual, usual, usual, ['Lire', 'Organiser', 'Trier'])).toEqual([]);
    expect(ask(usual, usual, usual, ['Lire', 'Préparer', 'Préparer comprimés'])).toEqual([]);
    expect(ask(['Lire'], ['Relire'])).toEqual([]);
  });
  it('does not offer the same target twice for one chronicle', () => {
    const usual = ['Lire', 'Préparer'];
    expect(ask(usual, usual, usual, ['Lire', 'Préparer gouttes', 'Trier'])).toEqual([
      [['Préparer gouttes'], 'Préparer', true, [4]],
    ]);
  });
});

it('refuses malformed sets of different situations', () => {
  const p = existing();
  for (const separate of [[], [1], [[1]], [[1, 2], 3], [[1, 1]], [[1, 99]]])
    expect(() => editProject(p, sources, { separate } as never)).toThrow('PROJECT_INVALID');
});

it('keeps stopwatches out of the hours', () => {
  const o = prepareProjectChronicle(
    { id: 1, name: 'A', items: [], mode: ObservationModeEnum.Chronometer },
    [{ type: R.START, name: '', dateTime: new Date(epoch) }],
  );
  expect(arrangeByHour([o], words).place).toEqual({ 1: '' });
});
