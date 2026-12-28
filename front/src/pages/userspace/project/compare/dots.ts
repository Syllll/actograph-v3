export interface Dot {
  id: number;
  value: number;
}
export interface PlacedDot extends Dot {
  x: number;
  y: number;
}
/** Right end of the scale of the dots: a round number just above the highest value. */
export function dotScale(max: number, discrete: boolean) {
  if (!discrete)
    return [5, 10, 20, 30, 40, 50, 60, 80].find((v) => v >= max) ?? 100;
  const unit = 10 ** Math.floor(Math.log10(Math.max(max, 1)));
  return [1, 2, 3, 5, 10].map((v) => v * unit).find((v) => v >= max) ?? max;
}
/** One dot per chronicle. Dots that would cover each other are stacked around the line;
 * past `room` pixels they get closer. */
export function placeDots(
  values: Dot[],
  max: number,
  width: number,
  size: number,
  room: number
) {
  const dots: PlacedDot[] = [];
  let first = 0;
  for (const dot of [...values].sort(
    (a, b) => a.value - b.value || a.id - b.id
  )) {
    const x = size / 2 + (dot.value / max) * Math.max(0, width - size);
    while (first < dots.length && dots[first].x <= x - size) first++;
    const taken = new Set(dots.slice(first).map((d) => d.y));
    let level = 0;
    // 0, 1, -1, 2, -2...
    while (taken.has(level)) level = level > 0 ? -level : 1 - level;
    dots.push({ ...dot, x, y: level });
  }
  const levels = Math.max(0, ...dots.map((d) => Math.abs(d.y)));
  const step = levels ? Math.min(size, (room - size) / (2 * levels)) : 0;
  return {
    dots: dots.map((d) => ({ ...d, y: d.y * step })),
    height: 2 * levels * step + size,
  };
}
/** The dot under the pointer, or the nearest one. */
export const nearestDot = (dots: PlacedDot[], x: number, y: number) =>
  dots.reduce<PlacedDot | undefined>(
    (best, d) =>
      !best ||
      (d.x - x) ** 2 + (d.y - y) ** 2 < (best.x - x) ** 2 + (best.y - y) ** 2
        ? d
        : best,
    undefined
  );
