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
function pairsFor(readings: IReading[], categoryNames: string[], openStateEnd?: 'lastReading' | 'axisEnd', axisEndMs?: number) {
  const boundaries = extractSessionBoundaryReadings(readings);
  const extra = buildOpenStateAxisEndReading(readings, openStateEnd, axisEndMs);
  if (extra) boundaries.push(extra);
  const data = readings.filter((r) => r.type === ReadingTypeEnum.DATA && categoryNames.includes(r.name ?? ""));
  return iterContinuousDataPairs(mergeContinuousCategoryReadings(data, boundaries))
    .map(({ from, to }) => [from.name, new Date(to.dateTime).toISOString()]);
}

describe('état ouvert prolongé jusqu’à la fin de l’axe', () => {
  // Saisie manuelle : START au premier relevé, aucun STOP, axe jusqu'à aujourd'hui.
  const readings = [
    mk(ReadingTypeEnum.START, '2010-01-01T12:00:00.000Z', 'Début'),
    mk(ReadingTypeEnum.DATA, '2010-01-01T12:00:00.000Z', 'Poste A'),
    mk(ReadingTypeEnum.DATA, '2012-01-01T12:00:00.000Z', 'Ville X'),
    mk(ReadingTypeEnum.DATA, '2015-01-01T12:00:00.000Z', 'Poste B'),
  ];
  const axisEnd = Date.parse('2026-12-22T12:00:00.000Z');

  it('ne dessine pas le dernier état sans STOP avec lastReading (non-régression)', () => {
    expect(buildOpenStateAxisEndReading(readings, 'lastReading', axisEnd)).toBeNull();
    expect(buildOpenStateAxisEndReading(readings, undefined, axisEnd)).toBeNull();
    expect(pairsFor(readings, ['Poste A', 'Poste B'])).toEqual([
      ['Poste A', '2015-01-01T12:00:00.000Z'],
    ]);
    expect(pairsFor(readings, ['Ville X'])).toEqual([]);
  });

  it('prolonge le dernier état de chaque catégorie jusqu’à la fin de l’axe avec axisEnd', () => {
    const end = buildOpenStateAxisEndReading(readings, 'axisEnd', axisEnd);
    expect(end).toEqual({ type: ReadingTypeEnum.STOP, name: OPEN_STATE_AXIS_END_NAME, dateTime: new Date(axisEnd) });
    expect(pairsFor(readings, ['Poste A', 'Poste B'], 'axisEnd', axisEnd)).toEqual([
      ['Poste A', '2015-01-01T12:00:00.000Z'],
      ['Poste B', '2026-12-22T12:00:00.000Z'],
    ]);
    expect(pairsFor(readings, ['Ville X'], 'axisEnd', axisEnd)).toEqual([
      ['Ville X', '2026-12-22T12:00:00.000Z'],
    ]);
  });

  it('ne finit jamais avant le dernier relevé', () => {
    expect(buildOpenStateAxisEndReading(readings, 'axisEnd', Date.parse('2000-01-01T00:00:00.000Z'))?.dateTime)
      .toEqual(at('2015-01-01T12:00:00.000Z'));
  });

  it('ne change rien quand un STOP termine la chronique', () => {
    const closed = [...readings, mk(ReadingTypeEnum.STOP, '2027-01-01T00:00:00.000Z', 'Fin')];
    expect(buildOpenStateAxisEndReading(closed, 'axisEnd', axisEnd)).toBeNull();
  });

  it('normalise l’option et la compte comme un changement d’échelle', () => {
    expect(normalizeGraphRenderOptions({}).openStateEnd).toBe('lastReading');
    expect(normalizeGraphRenderOptions({ openStateEnd: 'axisEnd' }).openStateEnd).toBe('axisEnd');
    expect(normalizeGraphRenderOptions({ openStateEnd: 'x' as never }).openStateEnd).toBe('lastReading');
    expect(hasGraphRenderOptionsChanged({}, { openStateEnd: 'lastReading' })).toBe(false);
    expect(hasGraphRenderOptionsChanged({}, { openStateEnd: 'axisEnd' })).toBe(true);
  });
});
