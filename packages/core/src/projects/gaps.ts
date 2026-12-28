import { ProjectAnalysis } from './analysis';

/** When a difference between two groups is called clear. */
export const PROJECT_GAP = {
  /** Chronicles needed in each group. */
  size: 3,
  /** Percentage points between the two closest values. */
  points: 3,
  /** Times per hour between the two closest values. */
  rate: 1,
  /** From this size in both groups, one exception in ten is accepted. */
  exceptionsFrom: 10,
  exceptionShare: 0.1,
};
export interface ProjectGapSide {
  key: string | null;
  name: string | null;
  values: { observationId: number; value: number }[];
  /** Over every value. */
  min: number;
  max: number;
  mean: number;
}
/** Two groups whose values do not mix. */
export interface ProjectGapPair {
  high: ProjectGapSide;
  low: ProjectGapSide;
  /** Between the two closest values. */
  distance: number;
  /** Accepted exceptions, always named on screen. */
  exceptions: number[];
}
export interface ProjectGap {
  category: string;
  code: string;
  /** Times per hour instead of a share of the observed time. */
  discrete: boolean;
  /** The groups that have the observable, in the order the user gave them. */
  sides: ProjectGapSide[];
  /** A landmark, not a verdict: `few` when no two groups are large enough. */
  status: 'clear' | 'flat' | 'few';
  /** The values of two large enough groups cross. */
  crossing: boolean;
  /** Every pair of groups that do not mix, the most separated first. */
  pairs: ProjectGapPair[];
}

/** Distance between the closest values of two groups, once the exceptions that are
 * needed and accepted are set aside. */
function separation(high: ProjectGapSide, low: ProjectGapSide) {
  const a = [...high.values].sort((x, y) => x.value - y.value);
  const b = [...low.values].sort((x, y) => y.value - x.value);
  const enough = Math.min(a.length, b.length) >= PROJECT_GAP.exceptionsFrom;
  const allowed = (n: number) => (enough ? Math.floor(n * PROJECT_GAP.exceptionShare) : 0);
  return (least: number) => {
    let best: { distance: number; exceptions: number[] } | undefined;
    for (let i = 0; i <= allowed(a.length); i++)
      for (let j = 0; j <= allowed(b.length); j++) {
        const distance = a[i].value - b[j].value;
        const exceptions = [...a.slice(0, i), ...b.slice(0, j)].map((v) => v.observationId);
        // Shares are divisions: three exact points can be stored as 2.9999999999999996.
        if (distance < least - 1e-9) continue;
        // As few exceptions as possible, then the widest distance.
        if (
          !best ||
          exceptions.length < best.exceptions.length ||
          (exceptions.length === best.exceptions.length && distance > best.distance)
        )
          best = { distance, exceptions };
      }
    return best;
  };
}

/**
 * What separates the groups, observable by observable. A chronicle whose protocol
 * does not have the observable has no value, never zero. Exact values are compared:
 * only the display rounds them.
 */
export function projectGaps(view: ProjectAnalysis): ProjectGap[] {
  const names = new Map(view.groups.map((g) => [g.key, g.name]));
  const kinds = new Map(view.protocol.categories.map((c) => [c.key, c.kind]));
  return view.lines.map((line) => {
    const discrete = kinds.get(line.category) === 'discrete';
    const sides = (discrete ? line.rates : line.shares).flatMap((s): ProjectGapSide[] => {
      const values = s.values.flatMap(({ observationId, value }) =>
        value === null ? [] : [{ observationId, value }],
      );
      if (!values.length) return [];
      const all = values.map((v) => v.value);
      return [
        {
          key: s.key,
          name: names.get(s.key) ?? null,
          values,
          min: Math.min(...all),
          max: Math.max(...all),
          mean: all.reduce((x, y) => x + y, 0) / all.length,
        },
      ];
    });
    const gap: ProjectGap = {
      category: line.category,
      code: line.code,
      discrete,
      sides,
      status: 'few',
      crossing: false,
      pairs: [],
    };
    const big = sides.filter((s) => s.values.length >= PROJECT_GAP.size);
    if (big.length < 2) return gap;
    gap.status = 'flat';
    gap.crossing = big.some((x) => big.some((y) => x !== y && x.min <= y.max && y.min <= x.max));
    for (const high of big)
      for (const low of big) {
        // Not from the means: one accepted exception can reverse them.
        if (high === low) continue;
        const found = separation(high, low)(discrete ? PROJECT_GAP.rate : PROJECT_GAP.points);
        if (found) gap.pairs.push({ high, low, ...found });
      }
    gap.pairs.sort((a, b) => b.distance - a.distance);
    if (gap.pairs.length) gap.status = 'clear';
    return gap;
  });
}

/** Only when the user asks for this order: time first, from the most separated groups,
 * then frequencies. The order of the protocol is kept otherwise. */
export const sortProjectGaps = (gaps: ProjectGap[]) =>
  [...gaps].sort(
    (a, b) =>
      Number(a.discrete) - Number(b.discrete) ||
      (b.pairs[0]?.distance ?? 0) - (a.pairs[0]?.distance ?? 0),
  );
