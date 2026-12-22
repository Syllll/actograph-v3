import { ReadingTypeEnum } from '../../enums';
import type { IReading } from '../../types';
import { normalizeOpenStateEnd } from '../../utils/observation-graph-meta';
import {
  filterReadingsForGraphDisplay,
  findReadingsBeforeStart,
  getGraphDisplayTimeBounds,
  isReadingSessionOpen,
} from '../../utils/reading-graph-scope';
import { scopeReadingsForStatistics } from '../../statistics/reading-scope';

const at = (iso: string) => new Date(iso);
const reading = (type: ReadingTypeEnum, iso: string, name = 'x'): IReading => ({ type, dateTime: at(iso), name });

describe('bornes et état ouvert', () => {
  // Chronique en saisie manuelle : START posé à la création, dates saisies avant.
  const manual = [
    reading(ReadingTypeEnum.START, '2026-12-22T12:00:00Z', 'Début'),
    reading(ReadingTypeEnum.DATA, '2010-01-01T12:00:00Z', 'A'),
    reading(ReadingTypeEnum.DATA, '2015-01-01T12:00:00Z', 'B'),
  ];

  it('normalise l’option : valeur valide, sinon lastReading quelle que soit la saisie', () => {
    expect(normalizeOpenStateEnd(undefined)).toBe('lastReading');
    expect(normalizeOpenStateEnd({})).toBe('lastReading');
    // Chronique manuelle créée avant l'option : inchangée sans action.
    expect(normalizeOpenStateEnd({ entryMode: 'manual' })).toBe('lastReading');
    expect(normalizeOpenStateEnd({ entryMode: 'manual', openStateEnd: 'lastReading' })).toBe('lastReading');
    expect(normalizeOpenStateEnd({ openStateEnd: 'axisEnd' })).toBe('axisEnd');
    expect(normalizeOpenStateEnd({ openStateEnd: 'n’importe quoi' })).toBe('lastReading');
  });

  it('part du START : ce qui le précède est hors du graphe et des statistiques', () => {
    const start = at('2026-12-22T12:00:00Z');
    expect(getGraphDisplayTimeBounds(manual)).toEqual({ startMs: start.getTime(), endMs: start.getTime() });
    expect(filterReadingsForGraphDisplay(manual)).toHaveLength(1);
    expect(scopeReadingsForStatistics(manual).observationStart).toEqual(start);
  });

  it('propose de reculer le START au plus ancien relevé qui le précède', () => {
    const before = findReadingsBeforeStart(manual);
    expect(before?.start.name).toBe('Début');
    expect(before?.earliest).toEqual(at('2010-01-01T12:00:00Z'));
    const moved = manual.map((r) => (r.type === ReadingTypeEnum.START ? { ...r, dateTime: before!.earliest } : r));
    expect(findReadingsBeforeStart(moved)).toBeNull();
    expect(filterReadingsForGraphDisplay(moved)).toHaveLength(3);
    expect(findReadingsBeforeStart(manual.slice(1))).toBeNull();
    expect(findReadingsBeforeStart([])).toBeNull();
  });

  it('détecte une chronique ouverte après son dernier état', () => {
    expect(isReadingSessionOpen(manual)).toBe(true);
    expect(isReadingSessionOpen([...manual, reading(ReadingTypeEnum.STOP, '2027-01-01T00:00:00Z')])).toBe(false);
    expect(isReadingSessionOpen([reading(ReadingTypeEnum.START, '2020-01-01T00:00:00Z')])).toBe(false);
  });
});
