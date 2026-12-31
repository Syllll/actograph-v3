import { byGap, gapOf } from './gap';

it('measures the gap between the groups that have a mean', () => {
  expect(gapOf([{ mean: 10 }, { mean: null }, { mean: 35 }, { mean: 20 }])).toBe(25);
  expect(gapOf([{ mean: 10 }, { mean: null }])).toBeNull();
});
it('puts the greatest gap first, then keeps the order of the protocol', () => {
  const list = [
    { code: 'own', gap: null },
    { code: 'small', gap: 1 },
    { code: 'same', gap: 0 },
    { code: 'great', gap: 9 },
    { code: 'other', gap: null },
  ];
  expect(byGap(list, (l) => l.gap).map((l) => l.code)).toEqual(['great', 'small', 'same', 'own', 'other']);
  expect(list[0].code).toBe('own');
});
