import { ReadingTypeEnum, ProtocolItemActionEnum } from '../enums';
import { IReading, IProtocolItem, IPeriod, IObservableStatistics, ICategoryStatistics } from '../types';
import {
  calculatePausePeriods,
  calculatePauseOverlap,
  calculateReferenceDuration,
  sumPeriodDurations,
} from './period-calculator';
import { isStateEndObservable } from '../utils/observation-graph-meta';
import { sortCategoryReadingsByTime } from '../utils/reading-order';
import { calculateSessionGaps } from '../utils/reading-sessions';
import { getGraphDisplayTimeBounds } from '../utils/reading-graph-scope';

/**
 * Relevés qui délimitent les états d'une catégorie continue : ses relevés DATA
 * (hors commentaires `#…`) et les STOP. Comme dans le graphe
 * (`iterContinuousDataPairs`), un STOP clôt l'état en cours ; la session
 * suivante ne le reprend pas : rien n'est « on » avant le prochain relevé de
 * la catégorie. À instant égal, l'ordre reçu est gardé (relevés triés par
 * `compareReadingsByTime`), la fin explicite passant avant l'état.
 */
export function selectCategoryBoundaryReadings(
  readings: IReading[],
  categoryObservableNames: string[],
  stateEndName: string | null,
): IReading[] {
  return sortCategoryReadingsByTime(
    filterOutComments(readings).filter(
      (r) =>
        r.type === ReadingTypeEnum.STOP ||
        (r.type === ReadingTypeEnum.DATA &&
          (categoryObservableNames.length === 0 ||
            categoryObservableNames.includes(r.name || ''))),
    ),
    stateEndName,
  );
}

/**
 * Observables d'une catégorie vus par les statistiques :
 * - `stateObservables` : les états, une ligne de statistique chacun ;
 * - `terminatorNames` : tous les noms qui terminent l'état en cours, y compris
 *   l'observable de fin explicite (`meta.role = 'stateEnd'`). Un relevé de fin
 *   clôt l'état précédent mais n'est jamais compté comme un état.
 *
 * Sans observable de fin, les deux listes portent les mêmes observables :
 * comportement historique inchangé.
 */
export function splitCategoryObservables(category: IProtocolItem): {
  stateObservables: IProtocolItem[];
  terminatorNames: string[];
  /** Nom de l'observable de fin, `null` sans fin explicite. */
  stateEndName: string | null;
} {
  const children = category.children || [];
  return {
    stateObservables: children.filter((child) => !isStateEndObservable(child)),
    terminatorNames: children.map((child) => child.name || ''),
    stateEndName: children.find((child) => isStateEndObservable(child))?.name || null,
  };
}

/**
 * Filter out comment readings (DATA readings with name starting with "#")
 * Comments should not be included in statistics calculations
 */
function filterOutComments(readings: IReading[]): IReading[] {
  return readings.filter(
    (r) => !(r.type === ReadingTypeEnum.DATA && r.name?.startsWith('#'))
  );
}

/**
 * Calculate durations when an observable was "on" for CONTINUOUS categories
 * Rule: Observable is "on" from the moment it appears until another observable
 * of the same category appears. Exception: during pauses, all observables are "off"
 */
