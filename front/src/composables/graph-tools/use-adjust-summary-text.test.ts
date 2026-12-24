import { useAdjustSummaryText } from './use-adjust-summary-text';
import { CHRONOMETER_T0 } from 'src/utils/chronometer.constants';

const mockObservation = {
  sharedState: { currentObservation: { meta: { timeZone: 'UTC' } as Record<string, unknown> } },
  readings: { sharedState: { currentReadings: [] as Array<{ dateTime: Date }> } },
  isChronometerMode: { value: false },
};
jest.mock('src/composables/use-observation', () => ({ useObservation: () => mockObservation }));
// Vrais textes, pour lire les phrases entières.
jest.mock('vue-i18n', () => {
  const { createI18n } = jest.requireActual('vue-i18n');
  const messages = {
    fr: { graphTools: jest.requireActual('src/i18n/fr/graph-tools').default },
  };
  const { global } = createI18n({ legacy: false, locale: 'fr', messages });
  return { useI18n: () => global };
});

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

describe('phrases', () => {
  const moved = (toMs: number) => ({
    code: 'move-mark', counts: { created: 0, updated: 1, deleted: 0 },
    params: { observable: 'Salon', fromMs: DAY + 12 * HOUR, toMs },
  });
  const say = (summary: Parameters<ReturnType<typeof useAdjustSummaryText>['summaryText']>[0]) =>
    useAdjustSummaryText().summaryText(summary);
  afterEach(() => {
    mockObservation.isChronometerMode.value = false;
    mockObservation.sharedState.currentObservation = { meta: { timeZone: 'UTC' } };
  });

  it('une heure s’introduit par « de… à », une date par « du… au »', () => {
    withReadings(DAY + 12 * HOUR);
    expect(say(moved(DAY + 13 * HOUR))).toBe('« Salon » déplacé de 12:00:00 à 13:00:00 : 1 relevé modifié.');
    // Une seule des deux est un autre jour : les deux portent leur date.
    expect(say(moved(DAY + 40 * HOUR)))
      .toBe('« Salon » déplacé du 24/12/2026 12:00:00 au 25/12/2026 16:00:00 : 1 relevé modifié.');
  });

  it('dates seules, même jour pour tous les relevés : la date', () => {
    withReadings(DAY + 12 * HOUR);
    mockObservation.sharedState.currentObservation = { meta: { timeZone: 'UTC', timeDisplayFormat: 'dateOnly' } };
    expect(say(moved(DAY + 36 * HOUR))).toBe('« Salon » déplacé du 24/12/2026 au 25/12/2026 : 1 relevé modifié.');
    expect(say({ code: 'add-event', counts: { created: 1, updated: 0, deleted: 0 }, params: { observable: 'Visite', fromMs: DAY + 12 * HOUR } }))
      .toBe('« Visite » ajouté le 24/12/2026 : 1 relevé créé.');
  });

  it('durées : « de… à »', () => {
    mockObservation.isChronometerMode.value = true;
    const t0 = CHRONOMETER_T0.getTime();
    expect(say({ ...moved(t0 + 90_000), params: { observable: 'Salon', fromMs: t0, toMs: t0 + 90_000 } }))
      .toBe('« Salon » déplacé de 00:00:00 à 00:01:30 : 1 relevé modifié.');
  });

  it('annotation sans texte', () => {
    expect(say({ code: 'annotation-delete', counts: { created: 0, updated: 0, deleted: 0 }, params: { text: '' } }))
      .toBe('Annotation supprimée.');
  });
});
