import { ProjectAnalysis, ProjectRow, ProjectSegment, sessionShift } from './analysis';
import { check } from './model';

interface Difference {
  a: string;
  b: string;
  start: number;
  end: number;
}

/** Integer seconds on the elapsed axis. A ten-day gap allocates no samples. */
function samples(row: ProjectRow, key: string, shift = 0) {
  const source = row.segments[key];
  const result: ProjectSegment[] = [];
  let i = 0;
  const pauses = row.source.pauses;
  const add = (s: ProjectSegment, start: number, end: number) => {
    start = Math.ceil((start + shift) / 1000);
    end = Math.ceil((end + shift) / 1000);
    if (start < end) result.push({ ...s, start, end });
  };
  for (const s of source) {
    let start = s.start;
    if (row.time(row.source.elapsed) !== row.source.elapsed) {
      while (i < pauses.length && pauses[i][1] <= start) i++;
      for (let j = i; j < pauses.length && pauses[j][0] < s.end; j++) {
        add(s, start, pauses[j][0]);
        start = Math.max(start, pauses[j][1]);
      }
    }
    add(s, start, s.end);
  }
  return result;
}

function directional(x: ProjectSegment[], y: ProjectSegment[], tol: number) {
  const rows = new Map<string, number>(),
    cols = new Map<string, number>();
  const diff: Difference[] = [];
  let j = 0,
    n = 0,
    ok = 0;
  for (const a of x) {
    while (j < y.length && y[j].end <= a.start) j++;
    for (let i = j; i < y.length && y[i].start < a.end; i++) {
      const b = y[i];
      let start = Math.max(a.start, b.start),
        end = Math.min(a.end, b.end);
      const length = end - start;
      n += length;
      rows.set(a.code, (rows.get(a.code) ?? 0) + length);
      if (a.code === b.code) start = end;
      else if (tol) {
        // On this intersection b is constant. Only its nearest matching
        // neighbours can turn a prefix or suffix into agreement.
        for (let l = i - 1; l >= 0 && y[l].end + tol > start && y[l].session === b.session; l--) {
          if (y[l].code === a.code) {
            start = y[l].end + tol;
            break;
          }
        }
        for (
          let r = i + 1;
          r < y.length && y[r].start - tol < end && y[r].session === b.session;
          r++
        ) {
          if (y[r].code === a.code) {
            end = y[r].start - tol;
            break;
          }
        }
      }
      const bad = Math.max(0, end - start);
      ok += length - bad;
      cols.set(a.code, (cols.get(a.code) ?? 0) + length - bad);
      if (bad) {
        cols.set(b.code, (cols.get(b.code) ?? 0) + bad);
        const last = diff[diff.length - 1];
        if (last && last.end === start && last.a === a.code && last.b === b.code) last.end = end;
        else diff.push({ a: a.code, b: b.code, start, end });
      }
    }
  }
  const expected = [...rows].reduce((s, [key, count]) => s + count * (cols.get(key) ?? 0), 0);
  return {
    n,
    diff,
    po: n ? ok / n : null,
    k: expected === n * n ? null : (ok * n - expected) / (n * n - expected),
  };
}

export function projectAgreement(a: ProjectAnalysis, key: string, secondId: number, tolerance = 0) {
  check(Number.isInteger(tolerance) && tolerance >= 0 && tolerance <= 60 && key.startsWith('cc'));
  const second = a.rows.find((o) => o.observationId === secondId && o.status === 'second');
  const first = a.rows.find(
    (o) => o.observationId === second?.secondOf && o.source.status === 'ready',
  );
  if (!second?.segments[key] || !first?.segments[key]) return null;
  const clock = sessionShift(first.source, second.source) !== null;
  const x = samples(first, key),
    y = samples(second, key, second.shift);
  const p = directional(x, y, tolerance),
    q = directional(y, x, tolerance);
  const pairs = new Map<string, { a: string; b: string; duration: number; count: number }>();
  for (const { a, b, start, end } of p.diff) {
    const pair = { a, b, duration: 0, count: 0 };
    const item = pairs.get(a + '/' + b) ?? pair;
    item.duration += end - start;
    item.count++;
    pairs.set(a + '/' + b, item);
  }
  // An observable missing from one protocol can only be a difference.
  const codes = a.protocol.categories.find((c) => c.key === key)?.codes ?? [];
  const onlyOne = codes.flatMap(({ key: code, name }) => {
    const owners = [first, second].filter((o) => o.codes.includes(code));
    return owners.length === 1 ? [{ name, observationId: owners[0].observationId }] : [];
  });
  return {
    onlyOne,
    n: p.n,
    alignment: clock ? ('clock' as const) : ('elapsed' as const),
    codedByBothMs: p.n * 1000,
    observedMs: first.duration,
    po: p.po === null || q.po === null ? null : (p.po + q.po) / 2,
    k: p.k === null || q.k === null ? null : (p.k + q.k) / 2,
    diff: p.diff,
    top: [...pairs.values()].sort((a, b) => b.duration - a.duration).slice(0, 5),
    reference: x,
    second: y,
  };
}
