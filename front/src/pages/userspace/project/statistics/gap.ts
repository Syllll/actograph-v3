/** Between the highest and the lowest mean of the groups. None with a single one. */
export function gapOf(groups: { mean: number | null }[]) {
  const means = groups.flatMap((g) => (g.mean === null ? [] : [g.mean]));
  return means.length > 1 ? Math.max(...means) - Math.min(...means) : null;
}
/** Greatest gap first; the order is kept for the others. */
export const byGap = <T>(list: T[], gap: (item: T) => number | null) =>
  list
    .map((item) => ({ item, gap: gap(item) ?? -1 }))
    .sort((a, b) => b.gap - a.gap)
    .map(({ item }) => item);
