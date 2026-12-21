import type { IReading } from '../types';
import { getGraphDisplayScope, type ReadingScopeOptions } from '../utils/reading-graph-scope';

/**
 * Align statistics with graph scope: same filtered readings and time bounds.
 */
export function scopeReadingsForStatistics(
  readings: IReading[],
  options?: ReadingScopeOptions,
): {
  scopedReadings: IReading[];
  observationStart: Date | null;
  observationEnd: Date | null;
} {
  const { scopedReadings, bounds } = getGraphDisplayScope(readings, options);

  if (!bounds || scopedReadings.length === 0) {
    return {
      scopedReadings,
      observationStart: null,
      observationEnd: null,
    };
  }

  return {
    scopedReadings,
    observationStart: new Date(bounds.startMs),
    observationEnd: new Date(bounds.endMs),
  };
}
