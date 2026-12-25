import { ConditionOperatorEnum, ObservableStateEnum, ProtocolItemActionEnum, ProtocolItemTypeEnum, ReadingTypeEnum } from '../../enums';
import type { IProtocolItem, IReading } from '../../types';
import { calculateCategoryStatistics } from '../../statistics/category-statistics';
import { calculateConditionalStatistics } from '../../statistics/conditional-statistics';
import { calculateGeneralStatistics } from '../../statistics/general-statistics';
import { areSessionGapsCountedInStatistics } from '../../utils/observation-graph-meta';
import { autoCorrectReadings } from '../../utils/reading-auto-correct';
import { calculateSessionGaps, hasSessionGaps, splitReadingsBySession } from '../../utils/reading-sessions';

const H = 3_600_000;
const T0 = Date.parse('2026-12-21T00:00:00.000Z');
const { START, STOP, DATA, PAUSE_START, PAUSE_END } = ReadingTypeEnum;
const r = (hour: number, type: ReadingTypeEnum, name?: string): IReading =>
  ({ type, dateTime: new Date(T0 + hour * H), name: name ?? type }) as IReading;
const show = (readings: IReading[]) =>
  readings.map((x) => `${(x.dateTime.getTime() - T0) / H} ${x.type === DATA ? x.name : x.type}`);

const posture = {
  id: 'c', name: 'Posture', type: ProtocolItemTypeEnum.Category, action: ProtocolItemActionEnum.Continuous,
  children: ['Assis', 'Debout'].map((name) => ({ id: name, name, type: ProtocolItemTypeEnum.Observable })),
} as IProtocolItem;

/** Matin de 8 h à 12 h, après-midi de 14 h à 16 h. */
const day = [
  r(8, START), r(8, DATA, 'Assis'), r(10, DATA, 'Debout'), r(12, STOP),
  r(14, START), r(14, DATA, 'Assis'), r(15, DATA, 'Debout'), r(16, STOP),
];

describe('séances d’une chronique', () => {
  it('ouvre une séance à chaque Début qui suit une Fin', () => {
    expect(splitReadingsBySession(day).map((session) => session.length)).toEqual([4, 4]);
    expect(splitReadingsBySession([r(1, START), r(2, START), r(3, STOP), r(4, STOP)])).toHaveLength(1);
    expect(splitReadingsBySession([r(1, STOP), r(2, START), r(3, STOP)])).toHaveLength(1);
    expect(splitReadingsBySession([])).toEqual([]);
  });

  it('range avec la nouvelle séance un relevé de l’instant exact de son Début', () => {
    const sessions = splitReadingsBySession([r(8, START), r(12, STOP), r(14, DATA, 'Assis'), r(14, START), r(16, STOP)]);
    expect(sessions.map(show)).toEqual([['8 start', '12 stop'], ['14 Assis', '14 start', '16 stop']]);
  });

  it('mesure le temps entre les séances', () => {
    expect(calculateSessionGaps(day)).toEqual([{ start: new Date(T0 + 12 * H), end: new Date(T0 + 14 * H) }]);
    expect(hasSessionGaps(day.slice(0, 4))).toBe(false);
    // Deux séances qui se touchent ne laissent aucun trou.
    expect(hasSessionGaps([r(1, START), r(2, STOP), r(2, START), r(3, STOP)])).toBe(false);
  });
});

describe('correction automatique d’une chronique à plusieurs séances', () => {
  it('ne réunit pas les séances et n’a rien à corriger', () => {
    expect(autoCorrectReadings(day).actions).toEqual([]);
    expect(show(autoCorrectReadings(day, true).correctedReadings)).toEqual(show(day));
  });

  it('corrige chaque séance à part, même sans identifiant', () => {
    const { actions, correctedReadings } = autoCorrectReadings([
      r(8, START), r(9, START), r(10, DATA, 'Assis'), r(12, STOP), r(13, DATA, 'Debout'),
      r(14, START), r(15, DATA, 'Assis'),
    ], true);
    expect(actions.map(({ reason }) => reason)).toEqual(['dedupe_start', 'reposition_session_stop', 'add_missing_stop']);
    expect(correctedReadings.map(({ type, dateTime }) => [type, dateTime.getTime() - T0])).toEqual([
      [START, 8 * H], [DATA, 10 * H], [DATA, 13 * H], [STOP, 13 * H + 1],
      [START, 14 * H], [DATA, 15 * H], [STOP, 15 * H + 1],
    ]);
  });
});

