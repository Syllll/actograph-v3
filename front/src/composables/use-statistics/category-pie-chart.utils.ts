import { ICategoryStatistics } from '@services/observations/statistics.interface';
import { resolveTotalCategoryDuration } from './statistics-export.utils';

export interface PieChartSegment {
  label: string;
  value: number;
  durationLabel: string;
}

export interface BuildCategoryPieChartDataOptions {
  unaccountedSegmentLabel: string;
  formatDuration: (ms: number) => string;
}

export const CATEGORY_PIE_CHART_BASE_COLORS = [
  '#1976D2',
  '#388E3C',
  '#F57C00',
  '#7B1FA2',
  '#C2185B',
  '#00796B',
  '#0288D1',
  '#5D4037',
];

// Represents the portion of the reference duration not covered by any observable
// (e.g. before the first observable of the category was recorded).
// A pale, low-contrast gray so it reads as "no data" rather than as another
// category. Must be a plain hex string: amCharts5's ColorSet doesn't carry
// alpha, and its CSS rgba() parser rejects spaces after commas, so an rgba()
// value here silently falls through to a wrong color.
export const CATEGORY_PIE_CHART_UNACCOUNTED_COLOR = '#D6D6D6';

/**
 * Filters out observables with no data and orders the rest by descending
 * duration (the pie chart starts at 12 o'clock and draws clockwise, so this
 * ordering puts the largest slice first / at the top). Ties keep their
 * original position in the category. Used by both the data segments and the
 * color list so the two stay aligned.
 */
export function filterAndSortPieChartObservables<
  T extends { onDuration: number; onCount: number },
>(observables: T[]): T[] {
  return observables
    .map((obs, index) => ({ obs, index }))
    .filter(({ obs }) => obs.onDuration > 0 || obs.onCount > 0)
    .sort((a, b) => {
      const durationDiff = (b.obs.onDuration || 0) - (a.obs.onDuration || 0);
      return durationDiff !== 0 ? durationDiff : a.index - b.index;
    })
    .map(({ obs }) => obs);
}

type PieStatsInput = Pick<
  ICategoryStatistics,
  'observables' | 'totalCategoryDuration' | 'observationDuration'
>;

/**
 * Dénominateur du camembert : la durée de référence des statistiques, la même
 * que celle des pourcentages des tableaux et de l'export. Elle comprend le
 * temps de pause quand les pauses sont comptées et l'exclut sinon : le
 * camembert n'a donc jamais de part « Pause », et ses parts concordent avec
 * les autres chiffres dans les deux réglages.
 */
function resolvePieDenominator(stats: PieStatsInput): number {
  return resolveTotalCategoryDuration(stats);
}

/**
 * Duration (ms) of the reference window not covered by any observable's "on"
 * period. This happens e.g. when the first observable of a category is recorded
 * some time after the observation START: that lead time isn't attributable to
 * any observable and must be shown as an empty slice, not silently dropped
 * (which would make the other slices stretch to fill the whole pie).
 */
export function calculateUnaccountedPieDuration(stats: PieStatsInput): number {
  if (!stats.observables || stats.observables.length === 0) {
    return 0;
  }

  const pieDenominator = resolvePieDenominator(stats);
  if (pieDenominator <= 0) {
    return 0;
  }

  const accountedDuration = stats.observables.reduce(
    (sum, obs) => sum + Math.max(0, obs.onDuration || 0),
    0,
  );

  return Math.max(0, pieDenominator - accountedDuration);
}

export function buildCategoryPieChartData(
  stats: PieStatsInput,
  options: BuildCategoryPieChartDataOptions,
): PieChartSegment[] {
  if (!stats.observables || stats.observables.length === 0) {
    return [];
  }

  const pieDenominator = resolvePieDenominator(stats);

  const data = filterAndSortPieChartObservables(stats.observables)
    .map((obs) => {
      const value = pieDenominator > 0 ? (obs.onDuration / pieDenominator) * 100 : 0;
      return {
        label: obs.observableName,
        value,
        durationLabel: options.formatDuration(obs.onDuration || 0),
      };
    });

  if (pieDenominator > 0) {
    const unaccountedDuration = calculateUnaccountedPieDuration(stats);
    if (unaccountedDuration > 0) {
      data.push({
        label: options.unaccountedSegmentLabel,
        value: (unaccountedDuration / pieDenominator) * 100,
        durationLabel: options.formatDuration(unaccountedDuration),
      });
    }
  }

  return data;
}

export function buildCategoryPieChartColors(
  baseColors: string[] = CATEGORY_PIE_CHART_BASE_COLORS,
  hasUnaccountedSegment = false,
): string[] {
  return hasUnaccountedSegment
    ? [...baseColors, CATEGORY_PIE_CHART_UNACCOUNTED_COLOR]
    : [...baseColors];
}
