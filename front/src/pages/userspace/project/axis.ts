export type AxisUnit = 'percent' | 'number' | 'time';

const S = 1000,
  MIN = 60 * S,
  H = 60 * MIN,
  DAY = 24 * H;
const TIMES = [1, 2, 5, 10, 15, 30].flatMap((n) => [n * S, n * MIN]).concat(
  [1, 2, 3, 6, 12].map((n) => n * H),
  [1, 2, 5, 10, 20, 50, 100, 200, 500, 1000].map((n) => n * DAY)
).sort((a, b) => a - b);

/** Round values from 0 to the highest point, which ends the axis: at most `count` steps. */
export function axisTicks(max: number, unit: AxisUnit, count = 5) {
  // Nothing but zeros: there is no scale to read.
  if (!Number.isFinite(max) || max <= 1e-6) return [0];
  const wanted = max / count;
  const power = 10 ** Math.floor(Math.log10(wanted));
  const step =
    (unit === 'time' && wanted >= S / 2 && TIMES.find((t) => t >= wanted)) ||
    [1, 2, 5, 10].map((n) => n * power).find((n) => n >= wanted * (1 - 1e-9)) ||
    10 * power;
  return Array.from({ length: Math.floor(max / step + 1e-9) + 1 }, (_, i) =>
    Number((i * step).toPrecision(12))
  );
}
