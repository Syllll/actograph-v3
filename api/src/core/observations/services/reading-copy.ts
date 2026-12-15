import { compareReadingsByTime, type IReading } from '@actograph/core';

/** Preserve equal-time order across the allocation of new database IDs. */
export function readingsForCopy(readings: readonly IReading[]): IReading[] {
  const ordered = [...readings].sort(compareReadingsByTime);
  const mixed = new Set<number>();
  for (let i = 1; i < ordered.length; i++) {
    const previous = ordered[i - 1];
    const current = ordered[i];
    const time = current.dateTime.getTime();
    if (previous.dateTime.getTime() !== time) continue;
    if ((previous.sortOrder == null) === (current.sortOrder == null)) continue;
    const legacy = previous.sortOrder == null ? previous : current;
    if (legacy.id != null) mixed.add(time);
  }

  // Pure legacy groups keep their insertion order. Only mixed groups
  // depend on the relationship between old IDs and explicit positions.
  if (!mixed.size) return ordered;
  return ordered.map((reading, index) =>
    mixed.has(reading.dateTime.getTime())
      ? { ...reading, sortOrder: index }
      : reading,
  );
}
