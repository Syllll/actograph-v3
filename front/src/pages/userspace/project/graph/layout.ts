import {
  projectClock,
  shortProjectNames,
  type ProjectAnalysis,
  type ProjectDisplay,
  type ProjectRow,
  type ProjectSegment,
} from '@actograph/core';
export interface Range {
  startMs: number;
  endMs: number;
}
export const position = (row: ProjectRow, base: ProjectDisplay['base'], ms: number) =>
  base === 'clock' ? projectClock(row.source, ms) : ms + row.shift;

/** Each chronicle followed by the other codings of its session, never counted. */
export const withCodings = (view: Pick<ProjectAnalysis, 'rows'>, items: ProjectRow[]) =>
  items.flatMap((row) => [
    row,
    ...view.rows.filter((o) => o.status === 'second' && o.secondOf === row.observationId),
  ]);

/** The groups of the graph with every chronicle it can draw. Codings whose
 * reference cannot be drawn yet stay visible, last. */
export function graphGroups(view: ProjectAnalysis, base: ProjectDisplay['base'], unset = '', left = '') {
  const groups = [...view.groups, { key: '', name: unset, items: view.unset }].map((g) => ({
    ...g,
    rows: withCodings(view, g.items),
  }));
  const placed = new Set(groups.flatMap((g) => g.rows));
  const rest = view.rows.filter((o) => o.status === 'second' && !placed.has(o));
  return [...groups, { key: 'left', name: left, items: rest, rows: rest }].flatMap((g) => {
    const drawn = (list: ProjectRow[]) => list.filter((row) => position(row, base, 0) !== null);
    const rows = drawn(g.rows);
    return rows.length ? [{ key: g.key, name: g.name, count: drawn(g.items).length, rows }] : [];
  });
}

/** Multiple categories can start together. Match the effective code before
 * looking up the original observable, including when codes were linked. */
export function recordedName(row: ProjectRow, segment: ProjectSegment) {
  const { periods, itemIds, items } = row.source;
  const period = periods.find(
    ([index, start, , session]) =>
      start === segment.start && session === segment.session && row.codes[index] === segment.code
  );
  if (!period) return;
  const id = itemIds[period[0]];
  return items.flatMap((c) => c.children ?? []).find((x) => x.id === id)?.name;
}

export function bounds(rows: ProjectRow[], base: ProjectDisplay['base']): Range {
  let startMs = Infinity,
    endMs = -Infinity;
  for (const row of rows) {
    const start = position(row, base, 0),
      end = position(row, base, row.source.elapsed);
    if (start === null || end === null) continue;
    startMs = Math.min(startMs, start, end);
    endMs = Math.max(endMs, end, start);
  }
  if (!Number.isFinite(startMs)) startMs = 0;
  return { startMs, endMs: Math.max(startMs + 1, endMs) };
}

/** Names shortened for the screen. Two chronicles of one group never share a label. */
export function shortLabels(groups: { name: string | null; rows: ProjectRow[] }[]) {
  const short = shortProjectNames(groups.flatMap((g) => g.rows.map((row) => row.source.name)));
  return new Map(
    groups.flatMap(({ name, rows }) => {
      const labels = rows.map((row) => short(row.source.name, name ?? ''));
      return rows.map((row, i) => {
        const clash = labels.some((label, j) => i !== j && label === labels[i]);
        return [row.observationId, clash ? row.source.name : labels[i]] as const;
      });
    })
  );
}

/** Height of the time axis drawn under the graphs. */
export const AXIS_HEIGHT = 80;
/** Room on the right of the axis: its last label is slanted and can have seconds. */
const AXIS_END = 36;
/** Room of the title of a group, of a chronicle name above its graph, and between two
 * chronicles. `top`: above everything. */
export interface Heads {
  group: number;
  name: number;
  gap: number;
  top: number;
}
export const EXPORT_HEADS: Heads = { group: 26, name: 24, gap: 14, top: 10 };
/** Under this height of the graphs, in percent, what surrounds them takes less room too. */
export const COMPACT_UNDER = 60;
export function headsFor(percent: number, { narrow = false, printed = false } = {}): Heads {
  const compact = percent < COMPACT_UNDER;
  if (printed) return compact ? { ...EXPORT_HEADS, name: 20, gap: 4 } : EXPORT_HEADS;
  // On a narrow screen, the name and its date are on two lines.
  if (compact) return { group: 36, name: narrow ? 36 : 16, gap: 0, top: 0 };
  return { group: 36, name: narrow ? 48 : 30, gap: 14, top: 0 };
}

/** Largest height, in percent, at which everything fits. `fits` is false when even the
 * smallest one is too tall. `heightAt` never decreases. */
export function fitScale(room: number, heightAt: (percent: number) => number, least: number, step = 5) {
  if (heightAt(least) > room) return { percent: least, fits: false };
  let low = 0,
    high = Math.floor((100 - least) / step);
  while (low < high) {
    const middle = Math.ceil((low + high) / 2);
    if (heightAt(least + middle * step) <= room) low = middle;
    else high = middle - 1;
  }
  return { percent: least + low * step, fits: true };
}

