import { ProtocolItemActionEnum, ProtocolItemTypeEnum, ReadingTypeEnum } from '../../enums';
import type { IProtocolItem, IReading } from '../../types';
import { calculateCategoryStatistics } from '../../statistics/category-statistics';
import { calculateGeneralStatistics } from '../../statistics/general-statistics';
import { collectCategoryStatePeriods } from '../../statistics/group-statistics';
import { readingsToRanges } from '../../utils/state-ranges';
import { compareStateEndFirst, sortCategoryReadingsByTime } from '../../utils/reading-order';

/**
 * Données inventées, en dates seules (midi) : « Fin » de l'état A et début de
 * l'état B le même jour. L'ordre de saisie (identifiants) ne doit rien changer.
 */
const DAY = 86_400_000;
const T0 = Date.parse('2020-01-01T11:00:00.000Z');
const day = (n: number) => new Date(T0 + n * DAY);
const END = 'Fin · Poste';

const category = (withEnd: boolean): IProtocolItem => ({
  id: 'poste',
  name: 'Poste',
  type: ProtocolItemTypeEnum.Category,
  action: ProtocolItemActionEnum.Continuous,
  meta: withEnd ? { explicitEnd: true } : {},
  children: [
    { id: 'a', name: 'A', type: ProtocolItemTypeEnum.Observable },
    { id: 'b', name: 'B', type: ProtocolItemTypeEnum.Observable },
    ...(withEnd ? [{ id: 'end', name: END, type: ProtocolItemTypeEnum.Observable, meta: { role: 'stateEnd' } }] : []),
  ],
});

/** Chronique de 10 jours : A au jour 0, puis fin de A et B au jour 4. */
function chronicle(endFirst: boolean): IReading[] {
  const end: IReading = { id: endFirst ? 3 : 4, type: ReadingTypeEnum.DATA, dateTime: day(4), name: END };
  const b: IReading = { id: endFirst ? 4 : 3, type: ReadingTypeEnum.DATA, dateTime: day(4), name: 'B' };
  return [
    { id: 1, type: ReadingTypeEnum.START, dateTime: day(0), name: 'Début' },
    { id: 2, type: ReadingTypeEnum.DATA, dateTime: day(0), name: 'A' },
    ...(endFirst ? [end, b] : [b, end]),
    { id: 5, type: ReadingTypeEnum.STOP, dateTime: day(10), name: 'Fin' },
  ];
}

describe('fin et état au même instant', () => {
  const withEnd = category(true);

  it('applique la règle partagée : la fin passe avant l’état, sinon ordre reçu', () => {
    const [end, b] = [chronicle(true)[2], chronicle(true)[3]];
    expect(compareStateEndFirst(b, end, END)).toBeGreaterThan(0);
    expect(compareStateEndFirst(end, b, END)).toBeLessThan(0);
    expect(compareStateEndFirst(b, end, null)).toBe(0);
    expect(sortCategoryReadingsByTime(chronicle(false), END).map((r) => r.name))
      .toEqual(['Début', 'A', END, 'B', 'Fin']);
    // Sans observable de fin : ordre historique (instant, puis ordre reçu).
    expect(sortCategoryReadingsByTime(chronicle(false), null).map((r) => r.name))
      .toEqual(['Début', 'A', 'B', END, 'Fin']);
  });

  it('donne les mêmes statistiques dans les deux ordres de saisie', () => {
    for (const endFirst of [true, false]) {
      const readings = chronicle(endFirst);
      const stats = calculateCategoryStatistics(withEnd, readings, day(0), day(10));
      expect(stats.observables.map((o) => [o.observableName, o.onDuration])).toEqual([
        ['A', 4 * DAY],
        ['B', 6 * DAY],
      ]);
      const general = calculateGeneralStatistics(readings, [withEnd]);
      expect(general.categories[0].totalDuration).toBe(10 * DAY);
      expect(collectCategoryStatePeriods(withEnd, readings, day(10)).periods).toEqual([
        { start: day(0), end: day(4) },
        { start: day(4), end: day(10) },
      ]);
    }
  });

  it('donne les mêmes plages dans les deux ordres de saisie', () => {
    const summary = (endFirst: boolean) =>
      readingsToRanges(chronicle(endFirst), [withEnd]).categories[0].ranges.map((range) => [
        range.observableName,
        range.start.getTime(),
        range.end?.getTime() ?? null,
        range.endKind,
      ]);
    expect(summary(false)).toEqual(summary(true));
    expect(summary(true)).toEqual([
      ['A', day(0).getTime(), day(4).getTime(), 'explicit'],
      ['B', day(4).getTime(), day(10).getTime(), 'stop'],
    ]);
  });

  it('garde l’ordre historique sans observable de fin', () => {
    const plain = category(false);
    // « Fin · Poste » n'est alors qu'un nom inconnu de la catégorie : ignoré.
    const stats = calculateCategoryStatistics(plain, chronicle(false), day(0), day(10));
    expect(stats.observables.map((o) => [o.observableName, o.onDuration])).toEqual([
      ['A', 4 * DAY],
      ['B', 6 * DAY],
    ]);
  });
});
