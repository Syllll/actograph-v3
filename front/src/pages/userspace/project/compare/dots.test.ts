import { dotScale, nearestDot, placeDots } from './dots';

const dots = (values: number[]) =>
  values.map((value, i) => ({ id: i + 1, value }));
it('ends the scale on a round number above the highest value', () => {
  expect([0, 4, 41, 81].map((v) => dotScale(v, false))).toEqual([
    5, 5, 50, 100,
  ]);
  expect([0, 4, 11, 60, 1000].map((v) => dotScale(v, true))).toEqual([
    1, 5, 20, 100, 1000,
  ]);
});
it('stacks the dots that would cover each other around the line', () => {
  const { dots: placed, height } = placeDots(
    dots([50, 50, 50, 90]),
    100,
    110,
    10,
    100
  );
  expect(placed.map((d) => [d.id, d.x, d.y])).toEqual([
    [1, 55, 0],
    [2, 55, 10],
    [3, 55, -10],
    [4, 95, 0],
  ]);
  expect(height).toBe(30);
});
it('keeps every dot within the room it has', () => {
  const { dots: placed, height } = placeDots(
    dots(Array(50).fill(20)),
    100,
    200,
    10,
    60
  );
  expect(placed).toHaveLength(50);
  expect(height).toBeLessThanOrEqual(60);
  expect(new Set(placed.map((d) => d.y)).size).toBe(50);
});
it('finds the nearest dot', () => {
  const { dots: placed } = placeDots(dots([10, 50, 50]), 100, 110, 10, 100);
  expect(nearestDot(placed, 0, 0)?.id).toBe(1);
  expect(nearestDot(placed, 60, 9)?.id).toBe(3);
  expect(nearestDot([], 0, 0)).toBeUndefined();
});
