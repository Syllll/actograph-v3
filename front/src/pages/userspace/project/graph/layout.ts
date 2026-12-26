import {
  projectClock,
  type ProjectAnalysis,
  type ProjectDisplay,
  type ProjectRow,
  type ProjectSegment,
  type ProjectCategory,
} from '@actograph/core';
export interface Range {
  startMs: number;
  endMs: number;
}
export const position = (row: ProjectRow, base: ProjectDisplay['base'], ms: number) =>
  base === 'clock' ? projectClock(row.source, ms) : ms;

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
type CategoryView = { rows: ProjectRow[]; protocol: { categories: ProjectCategory[] } };
const defaults = new WeakMap<CategoryView, Set<string>>();
/** What opens on screen: the punctual categories and the first continuous one,
 * plus the first continuous category of any chronicle that would show nothing. */
function defaultCategories(view: CategoryView) {
  let keys = defaults.get(view);
  if (keys) return keys;
  const all = view.protocol.categories;
  const continuous = all.filter((c) => c.kind === 'continuous');
  keys = new Set(all.filter((c) => c.kind === 'discrete').map((c) => c.key));
  if (continuous[0]) keys.add(continuous[0].key);
  for (const row of view.rows) {
    if (continuous.some((c) => keys!.has(c.key) && row.segments[c.key])) continue;
    const first = continuous.find((c) => row.segments[c.key]);
    if (first) keys.add(first.key);
  }
  defaults.set(view, keys);
  return keys;
}
/** A saved choice of the user always wins. */
export function categoryVisible(view: CategoryView, display: ProjectDisplay, cat: ProjectCategory) {
  return display.categories[cat.key]?.visible ?? defaultCategories(view).has(cat.key);
}

/** Names shortened for the screen: what every chronicle shares at the start
 * and the value of the group (already in the group title) are left out. */
export function shortNames(groups: { name: string | null; items: ProjectRow[] }[]) {
  const all = groups.flatMap((g) => g.items.map((row) => ({ row, group: g.name })));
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

/** Height of the time axis drawn under the bands. */
export const AXIS_HEIGHT = 72;

export function axis(width: number, { startMs, endMs }: Range, wide = 0) {
  const left = Math.max(width < 520 ? 94 : 157, wide),
    right = width - 24;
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
  return { left, right, x, ticks };
}
export function layout(
  view: ProjectAnalysis,
  display: ProjectDisplay,
  closed: Set<string | null>,
  unset: string,
  labels?: Map<number, string>
) {
  let y = 10;
  const categories = view.protocol.categories.filter((c) => categoryVisible(view, display, c));
  const groups = [...view.groups];
  if (view.unset.length) groups.push({ key: '', name: unset, items: view.unset });
  const blocks = groups
    .map((g) => ({ ...g, items: g.items.filter((row) => position(row, display.base, 0) !== null) }))
    .filter((g) => g.items.length)
    .map((g) => {
      const top = y;
      y += 30;
      const rows = closed.has(g.key)
        ? []
        : g.items.map((row) => {
            const start = y;
            const bands = [];
            for (const cat of categories) {
              if (!row.segments[cat.key]) continue;
              const mode = cat.kind === 'discrete' ? 'dots' : display.categories[cat.key]?.mode ?? 'frieze';
              const h: number =
                mode === 'dots'
                  ? 12
                  : mode === 'normal'
                  ? Math.max(1, cat.codes.length) * 12
                  : bands.length
                  ? Math.min(display.height, 14)
                  : display.height;
              bands.push({ cat, y, h, mode });
              y += h + 4;
            }
            y = Math.max(y, start + 28) + 9;
            return {
              row,
              y: start,
              height: y - start,
              bands,
              label: labels?.get(row.observationId) ?? row.source.name,
            };
          });
      return { key: g.key, name: g.name, count: g.items.length, y: top, rows };
    });
  return { blocks, height: y };
}

// Geometry is computed only for bands in the viewport. One path per code.
export function paths(
  row: ProjectRow,
  band: { cat: ProjectCategory; y: number; h: number; mode: string },
  display: ProjectDisplay,
  scale: ReturnType<typeof axis>
) {
  const codes = new Map(
    band.cat.codes.map((c, i) => [c.key, { key: c.key, color: c.color, d: '', level: i }])
  );
  const at = (t: number) => Math.round(scale.x(position(row, display.base, t) ?? 0) * 10) / 10;
  let prevY = 0,
    lastEnd = -1,
    lastSession = -1,
    steps = '';
  for (const s of row.segments[band.cat.key]) {
    const item = codes.get(s.code);
    if (!item) continue;
    const x = at(s.start),
      end = s.start === s.end ? x : at(s.end);
    if (x > scale.right || end < scale.left) continue;
    const a = Math.max(x, scale.left),
      w = Math.max(0.6, Math.min(end, scale.right) - a);
    if (band.mode === 'dots')
      item.d += 'M' + (a - 2.6) + ' ' + (band.y + 6) + 'a2.6 2.6 0 1 0 5.2 0a2.6 2.6 0 1 0 -5.2 0';
    else {
      const normal = band.mode === 'normal';
      const y = band.y + (normal ? item.level * 12 + 4 : 0);
      if (normal && s.start === lastEnd && s.session === lastSession)
        steps += 'M' + a + ' ' + prevY + 'V' + y;
      item.d += 'M' + a + ' ' + y + 'h' + w + 'v' + (normal ? 3 : band.h) + 'H' + a + 'Z';
      lastEnd = s.end;
      lastSession = s.session;
      prevY = y;
    }
  }
  return { steps, shapes: [...codes.values()].filter((c) => c.d) };
}
