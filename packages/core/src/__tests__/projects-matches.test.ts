import {
  analyzeProject,
  editProject,
  emptyProject,
  IProtocolItem,
  looseProjectName,
  prepareProjectChronicle,
  ProjectData,
  projectCategoryObstacle,
  projectRemovalLoss,
  ProtocolItemActionEnum as A,
  ProtocolItemTypeEnum as T,
  ReadingTypeEnum as R,
  reconcileProject,
  undoProjectLinks,
} from '../index';

/** Identifiers stay when a name changes, as in the application. */
const cat = (id: string, name: string, codes: string[], action = A.Discrete): IProtocolItem => ({
  id,
  name,
  type: T.Category,
  action,
  children: codes.map((code, i) => ({ id: id + i, name: code, type: T.Observable })),
});
const at = (s: number, type: R, name = '') => ({ name, type, dateTime: new Date(1767225600000 + s * 1000) });
const source = (id: number, items: IProtocolItem[]) =>
  prepareProjectChronicle({ id, name: 'C' + id, items, meta: { timeZone: 'Europe/Paris' } }, [
    at(0, R.START),
    at(1, R.DATA, items[0]?.children?.[0]?.name ?? 'x'),
    at(10, R.STOP),
  ]);
const project = (sources: ReturnType<typeof source>[]) =>
  editProject(emptyProject('P'), sources, { add: sources.map((o) => o.id) });
const matches = (p: ProjectData, sources: ReturnType<typeof source>[]) =>
  reconcileProject(p, sources).matches.map((m) => [m.kind, m.nodes.map((n) => n.name)]);

it('compares names without accents, case, plural nor punctuation', () => {
  expect(looseProjectName('EVENEMENTS')).toBe(looseProjectName('Évènement'));
  expect(looseProjectName('Diff. facteurs')).toBe(looseProjectName('diff facteur'));
  expect(looseProjectName('Cœur')).toBe('coeur');
  expect(looseProjectName('Assis')).not.toBe(looseProjectName('Debout'));
});

it('asks about the three categories of the reported case, before and after they are renamed', () => {
  const before = [
    source(1, [cat('a', 'EVENEMENTS', ['Dring'])]),
    source(2, [cat('b', 'Evènements', ['Hey'])]),
    source(3, [cat('c', 'Evènement', ['Autre'])]),
  ];
  const p = project(before);
  expect(matches(p, before)).toEqual([['similar', ['EVENEMENTS', 'Evènements', 'Evènement']]]);
  const after = [1, 2, 3].map((id, i) => source(id, [cat('abc'[i], 'Evènements', ['Dring'])]));
  // Nothing is matched for the user, and every name is asked about once.
  const view = analyzeProject(p, after).protocol;
  expect(view.categories).toHaveLength(3);
  expect(matches(p, after)).toEqual([['same', ['Evènements', 'Evènements', 'Evènements']]]);
  // The answer counts them together, observables of the same name included.
  const [x, y, z] = view.categories;
  let done = editProject(p, after, { link: { from: y.key, to: x.key } });
  done = editProject(done, after, { link: { from: z.key, to: x.key } });
  const joined = reconcileProject(done, after);
  expect(joined.categories).toHaveLength(1);
  expect(joined.categories[0].codes).toHaveLength(1);
  expect(joined.matches).toEqual([]);
});

it('never asks again about what the user keeps apart', () => {
  const s = [
    source(1, [cat('a', 'Lieu', ['A', 'B'])]),
    source(2, [cat('b', 'Lieux', ['A', 'B'])]),
  ];
  let p = project(s);
  const [, lieux] = reconcileProject(p, s).categories;
  p = editProject(p, s, { link: { from: lieux.key, to: 'apart' } });
  expect(matches(p, s)).toEqual([]);
  // Not even when the names become the same.
  expect(matches(p, [s[0], source(2, [cat('b', 'Lieu', ['A', 'B'])])])).toEqual([]);
  p = editProject(p, s, { link: { from: lieux.key, to: null } });
  expect(matches(p, s)).toHaveLength(1);
  // Homonyms split by hand are such a choice too.
  const same = [source(1, [cat('a', 'Lieu', ['A'])]), source(2, [cat('b', 'Lieu', ['A'])])];
  const split = project(same);
  const key = reconcileProject(split, same).categories[0].key;
  expect(matches(editProject(split, same, { split: { key, observationIds: [2] } }), same)).toEqual([]);
});

it('compares categories by their observables, never those of one chronicle nor of two kinds', () => {
  const ask = (...items: IProtocolItem[][]) => {
    const s = items.map((list, i) => source(i + 1, list));
    return matches(project(s), s);
  };
  expect(ask([cat('a', 'Position', ['Assis', 'Debout', 'Autre'])], [cat('b', 'Posture', ['assis', 'Debouts'])])).toHaveLength(1);
  expect(ask([cat('a', 'Lieu', ['Bureau', 'Autre'])], [cat('b', 'Outil', ['Papier', 'Autre'])])).toEqual([]);
  expect(ask([cat('a', 'Position', ['Assis', 'Debout']), cat('b', 'Positions', ['Assis', 'Debout'])])).toEqual([]);
  expect(ask([cat('a', 'Lieu', ['A', 'B'])], [cat('b', 'Lieu', ['A', 'B'], A.Continuous)])).toEqual([]);
});

