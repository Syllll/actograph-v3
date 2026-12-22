import { ReadingTypeEnum } from '../../enums';
import type { IReading } from '../../types';
import { normalizeReadingBounds } from '../../utils/observation-graph-meta';
import {
  filterReadingsForGraphDisplay,
  getGraphDisplayTimeBounds,
  isReadingSessionOpen,
} from '../../utils/reading-graph-scope';
import { calculateGeneralStatistics } from '../../statistics/general-statistics';
import { scopeReadingsForStatistics } from '../../statistics/reading-scope';

const at = (iso: string) => new Date(iso);
const reading = (type: ReadingTypeEnum, iso: string, name = 'x'): IReading => ({ type, dateTime: at(iso), name });

describe('readingBounds', () => {
  // Chronique en saisie manuelle : START posé à la création, dates saisies avant.
  const manual = [
    reading(ReadingTypeEnum.START, '2026-12-22T12:00:00Z', 'Début'),
    reading(ReadingTypeEnum.DATA, '2010-01-01T12:00:00Z', 'A'),
    reading(ReadingTypeEnum.DATA, '2015-01-01T12:00:00Z', 'B'),
  ];

  it('normalise l’option : valeur valide, sinon session quelle que soit la saisie', () => {
    expect(normalizeReadingBounds(undefined)).toBe('session');
    expect(normalizeReadingBounds({})).toBe('session');
    // Chronique manuelle créée avant l'option : inchangée sans action.
    expect(normalizeReadingBounds({ entryMode: 'manual' })).toBe('session');
    expect(normalizeReadingBounds({ entryMode: 'manual', readingBounds: 'session' })).toBe('session');
    expect(normalizeReadingBounds({ readingBounds: 'readings' })).toBe('readings');
    expect(normalizeReadingBounds({ readingBounds: 'n’importe quoi' })).toBe('session');
  });

  it('garde les bornes historiques par défaut (non-régression)', () => {
    expect(getGraphDisplayTimeBounds(manual)).toEqual({
      startMs: at('2026-12-22T12:00:00Z').getTime(),
      endMs: at('2026-12-22T12:00:00Z').getTime(),
    });
    expect(filterReadingsForGraphDisplay(manual)).toHaveLength(1);
    expect(getGraphDisplayTimeBounds(manual, { readingBounds: 'session' }))
      .toEqual(getGraphDisplayTimeBounds(manual));
  });

  it('commence au premier relevé en mode readings', () => {
    expect(getGraphDisplayTimeBounds(manual, { readingBounds: 'readings' })).toEqual({
      startMs: at('2010-01-01T12:00:00Z').getTime(),
      endMs: at('2026-12-22T12:00:00Z').getTime(),
    });
    expect(filterReadingsForGraphDisplay(manual, { readingBounds: 'readings' })).toHaveLength(3);
    const scope = scopeReadingsForStatistics(manual, { readingBounds: 'readings' });
    expect(scope.observationStart).toEqual(at('2010-01-01T12:00:00Z'));
  });

  it('compte dans les statistiques les états saisis avant le START', () => {
    const items = [{
      id: 'c', name: 'C', type: 'category', action: 'continuous',
      children: [{ id: 'a', name: 'A', type: 'observable' }, { id: 'b', name: 'B', type: 'observable' }],
    }] as never;
    const classic = calculateGeneralStatistics(manual, items);
    const flexible = calculateGeneralStatistics(manual, items, false, { readingBounds: 'readings' });
    expect(classic.observationDuration).toBe(0);
    expect(flexible.observationDuration).toBe(at('2026-12-22T12:00:00Z').getTime() - at('2010-01-01T12:00:00Z').getTime());
  });

  it('détecte une chronique ouverte après son dernier état', () => {
    expect(isReadingSessionOpen(manual)).toBe(true);
    expect(isReadingSessionOpen([...manual, reading(ReadingTypeEnum.STOP, '2027-01-01T00:00:00Z')])).toBe(false);
    expect(isReadingSessionOpen([reading(ReadingTypeEnum.START, '2020-01-01T00:00:00Z')])).toBe(false);
  });
});
