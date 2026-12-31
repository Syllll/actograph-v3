import { axisTicks } from './axis';

it('graduates up to the highest point with round values', () => {
  expect(axisTicks(51.2, 'percent')).toEqual([0, 20, 40]);
  expect(axisTicks(100, 'percent')).toEqual([0, 20, 40, 60, 80, 100]);
  expect(axisTicks(3.1, 'number')).toEqual([0, 1, 2, 3]);
  expect(axisTicks(0.07, 'number')).toEqual([0, 0.02, 0.04, 0.06]);
  expect(axisTicks(613000, 'time')).toEqual([0, 300000, 600000]);
  expect(axisTicks(5400000, 'time')).toEqual([0, 1800000, 3600000, 5400000]);
  expect(axisTicks(0, 'percent')).toEqual([0]);
  expect(axisTicks(1e-9, 'time')).toEqual([0]);
});
it('never has more steps than asked, whatever the scale', () => {
  for (const unit of ['percent', 'number', 'time'] as const)
    for (let max = 0.001; max < 1e12; max *= 1.7) {
      const ticks = axisTicks(max, unit);
      expect(ticks.length).toBeGreaterThan(1);
      expect(ticks.length).toBeLessThanOrEqual(6);
      expect(ticks[ticks.length - 1]).toBeLessThanOrEqual(max * (1 + 1e-6));
    }
});
