import { useRelativeDay } from './use-relative-day';

jest.mock('vue-i18n', () => ({ useI18n: () => ({ t: (key: string) => key.split('.')[1] }) }));
jest.mock('quasar', () => ({ date: {
  getDateDiff: (a: Date, b: Date) => Math.round((new Date(a).setHours(0, 0, 0, 0) - new Date(b).setHours(0, 0, 0, 0)) / 86_400_000),
  formatDate: (day: Date) => `le ${day.getDate()}`,
} }));

const relativeDay = useRelativeDay();

beforeEach(() => { jest.useFakeTimers({ now: new Date(2026, 11, 25, 0, 30) }); });
afterEach(() => { jest.useRealTimers(); });

it('passe par les traductions, avec ou sans majuscule', () => {
  expect(relativeDay(new Date(2026, 11, 25, 0, 10))).toBe('Today');
  expect(relativeDay(new Date(2026, 11, 24, 23, 50), { inSentence: true })).toBe('yesterday');
});

it('compte les jours de l’appareil, même pour un instant UTC écrit en texte', () => {
  expect(relativeDay(new Date(2026, 11, 25, 0, 10).toISOString())).toBe('Today');
});

it('écrit la date au-delà d’hier, rien sans date lisible', () => {
  expect(relativeDay(new Date(2026, 11, 20))).toBe('le 20');
  expect(relativeDay(undefined)).toBe('');
  expect(relativeDay('?')).toBe('');
});
