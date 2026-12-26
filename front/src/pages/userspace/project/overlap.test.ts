import { ObservationModeEnum, projectOverlap, type ProjectSource } from '@actograph/core';
import { OverlapTally, projectChoice } from './overlap';

it('only excludes a declared Parcours when its time basis supports it', () => {
  const row = { id: 1, name: 'A', meta: { entryMode: 'manual', interface: 'parcours' } };
  expect(projectChoice({ ...row, mode: ObservationModeEnum.Calendar }).parcours).toBe(true);
  expect(projectChoice({ ...row, mode: ObservationModeEnum.Chronometer }).parcours).toBe(false);
});

it('isolates damaged protocols in the selection and keeps the valid ones', () => {
  const choices = ['[', 'null', '[{"id":"a","name":"A","children":[{}]}]', '[{"id":"a","name":"A"}]']
    .map((items, i) => projectChoice({ id: i + 1, name: 'Test', protocol: { items } }));
  expect(choices.map((o) => o.unreadable)).toEqual([true, true, true, undefined]);
  expect(choices.map((o) => o.items.length)).toEqual([0, 0, 0, 1]);
});

const names = ['A', 'B', 'C', 'D', 'E'];
const codes = ['x', 'y', 'z', 'w', 'Y '];
let seed = 7;
const rnd = (n: number) => ((seed = (seed * 1103515245 + 12345) % 2147483648), seed % n);
function source(id: number): ProjectSource {
  const items = Array.from({ length: rnd(4) }, (_, i) => ({
    id: id + '-' + i,
    type: 'category',
    name: names[rnd(names.length)],
    action: rnd(4) ? 'continuous' : 'discrete',
    children: Array.from({ length: rnd(4) }, (_, j) => ({
      id: id + '-' + i + '-' + j,
      type: 'observable',
      name: codes[rnd(codes.length)],
    })),
  }));
  return { id, name: 'c' + id, parcours: false, items } as unknown as ProjectSource;
}

it('gives the same answer as projectOverlap, from a running tally', () => {
  for (let round = 0; round < 60; round++) {
    const all = Array.from({ length: 6 }, (_, i) => source(i + 1));
    const picked = all.filter(() => rnd(2));
    const tally = new OverlapTally();
    picked.forEach((o) => tally.add(o));
    for (const o of all) {
      const included = picked.includes(o);
      const others = picked.filter((x) => x !== o);
      if (!others.length) continue;
      expect(tally.overlap(o, included)).toEqual(projectOverlap(o, others));
    }
  }
});

it('stays fast with 300 chronicles chosen', () => {
  const all = Array.from({ length: 300 }, (_, i) => source(i + 1));
  const tally = new OverlapTally();
  const start = Date.now();
  all.forEach((o) => tally.add(o));
  for (const o of all) tally.overlap(o, true);
  expect(Date.now() - start).toBeLessThan(500);
});
