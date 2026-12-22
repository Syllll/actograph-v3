import { ReadingTypeEnum } from '@actograph/core';
import type { IReading } from '@actograph/core';
import {
  buildOpenStateAxisEndReading,
  extractSessionBoundaryReadings,
  iterContinuousDataPairs,
  mergeContinuousCategoryReadings,
  OPEN_STATE_AXIS_END_NAME,
} from '../utils/continuous-segments.utils';
import {
  hasGraphRenderOptionsChanged,
  normalizeGraphRenderOptions,
} from '../types/graph-render-options';

const at = (iso: string) => new Date(iso);
const mk = (type: ReadingTypeEnum, iso: string, name = 'x'): IReading => ({ type, name, dateTime: at(iso) });

/** Paires d'une catégorie, comme dans DataArea.setData. */
function pairsFor(readings: IReading[], categoryNames: string[], readingBounds?: 'session' | 'readings') {
  const boundaries = extractSessionBoundaryReadings(readings);
  const extra = buildOpenStateAxisEndReading(readings, readingBounds);
  if (extra) boundaries.push(extra);
  const data = readings.filter((r) => r.type === ReadingTypeEnum.DATA && categoryNames.includes(r.name ?? ""));
  return iterContinuousDataPairs(mergeContinuousCategoryReadings(data, boundaries))
    .map(({ from, to }) => [from.name, new Date(to.dateTime).toISOString()]);
}

describe('état ouvert prolongé jusqu’à la fin de l’axe', () => {
  // Saisie manuelle : START à la création, aucun STOP.
  const readings = [
    mk(ReadingTypeEnum.DATA, '2010-01-01T12:00:00.000Z', 'Poste A'),
    mk(ReadingTypeEnum.DATA, '2012-01-01T12:00:00.000Z', 'Ville X'),
    mk(ReadingTypeEnum.DATA, '2015-01-01T12:00:00.000Z', 'Poste B'),
    mk(ReadingTypeEnum.START, '2026-12-22T12:00:00.000Z', 'Début'),
  ];

  it('ne dessine pas le dernier état sans STOP en bornes session (non-régression)', () => {
    expect(buildOpenStateAxisEndReading(readings, 'session')).toBeNull();
    expect(buildOpenStateAxisEndReading(readings, undefined)).toBeNull();
    expect(pairsFor(readings, ['Poste A', 'Poste B'])).toEqual([
      ['Poste A', '2015-01-01T12:00:00.000Z'],
    ]);
    expect(pairsFor(readings, ['Ville X'])).toEqual([]);
  });

  it('prolonge le dernier état de chaque catégorie jusqu’à la fin de l’axe en bornes readings', () => {
    const end = buildOpenStateAxisEndReading(readings, 'readings');
    expect(end).toEqual({ type: ReadingTypeEnum.STOP, name: OPEN_STATE_AXIS_END_NAME, dateTime: at('2026-12-22T12:00:00.000Z') });
    expect(pairsFor(readings, ['Poste A', 'Poste B'], 'readings')).toEqual([
      ['Poste A', '2015-01-01T12:00:00.000Z'],
      ['Poste B', '2026-12-22T12:00:00.000Z'],
    ]);
    expect(pairsFor(readings, ['Ville X'], 'readings')).toEqual([
      ['Ville X', '2026-12-22T12:00:00.000Z'],
    ]);
  });

  it('suit la fin de l’axe quand elle est plus tardive (marge jusqu’à aujourd’hui, fin d’unité)', () => {
    const later = Date.parse('2027-01-01T00:00:00.000Z');
    expect(buildOpenStateAxisEndReading(readings, 'readings', later)?.dateTime).toEqual(new Date(later));
    expect(buildOpenStateAxisEndReading(readings, 'readings', Date.parse('2000-01-01T00:00:00.000Z'))?.dateTime)
      .toEqual(at('2026-12-22T12:00:00.000Z'));
    expect(buildOpenStateAxisEndReading(readings, 'session', later)).toBeNull();
  });

  it('ne change rien quand un STOP termine la chronique', () => {
    const closed = [...readings, mk(ReadingTypeEnum.STOP, '2027-01-01T00:00:00.000Z', 'Fin')];
    expect(buildOpenStateAxisEndReading(closed, 'readings')).toBeNull();
  });

  it('normalise l’option et la compte comme un changement d’échelle', () => {
    expect(normalizeGraphRenderOptions({}).readingBounds).toBe('session');
    expect(normalizeGraphRenderOptions({ readingBounds: 'readings' }).readingBounds).toBe('readings');
    expect(normalizeGraphRenderOptions({ readingBounds: 'x' as never }).readingBounds).toBe('session');
    expect(hasGraphRenderOptionsChanged({}, { readingBounds: 'session' })).toBe(false);
    expect(hasGraphRenderOptionsChanged({}, { readingBounds: 'readings' })).toBe(true);
  });
});