it('asks about observables that a renaming made identical, instead of a missing equivalent', () => {
  const s = (name: string) => [
    source(1, [cat('a', 'Action', ['Lire'])]),
    source(2, [cat('b', 'Action', [name])]),
  ];
  const p = project(s('Lecture'));
  expect(reconcileProject(p, s('Lecture')).pending).toHaveLength(2);
  const view = reconcileProject(p, s('Lire'));
  expect(view.pending).toEqual([]);
  expect(view.matches).toMatchObject([{ kind: 'same', category: view.categories[0].key }]);
});

it('says why two categories cannot be counted together', () => {
  const s = [
    source(1, [cat('a', 'Lieu', ['A']), cat('b', 'Outil', ['B']), cat('c', 'Regard', ['C'], A.Continuous)]),
    source(2, [cat('d', 'Endroit', ['D'])]),
  ];
  const view = reconcileProject(project(s), s);
  const [a, b, c, d] = view.categories.map((x) => x.key);
  expect(projectCategoryObstacle(view, a, b)).toEqual({ reason: 'chronicle', observationIds: [1] });
  expect(projectCategoryObstacle(view, a, c)).toEqual({ reason: 'kind' });
  expect(projectCategoryObstacle(view, a, d)).toBeNull();
});

it('keeps the other categories together when the one that gave the name leaves', () => {
  const s = ['Lieu', 'Endroit', 'Place'].map((name, i) => source(i + 1, [cat('abc'[i], name, ['A'])]));
  let p = project(s);
  const [lieu, endroit, place] = reconcileProject(p, s).categories;
  p = editProject(p, s, { link: { from: endroit.key, to: lieu.key } });
  p = editProject(p, s, { link: { from: place.key, to: lieu.key } });
  const code = reconcileProject(p, s).categories[0].codes[0].key;
  p = editProject(p, s, { display: { ...p.display, colors: { [code]: '#123456' } } });
  expect(projectRemovalLoss(reconcileProject(p, s), 1)).toEqual({ groups: false, names: true });
  p = editProject(p, s, { remove: [1] });
  const left = reconcileProject(p, s.slice(1));
  expect(left.categories.map((c) => c.name)).toEqual(['Endroit']);
  expect(left.categories[0].ids).toEqual([2, 3]);
  expect(left.categories[0].codes).toMatchObject([{ color: '#123456', ids: [2, 3] }]);
  // Back in the project, its name is asked about again.
  const same = [source(1, [cat('a', 'Lieu', ['A'])]), source(2, [cat('b', 'Lieu', ['A'])])];
  expect(projectRemovalLoss(reconcileProject(project(same), same), 1)).toEqual({ groups: false, names: false });
});

it('joins or keeps several categories at once, and gives back what was decided before', () => {
  const s = [
    source(1, [cat('a', 'Lieu', ['A', 'B'])]),
    source(2, [cat('b', 'Endroit', ['A', 'C'])]),
    source(3, [cat('c', 'Place', ['C', 'B'])]),
    source(4, [cat('d', 'Lieu', ['A']), cat('e', 'Zone', ['A'])]),
  ];
  const p = project(s);
  const [lieu, endroit, place, zone] = ['Lieu', 'Endroit', 'Place', 'Zone'].map(
    (name) => reconcileProject(p, s).categories.find((c) => c.name === name)?.key ?? '',
  );
  const to = (target: string | null, ...from: string[]) => ({
    link: from.map((key) => ({ from: key, to: target })),
  });
  const all = editProject(p, s, to(lieu, endroit, place));
  // The same as one after the other.
  const first = editProject(p, s, { link: { from: endroit, to: lieu } });
  expect(all).toEqual(editProject(first, s, { link: { from: place, to: lieu } }));
  expect(reconcileProject(all, s).categories.map((c) => c.codes.map((n) => n.name))).toEqual([
    ['A', 'B', 'C'],
    ['A'],
  ]);
  // One impossible line refuses the whole request, and links are never taken as they are.
  expect(() => editProject(p, s, to(lieu, endroit, zone))).toThrow();
  expect(() => editProject(p, s, { link: [] })).toThrow();
  expect(() => editProject(p, s, { links: {} } as object)).toThrow();

  const undone = (before: ProjectData, after: ProjectData) => {
    const link = undoProjectLinks(before, after, s);
    return link.length ? editProject(after, s, { link }) : after;
  };
  const apart = editProject(p, s, to('apart', endroit, place));
  expect(apart.links).toEqual({ [endroit]: 'apart', [place]: 'apart' });
  const joined = editProject(apart, s, {
    link: [
      { from: endroit, to: null },
      { from: place, to: endroit },
    ],
  });
  const codes = reconcileProject(first, s).categories[0].codes;
  const renamed = editProject(first, s, { link: { from: codes[0].key, to: codes[1].key } });
  const moved = editProject(renamed, s, to(place, lieu));
  const states = [p, all, first, apart, joined, renamed, moved];
  for (const before of states) for (const after of states) expect(undone(before, after)).toEqual(before);
});
