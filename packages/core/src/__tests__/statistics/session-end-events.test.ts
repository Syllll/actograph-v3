import {
  ConditionOperatorEnum,
  ObservableStateEnum,
  ProtocolItemActionEnum,
  ProtocolItemTypeEnum,
  ReadingTypeEnum,
} from '../../enums';
import type { IProtocolItem, IReading, ITimeRangeCondition } from '../../types';
import { calculateCategoryStatistics } from '../../statistics/category-statistics';
import { calculateConditionalStatistics } from '../../statistics/conditional-statistics';

/**
 * Un événement noté à l'instant exact de la Fin compte dans le mode avancé
 * comme dans la vue par catégorie, avec les conditions valides à cet instant.
 * Deux séances : 10:00-10:10 (alarme active) et 10:20-10:30 (éteinte).
 */
const { START, STOP, DATA } = ReadingTypeEnum;
const at = (minutes: number) => new Date(Date.parse('2026-01-05T10:00:00Z') + minutes * 60_000);
const observable = (name: string) => ({ id: name, name, type: ProtocolItemTypeEnum.Observable });
const items = [
  { id: 'alarm', name: 'Alarme', type: ProtocolItemTypeEnum.Category, action: ProtocolItemActionEnum.Continuous,
    children: [observable('Active'), observable('Éteinte')] },
  { id: 'events', name: 'Événements', type: ProtocolItemTypeEnum.Category, action: ProtocolItemActionEnum.Discrete,
    children: [observable('Appel')] },
] as unknown as IProtocolItem[];
const reading = (minutes: number, type: ReadingTypeEnum, name = ''): IReading =>
  ({ type, name, dateTime: at(minutes) }) as IReading;
const readings = [
  reading(0, START), reading(0, DATA, 'Active'), reading(10, DATA, 'Appel'), reading(10, STOP),
  reading(20, START), reading(20, DATA, 'Éteinte'), reading(30, DATA, 'Appel'), reading(30, STOP),
].map((entry, index) => ({ ...entry, id: index + 1 }));

const count = (state: ObservableStateEnum | null, timeRange?: ITimeRangeCondition) =>
  calculateConditionalStatistics(readings, items, {
    targetCategoryId: 'events',
    groupOperator: ConditionOperatorEnum.AND,
    conditionGroups: state
      ? [{ operator: ConditionOperatorEnum.AND, observables: [{ observableName: 'Active', state }], timeRange }]
      : [],
  }, true).categoryStatistics.observables[0].onCount;

describe('événement à l’instant exact de la Fin', () => {
  it('compte autant que la vue par catégorie, sans condition', () => {
    const category = calculateCategoryStatistics(items[1], readings, at(0), at(30));
    expect(category.observables[0].onCount).toBe(2);
    expect(count(null)).toBe(2);
  });

  it('suit l’état valide juste avant la Fin de sa séance', () => {
    expect(count(ObservableStateEnum.ON)).toBe(1);
    expect(count(ObservableStateEnum.OFF)).toBe(1);
  });

  it('garde exclue une borne choisie dans la chronique : jamais compté deux fois', () => {
    const { ON, OFF } = ObservableStateEnum;
    const total = (range: ITimeRangeCondition) => count(ON, range) + count(OFF, range);
    expect(total({ endTime: at(10) })).toBe(0);
    expect(total({ startTime: at(10) })).toBe(2);
    expect(total({ endTime: at(30) })).toBe(2);
  });
});