describe('temps entre les séances dans les statistiques', () => {
  const bounds = [new Date(T0 + 8 * H), new Date(T0 + 16 * H)] as const;
  const whole = { targetCategoryId: 'c', groupOperator: ConditionOperatorEnum.AND, conditionGroups: [] };

  it('est compté par défaut, exclu seulement sur demande', () => {
    expect(areSessionGapsCountedInStatistics(undefined)).toBe(true);
    expect(areSessionGapsCountedInStatistics({ sessionGapsInStatistics: 'autre' })).toBe(true);
    expect(areSessionGapsCountedInStatistics({ sessionGapsInStatistics: 'excluded' })).toBe(false);
  });

  it.each([
    { includeSessionGaps: true, base: 8 * H, share: 37.5 },
    { includeSessionGaps: false, base: 6 * H, share: 50 },
  ])('change la base, jamais les durées : $includeSessionGaps', ({ includeSessionGaps, base, share }) => {
    const options = { includeSessionGaps };
    const general = calculateGeneralStatistics(day, [posture], true, options);
    expect(general).toMatchObject({ totalDuration: 8 * H, sessionGapDuration: 2 * H, observationDuration: base });
    expect(general.categories[0].totalDuration).toBe(6 * H);
    const category = calculateCategoryStatistics(posture, day, ...bounds, true, options);
    const { categoryStatistics, filteredPeriods } = calculateConditionalStatistics(day, [posture], whole, true, options);
    for (const stats of [category, categoryStatistics]) {
      expect(stats).toMatchObject({ observationDuration: base, sessionGapDuration: 2 * H });
      expect(stats.observables.map((o) => [o.onDuration, o.onPercentage, o.onCount])).toEqual([[3 * H, share, 2], [3 * H, share, 2]]);
    }
    expect(filteredPeriods.reduce((sum, p) => sum + (+p.end - +p.start), 0)).toBe(base);
  });

  it('retire une seule fois une pause et un trou qui se recouvrent', () => {
    const readings = [r(8, START), r(11, PAUSE_START), r(12, STOP), r(14, START), r(15, PAUSE_END), r(16, STOP)];
    const stats = calculateGeneralStatistics(readings, [posture], false, { includeSessionGaps: false });
    // 8 h à 11 h, puis 15 h à 16 h.
    expect(stats.observationDuration).toBe(4 * H);
  });

  it('une condition « off » ne retient pas le trou quand il est exclu', () => {
    const request = {
      targetCategoryId: 'c', groupOperator: ConditionOperatorEnum.AND,
      conditionGroups: [{
        operator: ConditionOperatorEnum.AND,
        observables: [{ observableName: 'Assis', state: ObservableStateEnum.OFF }],
      }],
    };
    const duration = (includeSessionGaps: boolean) =>
      calculateConditionalStatistics(day, [posture], request, true, { includeSessionGaps }).categoryStatistics.observationDuration;
    expect(duration(true)).toBe(5 * H);
    expect(duration(false)).toBe(3 * H);
  });

  it('sans autre séance, rien ne change et rien n’est ajouté', () => {
    const morning = day.slice(0, 4);
    const stats = calculateGeneralStatistics(morning, [posture], true, { includeSessionGaps: false });
    expect(stats).toEqual(calculateGeneralStatistics(morning, [posture]));
    expect(stats).not.toHaveProperty('sessionGapDuration');
  });
});
