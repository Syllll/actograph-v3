import { useAdjustSummaryText } from './use-adjust-summary-text';
import { CHRONOMETER_T0 } from 'src/utils/chronometer.constants';

const mockObservation = {
  sharedState: { currentObservation: { meta: { timeZone: 'UTC' } as Record<string, unknown> } },
  readings: { sharedState: { currentReadings: [] as Array<{ dateTime: Date }> } },
  isChronometerMode: { value: false },
};
jest.mock('src/composables/use-observation', () => ({ useObservation: () => mockObservation }));
jest.mock('vue-i18n', () => ({ useI18n: () => ({ t: (key: string) => key, te: () => false }) }));

const DAY = Date.parse('2026-12-24T00:00:00.000Z');
const HOUR = 3_600_000;
const withReadings = (...instants: number[]) => {
  mockObservation.readings.sharedState.currentReadings = instants.map((ms) => ({ dateTime: new Date(ms) }));
  return useAdjustSummaryText().formatInstant;
};

it('chronique d’un seul jour : l’heure seule, la date pour un autre jour', () => {
  const formatInstant = withReadings(DAY + 12 * HOUR, DAY + 13 * HOUR);
  expect(formatInstant(DAY + 12.5 * HOUR)).toBe('12:30:00');
  expect(formatInstant(DAY + 12.5 * HOUR + 40)).toBe('12:30:00.040');
  expect(formatInstant(DAY + 40 * HOUR)).toBe('25/12/2026 16:00:00');
});

it('chronique de plusieurs jours : date et heure', () => {
  expect(withReadings(DAY + 12 * HOUR, DAY + 40 * HOUR)(DAY + 12.5 * HOUR)).toBe('24/12/2026 12:30:00');
});

it('durées : sans les jours ni les millisecondes nuls', () => {
  mockObservation.isChronometerMode.value = true;
  const formatInstant = withReadings();
  const t0 = CHRONOMETER_T0.getTime();
  expect(formatInstant(t0 + 90_000)).toBe('00:01:30');
  expect(formatInstant(t0 + 90_250)).toBe('00:01:30.250');
  expect(formatInstant(t0 + 25 * HOUR)).toBe('001j 01:00:00');
  mockObservation.isChronometerMode.value = false;
});
