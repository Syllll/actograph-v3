import {
  projectClock,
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

/** Names shortened for the screen: what every chronicle shares at the start
 * and the value of the group (already in the group title) are left out. */
export function shortNames(groups: { name: string | null; rows: ProjectRow[] }[]) {
  const all = groups.flatMap((g) => g.rows.map((row) => ({ row, group: g.name })));
  const names = all.map((o) => o.row.source.name);
  const result = new Map(all.map((o) => [o.row.observationId, o.row.source.name]));
  if (all.length < 2) return result;
  let common = names[0];
  for (const name of names) {
    let i = 0;
    while (i < common.length && i < name.length && common[i] === name[i]) i++;
    common = common.slice(0, i);
  }
  const cut = common.lastIndexOf(', ') + 2;
  const prefix = cut > 1 ? cut : 0;
  const escape = (v: string) => v.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const short = all.map(({ row, group }) => {
    let name = row.source.name.slice(prefix);
    if (group) {
      const value = new RegExp('(^|, )' + escape(group.trim()) + '(?=,|$)', 'iu');
      const without = name.replace(value, '').replace(/^, /, '');
      if (without) name = without;
    }
    return name === row.source.name ? name : name.charAt(0).toUpperCase() + name.slice(1);
  });
  // Two chronicles of one group must never end up with the same label.
  const seen = new Set<string>();
  const clash = all.some(({ group }, i) => {
    const key = group + '|' + short[i];
    return seen.size === seen.add(key).size;
  });
  if (!clash) all.forEach((o, i) => result.set(o.row.observationId, short[i]));
  return result;
}

/** Height of the time axis drawn under the graphs. */
export const AXIS_HEIGHT = 72;
/** Room of the chronicle name above its graph. */
export const NAME_HEIGHT = 24;

export function axis(width: number, { startMs, endMs }: Range, left: number) {
  const right = Math.max(left + 1, width - 24);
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
    const label =
      Math.floor(t / 3600000) +
      ':' +
      pad((t % 3600000) / 60000) +
      (step < 60000 ? ':' + pad((t % 60000) / 1000) : '') +
      (step < 1000 ? '.' + String(t % 1000).padStart(3, '0') : '');
    ticks.push({ x: x(t), label });
  }
  return { left, right, startMs, endMs, x, ticks };
}

/** Where each chronicle goes, from the height its own graph needs. */
export function layout(
  view: ProjectAnalysis,
  base: ProjectDisplay['base'],
  closed: Set<string | null>,
  names: { unset: string; left: string },
  heightOf: (row: ProjectRow) => number,
  labels?: Map<number, string>
) {
  let y = 10;
  const shown = new Map(view.rows.map((o) => [o.observationId, labels?.get(o.observationId) ?? o.source.name]));
  const blocks = graphGroups(view, base, names.unset, names.left).map((g) => {
      const top = y;
      y += 30;
      const rows = closed.has(g.key)
        ? []
        : g.rows.map((row) => {
            const start = y;
            y += NAME_HEIGHT + heightOf(row) + 14;
            return {
              row,
              y: start,
              height: y - start,
              label: shown.get(row.observationId) ?? row.source.name,
              reference: row.secondOf ? shown.get(row.secondOf) : undefined,
            };
          });
      return { key: g.key, name: g.name, count: g.count, y: top, rows };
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
