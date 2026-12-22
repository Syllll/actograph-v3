import { ReadingTypeEnum } from '@actograph/core';
import type { IReading } from '@actograph/core';
import {
  buildOpenStateEndReading,
  extractSessionBoundaryReadings,
  iterContinuousDataPairs,
  mergeContinuousCategoryReadings,
} from '../utils/continuous-segments.utils';
import {
  hasGraphRenderOptionsChanged,
  normalizeGraphRenderOptions,
} from '../types/graph-render-options';

const at = (iso: string) => new Date(iso);
const mk = (type: ReadingTypeEnum, iso: string, name = 'x'): IReading => ({ type, name, dateTime: at(iso) });

/** Paires d'une catégorie, comme dans DataArea.setData. */
function pairsFor(readings: IReading[], categoryNames: string[], drawOpenStates?: boolean) {
  const boundaries = extractSessionBoundaryReadings(readings);
  const extra = buildOpenStateEndReading(readings, drawOpenStates);
  if (extra) boundaries.push(extra);
  const data = readings.filter((r) => r.type === ReadingTypeEnum.DATA && categoryNames.includes(r.name ?? ""));
  return iterContinuousDataPairs(mergeContinuousCategoryReadings(data, boundaries))
    .map(({ from, to }) => [from.name, new Date(to.dateTime).toISOString()]);
}

describe('états ouverts tracés jusqu’au dernier relevé', () => {
  // Saisie manuelle inventée : START au premier relevé, aucun STOP.
  const readings = [
    mk(ReadingTypeEnum.START, '2010-01-01T12:00:00.000Z', 'Début'),
    mk(ReadingTypeEnum.DATA, '2010-01-01T12:00:00.000Z', 'Poste A'),
    mk(ReadingTypeEnum.DATA, '2012-01-01T12:00:00.000Z', 'Ville X'),
    mk(ReadingTypeEnum.DATA, '2015-01-01T12:00:00.000Z', 'Poste B'),
  ];
  const last = '2015-01-01T12:00:00.000Z';

  it('sans l’option, un état sans fin reste non dessiné (non-régression)', () => {
    expect(buildOpenStateEndReading(readings, undefined)).toBeNull();
    expect(pairsFor(readings, ['Poste A', 'Poste B'])).toEqual([['Poste A', last]]);
    expect(pairsFor(readings, ['Ville X'])).toEqual([]);
  });

  it('avec l’option, chaque état en cours va jusqu’au dernier relevé, pas au-delà', () => {
    expect(pairsFor(readings, ['Ville X'], true)).toEqual([['Ville X', last]]);
    expect(pairsFor(readings, ['Poste A', 'Poste B'], true)).toEqual([['Poste A', last], ['Poste B', last]]);
  });

  it('ne change rien quand un STOP termine la chronique, même suivi d’un relevé', () => {
    const closed = [...readings, mk(ReadingTypeEnum.STOP, '2016-01-01T00:00:00.000Z', 'Fin')];
    expect(buildOpenStateEndReading(closed, true)).toBeNull();
    expect(buildOpenStateEndReading([...closed, mk(ReadingTypeEnum.DATA, '2017-01-01T00:00:00.000Z', 'Poste A')], true)).toBeNull();
    expect(buildOpenStateEndReading([], true)).toBeNull();
  });

  it('normalise l’option et la compte comme un changement de rendu', () => {
    expect(normalizeGraphRenderOptions({}).drawOpenStates).toBe(false);
    expect(normalizeGraphRenderOptions({ drawOpenStates: 'oui' as never }).drawOpenStates).toBe(false);
    expect(hasGraphRenderOptionsChanged({}, { drawOpenStates: false })).toBe(false);
    expect(hasGraphRenderOptionsChanged({}, { drawOpenStates: true })).toBe(true);
  });
});