export function axis(width: number, { startMs, endMs }: Range, left: number) {
  const right = Math.max(left + 1, width - AXIS_END);
  const span = Math.max(1, endMs - startMs);
  const x = (t: number) => left + ((t - startMs) / span) * (right - left);
  const spacing = span / Math.max(1, Math.floor((right - left) / 75));
  const step =
    [
      1, 10, 100, 500, 1000, 5000, 10000, 30000, 60000, 120000, 300000, 600000, 1800000, 3600000, 7200000,
      14400000, 43200000, 86400000,
    ].find((n) => n >= spacing) ?? Math.ceil(spacing / 86400000) * 86400000;
  const ticks = [];
  const pad = (n: number) => String(Math.floor(n)).padStart(2, '0');
  for (let t = Math.ceil(startMs / step) * step; t <= endMs; t += step) {
    // A second observer can have started before the first one.
    const ms = Math.abs(t);
    const label =
      (t < 0 ? '-' : '') +
      pad(ms / 3600000) +
      ':' +
      pad((ms % 3600000) / 60000) +
      (step < 60000 ? ':' + pad((ms % 60000) / 1000) : '') +
      (step < 1000 ? '.' + String(ms % 1000).padStart(3, '0') : '');
    ticks.push({ x: x(t), label });
  }
  // What the labels are made of, written next to the name of the axis.
  const unit = step < 1000 ? 'Millisecond' : step < 60000 ? 'Second' : 'Minute';
  return { left, right, startMs, endMs, x, ticks, unit } as const;
}

/** Where each chronicle goes, from the height its own graph needs. */
export function layout(
  view: ProjectAnalysis,
  base: ProjectDisplay['base'],
  closed: Set<string | null>,
  names: { unset: string; left: string },
  heightOf: (row: ProjectRow) => number,
  labels?: Map<number, string>,
  heads = EXPORT_HEADS
) {
  let y = heads.top;
  const shown = new Map(
    view.rows.map((o) => [o.observationId, labels?.get(o.observationId) ?? o.source.name])
  );
  const blocks = graphGroups(view, base, names.unset, names.left).map((g) => {
    const top = y;
    // The only group of a project without groups needs no title.
    const head = g.name === null ? 0 : heads.group;
    y += head + 4;
    const rows = closed.has(g.key)
      ? []
      : g.rows.map((row) => {
          const start = y;
          y += heads.name + heightOf(row) + heads.gap;
          return {
            row,
            y: start,
            graphY: start + heads.name,
            height: y - start,
            label: shown.get(row.observationId) ?? row.source.name,
            reference: row.secondOf ? shown.get(row.secondOf) : undefined,
          };
        });
    return {
      key: g.key,
      name: g.name,
      count: g.count,
      y: top,
      head,
      height: y - top,
      rows,
    };
  });
  return { blocks, height: y };
}
export type GraphRowPlace = ReturnType<typeof layout>['blocks'][number]['rows'][number];

/** Segment under the pointer, or the nearest one. */
export function segmentAt(
  row: ProjectRow,
  category: string,
  base: ProjectDisplay['base'],
  scale: ReturnType<typeof axis>,
  x: number
) {
  let index = 0,
    distance = Infinity;
  row.segments[category]?.forEach((s, i) => {
    const a = scale.x(position(row, base, s.start) ?? 0),
      b = scale.x(position(row, base, s.end) ?? 0);
    const d = Math.max(0, a - x, x - b);
    if (d < distance) {
      index = i;
      distance = d;
    }
  });
  return index;
}

/** Where the arrow of the vertical axis ends, as the graph engine draws it. */
const ARROW = { width: 11, bottom: 31 };
/** Moments of one category to point out, in milliseconds of the chronicle. */
export interface Marks {
  category: string;
  color: string;
  spans: { start: number; end: number }[];
}
/** Outlines of these moments over the line of their category, and of the rest of the
 * time. They are laid over the drawing, which stays as it is. */
export function markPaths(
  row: ProjectRow,
  marks: Marks,
  base: ProjectDisplay['base'],
  scale: ReturnType<typeof axis>,
  { top, height }: { top: number; height: number }
) {
  const inside = (x: number) => Math.min(scale.right, Math.max(scale.left, x));
  const x = (t: number) => scale.x(position(row, base, t) ?? 0);
  const merged: [number, number][] = [];
  for (const { start, end } of marks.spans) {
    let [a, b] = [x(start), x(end)];
    // An event without a duration still has to be seen, as well as a very short one.
    const least = start === end ? 10 : 3;
    if (b - a < least) [a, b] = [(a + b - least) / 2, (a + b + least) / 2];
    if (b <= scale.left || a >= scale.right) continue;
    [a, b] = [inside(a), inside(b)];
    const last = merged[merged.length - 1];
    if (last && a <= last[1]) last[1] = Math.max(last[1], b);
    else merged.push([a, b]);
  }
  const box = ([a, b]: [number, number]) => `M${a} ${top}H${b}V${top + height}H${a}Z`;
  // The vertical axis and its arrow stay clear.
  const { left, right } = scale;
  const clear = Math.max(top, ARROW.bottom);
  let rest = '',
    from = left;
  for (const [a, b] of [...merged, [right, right]]) {
    if (a > from)
      rest +=
        from > left
          ? box([from, a])
          : a > left + ARROW.width
          ? `M${left + ARROW.width} ${top}H${a}V${top + height}H${left + 1}V${clear}H${left + ARROW.width}Z`
          : `M${left + 1} ${clear}H${a}V${top + height}H${left + 1}Z`;
    from = b;
  }
  return { moments: merged.map(box).join(''), rest };
}
