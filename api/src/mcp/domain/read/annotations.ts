import { readAnnotations } from '@actograph/core';
import type { Clock } from './times';
import { timeFields } from './times';

/** Annotations du graphe, dans l'ordre du temps. */
export function describeAnnotations(
  meta: unknown,
  clock: Clock,
): Array<Record<string, unknown>> {
  return [...readAnnotations(meta).items]
    .sort((a, b) => a.at - b.at)
    .map((item) => ({
      id: item.id,
      kind: item.kind,
      at: timeFields(item.at, clock),
      ...(item.kind === 'zone' &&
        item.to !== undefined && { to: timeFields(item.to, clock) }),
      ...(item.row && {
        category: item.row.category,
        ...(item.row.observable && { observable: item.row.observable }),
      }),
      text: item.text,
    }));
}