export function calculateContinuousObservableDurations(
  observableName: string,
  categoryObservableNames: string[],
  readings: IReading[],
  pausePeriods: IPeriod[],
  observationEnd: Date,
  includePauses = false,
  /** Fin explicite : à instant égal, elle passe avant l'état (`compareStateEndFirst`). */
  stateEndName: string | null = null,
): { onDuration: number; onCount: number } {
  let onDuration = 0;
  let onCount = 0;
  let currentStart: Date | null = null;
  let currentObservable: string | null = null;

  // Relevés de la catégorie (hors commentaires) et STOP : un STOP clôt l'état.
  const relevantReadings = selectCategoryBoundaryReadings(
    readings,
    categoryObservableNames.length === 0 ? [observableName] : categoryObservableNames,
    stateEndName,
  );

  // Process readings chronologically
  for (const reading of relevantReadings) {
    const readingTime = reading.dateTime;
    const readingName = reading.type === ReadingTypeEnum.DATA ? reading.name || '' : '';

    // If we were tracking THIS observable, end its period when any new reading appears
    if (currentStart && currentObservable === observableName) {
      const periodDuration = readingTime.getTime() - currentStart.getTime();
      
      let effectiveDuration = periodDuration;
      if (!includePauses && periodDuration > 0) {
        const pauseOverlap = calculatePauseOverlap(
          currentStart,
          readingTime,
          pausePeriods,
        );
        effectiveDuration = Math.max(0, periodDuration - pauseOverlap);
      }
      onDuration += effectiveDuration;
      
      currentStart = null;
      currentObservable = null;
    }

    // If this reading is for our observable, start tracking it
    if (readingName === observableName) {
      currentStart = readingTime;
      currentObservable = readingName;
      onCount++;
    }
  }

  // Handle case where observable is still "on" at the end
  if (currentStart && currentObservable === observableName) {
    const periodDuration = observationEnd.getTime() - currentStart.getTime();
    let effectiveDuration = periodDuration;
    if (!includePauses) {
      const pauseOverlap = calculatePauseOverlap(
        currentStart,
        observationEnd,
        pausePeriods,
      );
      effectiveDuration = Math.max(0, periodDuration - pauseOverlap);
    }
    onDuration += effectiveDuration;
  }

  return { onDuration, onCount };
}

/**
 * Relevés DATA notés à l'instant exact où leur séance se termine : le STOP les
 * suit au même instant, ou aucune séance ne suit `observationEnd`. `readings`
 * est dans l'ordre de l'application.
 */
export function findReadingsAtSessionEnd(
  readings: readonly IReading[],
  observationEnd: Date,
): Set<IReading> {
  const atEnd = new Set<IReading>();
  let stopMs: number | null = null;
  for (let i = readings.length - 1; i >= 0; i--) {
    const reading = readings[i];
    const timestamp = reading.dateTime.getTime();
    if (reading.type === ReadingTypeEnum.STOP) {
      stopMs = timestamp;
    } else if (reading.type === ReadingTypeEnum.START) {
      stopMs = null;
    } else if (
      reading.type === ReadingTypeEnum.DATA &&
      (timestamp === stopMs || timestamp === observationEnd.getTime())
    ) {
      atEnd.add(reading);
    }
  }
  return atEnd;
}

/**
 * Count DATA activations for an observable that fall inside the given periods.
 * A reading counts in [start, end[, so that two consecutive periods never count
 * it twice. Nothing follows the readings of `closingReadings` in their session:
 * they belong to the period that ends with them, ]start, end].
 */
export function countObservableActivationsInPeriods(
  readings: IReading[],
  observableName: string,
  periods: IPeriod[],
  closingReadings?: ReadonlySet<IReading>,
): number {
  if (periods.length === 0) {
    return 0;
  }

  return filterOutComments(readings).filter((reading) => {
    if (reading.type !== ReadingTypeEnum.DATA || reading.name !== observableName) {
      return false;
    }

    const timestamp = reading.dateTime.getTime();
    const closing = closingReadings?.has(reading) ?? false;
    return periods.some((period) => closing
      ? timestamp > period.start.getTime() && timestamp <= period.end.getTime()
      : timestamp >= period.start.getTime() && timestamp < period.end.getTime());
  }).length;
}

/**
 * Calculate count of occurrences for DISCRETE (one-shot) categories
 * Rule: Only count occurrences, no duration calculation
 */
export function calculateDiscreteObservableCount(
  observableName: string,
  readings: IReading[],
): number {
  return filterOutComments(readings).filter(
    (r) =>
      r.type === ReadingTypeEnum.DATA && r.name === observableName,
  ).length;
}

/**
 * Find periods where an observable was in a specific state
 * For continuous categories: observable is "on" from when it appears until
 * another observable of the same category appears, or a STOP (as in the graph).
 * A state still open at the end lasts until `observationEnd` (the end of the
 * chronicle: last STOP, or last reading when no STOP closes it), as in the
 * general statistics.
 *
 * @param readings - All readings from the observation
 * @param observableName - Name of the observable to find periods for
 * @param categoryObservableNames - Names of all observables in the same category (to know when our observable stops)
 * @param observationEnd - End of the chronicle; defaults to the graph bounds of `readings`
 */
