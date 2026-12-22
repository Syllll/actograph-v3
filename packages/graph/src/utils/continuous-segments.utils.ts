import type { IProtocolItem, IReading, ReadingBoundsMode } from '@actograph/core';
import {
  getGraphDisplayTimeBounds,
  getStateEndObservable,
  isReadingSessionOpen,
  ReadingTypeEnum,
  sortCategoryReadingsByTime,
} from '@actograph/core';

/**
 * Nom de l'observable réservé de fin d'état d'une catégorie
 * (`meta.role = 'stateEnd'`), ou `null` si la catégorie n'en a pas.
 */
export function getStateEndObservableName(
  category: Pick<IProtocolItem, 'children'> | null | undefined,
): string | null {
  const name = getStateEndObservable(category as { children?: IProtocolItem[] } | null)?.name;
  return typeof name === 'string' && name ? name : null;
}

/** Vrai pour un relevé DATA qui marque la fin explicite d'un état. */
export function isStateEndReading(
  reading: IReading | undefined,
  endObservableName: string | null | undefined,
): boolean {
  return !!endObservableName &&
    reading?.type === ReadingTypeEnum.DATA &&
    reading.name === endObservableName;
}

function getReadingTimeMs(reading: IReading): number {
  return new Date(reading.dateTime).getTime();
}

function sortReadingsByTime(readings: IReading[]): IReading[] {
  return [...readings]
    .filter((reading) => Number.isFinite(getReadingTimeMs(reading)))
    .sort((a, b) => getReadingTimeMs(a) - getReadingTimeMs(b));
}

/** Global STOP markers injected into every continuous category. */
export function extractSessionBoundaryReadings(readings: IReading[]): IReading[] {
  return sortReadingsByTime(readings).filter(
    (reading) => reading.type === ReadingTypeEnum.STOP,
  );
}

/** Nom du STOP synthétique qui prolonge les états ouverts jusqu'à la fin de l'axe. */
export const OPEN_STATE_AXIS_END_NAME = '__open-state-axis-end__';

/**
 * Bornes `readings` : quand aucun STOP ne suit le dernier état de la
 * chronique, renvoie un STOP synthétique (sans identifiant, jamais enregistré)
 * à la fin de l'axe, pour que le dernier état de chaque catégorie continue y
 * soit prolongé. `null` en bornes `session` (rendu historique) ou si la
 * chronique est close.
 */
export function buildOpenStateAxisEndReading(
  readings: IReading[],
  readingBounds: ReadingBoundsMode | undefined,
  /** Fin de l'axe X (marge jusqu'à maintenant, fin d'unité), si plus tardive. */
  axisEndMs?: number | null,
): IReading | null {
  if (readingBounds !== 'readings' || !isReadingSessionOpen(readings)) return null;
  const bounds = getGraphDisplayTimeBounds(readings, { readingBounds });
  if (!bounds) return null;
  const endMs = typeof axisEndMs === 'number' && Number.isFinite(axisEndMs)
    ? Math.max(bounds.endMs, axisEndMs)
    : bounds.endMs;
  return {
    type: ReadingTypeEnum.STOP,
    name: OPEN_STATE_AXIS_END_NAME,
    dateTime: new Date(endMs),
  };
}

/**
 * Merges category DATA readings with global STOP markers and trims
 * entries before the first DATA (e.g. leading STOP markers).
 */
export function mergeContinuousCategoryReadings(
  categoryDataReadings: IReading[],
  sessionBoundaryReadings: IReading[],
  /** Fin explicite : à instant égal, elle passe avant l'état (`compareStateEndFirst`). */
  endObservableName: string | null = null,
): IReading[] {
  const merged = sortCategoryReadingsByTime(
    sortReadingsByTime([...categoryDataReadings, ...sessionBoundaryReadings]),
    endObservableName,
  );
  const firstDataIndex = merged.findIndex(
    (reading) => reading.type === ReadingTypeEnum.DATA,
  );
  if (firstDataIndex === -1) {
    return [];
  }
  return firstDataIndex > 0 ? merged.slice(firstDataIndex) : merged;
}

/** True when a DATA reading starts a new session without bridging the previous segment. */
export function isNewSessionWithoutBridge(
  reading: IReading,
  previousReading: IReading | undefined,
): boolean {
  return (
    reading.type === ReadingTypeEnum.DATA &&
    previousReading?.type === ReadingTypeEnum.STOP
  );
}

