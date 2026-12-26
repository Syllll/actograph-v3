import { projectOverlap, type ProjectSource } from '@actograph/core';
import { OverlapTally } from './overlap';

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
