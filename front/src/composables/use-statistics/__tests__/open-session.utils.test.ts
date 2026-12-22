import { ReadingTypeEnum } from '@actograph/core';
import { getStatisticsReadings, missingStopMessageKey } from '../open-session.utils';

/** Données inventées. */
const mk = (type: ReadingTypeEnum, date: string, name = '') => ({ type, name, dateTime: new Date(date) });
const start = mk(ReadingTypeEnum.START, '2020-01-01T12:00:00Z');
const data = mk(ReadingTypeEnum.DATA, '2020-02-01T12:00:00Z', 'A');
const stop = mk(ReadingTypeEnum.STOP, '2020-03-01T12:00:00Z');
const state = (readings: unknown[], meta: unknown = { openStateEnd: 'axisEnd' }, mode = 'calendar') => ({
  sharedState: { currentObservation: { meta, mode } },
  readings: { sharedState: { currentReadings: readings } },
});

describe('fin des statistiques et message affiché', () => {
  it('prolonge jusqu’à maintenant et le dit', () => {
    expect(getStatisticsReadings(state([start, data]))).toHaveLength(3);
    expect(missingStopMessageKey(state([start, data]))).toBe('statisticsUi.openUntilNowNotice');
  });

  it('garde l’avertissement quand rien n’est prolongé', () => {
    for (const open of [state([start]), state([start, data], {}), state([start, data], undefined, 'chronometer')]) {
      expect(missingStopMessageKey(open)).toBe('statisticsUi.missingStopWarning');
    }
  });

  it('ne dit rien et ne prolonge rien avec un relevé Fin, même suivi d’un relevé', () => {
    const late = mk(ReadingTypeEnum.DATA, '2020-04-01T12:00:00Z', 'A');
    expect(missingStopMessageKey(state([start, data, stop, late]))).toBeNull();
    expect(getStatisticsReadings(state([start, data, stop, late]))).toHaveLength(4);
  });
});