/** True when a consecutive STOP should be skipped during continuous rendering. */
export function shouldSkipConsecutiveStop(
  reading: IReading,
  previousReading: IReading | undefined,
): boolean {
  return (
    reading.type === ReadingTypeEnum.STOP &&
    previousReading?.type === ReadingTypeEnum.STOP
  );
}

/** True when a reading should not draw geometry in the continuous normal loop. */
export function shouldSkipInContinuousDraw(
  reading: IReading,
  previousReading: IReading | undefined,
): boolean {
  if (shouldSkipConsecutiveStop(reading, previousReading)) {
    return true;
  }
  return (
    reading.type === ReadingTypeEnum.PAUSE_START ||
    reading.type === ReadingTypeEnum.PAUSE_END
  );
}

/**
 * Returns indices where a new continuous segment starts (first DATA, then each
 * DATA after STOP without bridge). Pauses do not split segments.
 */
export function getContinuousSegmentStartIndices(readings: readonly IReading[]): number[] {
  const firstDataIndex = readings.findIndex(
    (reading) => reading.type === ReadingTypeEnum.DATA,
  );
  if (firstDataIndex === -1) {
    return [];
  }

  const starts: number[] = [firstDataIndex];

  for (let i = firstDataIndex + 1; i < readings.length; i++) {
    const reading = readings[i];
    const previousReading = readings[i - 1];
    if (!reading) {
      continue;
    }

    if (shouldSkipInContinuousDraw(reading, previousReading)) {
      continue;
    }

    if (isNewSessionWithoutBridge(reading, previousReading)) {
      starts.push(i);
    }
  }

  return starts;
}

/**
 * Consecutive DATA pairs within the same continuous segment (no bridge across
 * STOP). Pauses are ignored and do not break pairing. Used for background and
 * frieze rendering.
 *
 * The last DATA of a segment is also paired with the first STOP after it
 * (the stop that actually ends the activity). Later consecutive STOPs from
 * other sessions are ignored, matching shouldSkipConsecutiveStop on the
 * normal trace.
 */
export function iterContinuousDataPairs(
  readings: readonly IReading[],
  options?: { endObservableName?: string | null },
): Array<{ from: IReading; to: IReading }> {
  const endObservableName = options?.endObservableName;
  // Fin explicite : un relevé de fin termine l'état précédent (il reste la
  // borne `to` de la paire) et rien n'est dessiné jusqu'au relevé suivant.
  // À instant égal, la fin passe avant l'état, quel que soit l'ordre de
  // saisie. Sans observable de fin, les paires sont exactement celles d'avant.
  if (!endObservableName) return iterAllContinuousDataPairs(readings);
  const pairs = iterAllContinuousDataPairs(sortCategoryReadingsByTime(readings, endObservableName));
  return pairs.filter(({ from }) => !isStateEndReading(from, endObservableName));
}

function iterAllContinuousDataPairs(
  readings: readonly IReading[],
): Array<{ from: IReading; to: IReading }> {
  const starts = getContinuousSegmentStartIndices(readings);
  const pairs: Array<{ from: IReading; to: IReading }> = [];

  for (let s = 0; s < starts.length; s++) {
    const segmentStartIdx = starts[s]!;
    const segmentEndIdx = s + 1 < starts.length ? starts[s + 1]! : readings.length;
    const segmentReadings = readings.slice(segmentStartIdx, segmentEndIdx);
    const dataInSegment = segmentReadings.filter(
      (reading) => reading.type === ReadingTypeEnum.DATA,
    );

    for (let i = 0; i < dataInSegment.length - 1; i++) {
      pairs.push({ from: dataInSegment[i]!, to: dataInSegment[i + 1]! });
    }

    const lastData = dataInSegment[dataInSegment.length - 1];
    if (lastData) {
      let lastDataIndex = -1;
      for (let i = segmentReadings.length - 1; i >= 0; i--) {
        if (segmentReadings[i]?.type === ReadingTypeEnum.DATA) {
          lastDataIndex = i;
          break;
        }
      }
      const boundary = segmentReadings
        .slice(lastDataIndex + 1)
        .find((reading) => reading.type === ReadingTypeEnum.STOP);
      if (boundary) {
        pairs.push({ from: lastData, to: boundary });
      }
    }
  }

  return pairs;
}