export function findObservablePeriods(
  readings: IReading[],
  observableName: string,
  categoryObservableNames: string[] = [],
  /** Fin explicite : à instant égal, elle passe avant l'état (`compareStateEndFirst`). */
  stateEndName: string | null = null,
  observationEnd: Date | null = null,
): IPeriod[] {
  const periods: IPeriod[] = [];

  // Relevés de la catégorie (hors commentaires) et STOP : un STOP clôt l'état.
  const relevantReadings = selectCategoryBoundaryReadings(
    readings,
    categoryObservableNames,
    stateEndName,
  );

  let currentStart: Date | null = null;
  let currentObservable: string | null = null;

  for (const reading of relevantReadings) {
    const readingTime = reading.dateTime;
    const readingName = reading.type === ReadingTypeEnum.DATA ? reading.name || '' : '';

    // If we were tracking our observable, end its period when another reading appears
    if (currentStart && currentObservable === observableName) {
      periods.push({
        start: currentStart,
        end: readingTime,
      });
      currentStart = null;
      currentObservable = null;
    }

    // Start tracking this observable if it's the one we're looking for
    if (readingName === observableName) {
      currentStart = readingTime;
      currentObservable = readingName;
    }
  }

  // Still "on" at the end: the state lasts until the end of the chronicle.
  if (currentStart && currentObservable === observableName) {
    const endMs = observationEnd
      ? observationEnd.getTime()
      : getGraphDisplayTimeBounds(readings)?.endMs ?? currentStart.getTime();
    if (endMs > currentStart.getTime()) {
      periods.push({ start: currentStart, end: new Date(endMs) });
    }
  }

  return periods;
}

/**
 * Calculate category statistics
 */
export function calculateCategoryStatistics(
  category: IProtocolItem,
  readings: IReading[],
  observationStart: Date,
  observationEnd: Date,
  includePauses = true,
  options: { includeSessionGaps?: boolean } = {},
): ICategoryStatistics {
  const sortedReadings = [...readings].sort(
    (a, b) => a.dateTime.getTime() - b.dateTime.getTime()
  );
  
  const pausePeriods = calculatePausePeriods(sortedReadings);
  const pauseDuration = pausePeriods.reduce(
    (sum, period) => sum + (period.end.getTime() - period.start.getTime()),
    0
  );
  
  const sessionGaps = calculateSessionGaps(sortedReadings);
  const totalDuration = calculateReferenceDuration(
    { start: observationStart, end: observationEnd },
    includePauses ? [] : pausePeriods,
    options.includeSessionGaps === false ? sessionGaps : [],
  );

  const { stateObservables: observables, terminatorNames, stateEndName } = splitCategoryObservables(category);
  const isContinuous = !category.action || category.action === ProtocolItemActionEnum.Continuous;

  const observableStats: IObservableStatistics[] = observables.map((observable) => {
    if (isContinuous) {
      const durations = calculateContinuousObservableDurations(
        observable.name,
        terminatorNames,
        sortedReadings,
        pausePeriods,
        observationEnd,
        includePauses,
        stateEndName,
      );

      return {
        observableId: observable.id,
        observableName: observable.name,
        onDuration: durations.onDuration,
        onPercentage: totalDuration > 0 ? (durations.onDuration / totalDuration) * 100 : 0,
        onCount: durations.onCount,
      };
    } else {
      const count = calculateDiscreteObservableCount(observable.name, sortedReadings);
      return {
        observableId: observable.id,
        observableName: observable.name,
        onDuration: 0,
        onPercentage: 0,
        onCount: count,
      };
    }
  });

  const totalCategoryDuration = observableStats.reduce(
    (sum, obs) => sum + obs.onDuration,
    0
  );

  return {
    categoryId: category.id,
    categoryName: category.name,
    observables: observableStats,
    pauseDuration,
    ...(sessionGaps.length > 0 ? { sessionGapDuration: sumPeriodDurations(sessionGaps) } : {}),
    totalCategoryDuration,
    observationDuration: totalDuration,
  };
}

