import {
  TIME_RANGE_SLIDER_RESOLUTION,
  clampVisibleRange,
  formatRangeBoundary,
  parseRangeBoundary,
  rangeBoundaryPlaceholderKey,
  rangeToSliderPositions,
  sliderPositionsToRange,
} from './graph-time-range';
import { CHRONOMETER_T0 } from './chronometer.constants';

const DATA = {
  startMs: Date.parse('2024-01-01T00:00:00.000Z'),
  endMs: Date.parse('2024-01-11T00:00:00.000Z'),
};
const DAY = 24 * 60 * 60 * 1000;

describe('graph-time-range', () => {
  it('borne la plage et revient à null pour tout afficher', () => {
    expect(clampVisibleRange(null, DATA)).toBeNull();
    expect(clampVisibleRange(DATA, DATA)).toBeNull();
    expect(clampVisibleRange({ startMs: DATA.startMs - DAY, endMs: DATA.endMs + DAY }, DATA)).toBeNull();
    expect(clampVisibleRange({ startMs: DATA.startMs + DAY, endMs: DATA.startMs }, DATA)).toBeNull();
    expect(clampVisibleRange({ startMs: DATA.startMs - DAY, endMs: DATA.startMs + DAY }, DATA))
      .toEqual({ startMs: DATA.startMs, endMs: DATA.startMs + DAY });
    expect(clampVisibleRange({ startMs: DATA.endMs + DAY, endMs: DATA.endMs + 2 * DAY }, DATA)).toBeNull();
    expect(clampVisibleRange({ startMs: 1, endMs: 2 }, null)).toBeNull();
  });

  it('convertit plage et positions de réglette dans les deux sens', () => {
    const range = { startMs: DATA.startMs + 2 * DAY, endMs: DATA.startMs + 5 * DAY };
    const positions = rangeToSliderPositions(range, DATA);
    expect(positions).toEqual({ min: 200, max: 500 });
    expect(sliderPositionsToRange(positions, DATA)).toEqual(range);
    expect(rangeToSliderPositions(null, DATA)).toEqual({ min: 0, max: TIME_RANGE_SLIDER_RESOLUTION });
    expect(sliderPositionsToRange({ min: 0, max: TIME_RANGE_SLIDER_RESOLUTION }, DATA)).toBeNull();
  });

  it('écarte d’un pas des poignées confondues', () => {
    expect(sliderPositionsToRange({ min: 300, max: 300 }, DATA)).toEqual({
      startMs: DATA.startMs + 3 * DAY,
      endMs: DATA.startMs + 3 * DAY + DAY / 100,
    });
    expect(sliderPositionsToRange({ min: 1000, max: 1000 }, DATA)).toEqual({
      startMs: DATA.endMs - DAY / 100,
      endMs: DATA.endMs,
    });
    expect(sliderPositionsToRange({ min: 10, max: 20 }, null)).toBeNull();
  });

  describe('champs Du / Au', () => {
    const calendar = { mode: 'calendar' as const, timeZone: 'Europe/Paris' };

    it('formate et relit en mode calendrier', () => {
      const ms = Date.parse('2024-03-05T09:30:15.000Z');
      expect(formatRangeBoundary(ms, calendar)).toBe('05/03/2024 10:30:15');
      expect(parseRangeBoundary('05/03/2024 10:30:15', 'start', calendar)).toBe(ms);
      expect(formatRangeBoundary(ms, { ...calendar, dateOnly: true })).toBe('05/03/2024');
    });

    it('lit une date seule comme début ou fin de journée', () => {
      expect(parseRangeBoundary('05/03/2024', 'start', calendar)).toBe(Date.parse('2024-03-04T23:00:00.000Z'));
      expect(parseRangeBoundary('05/03/2024', 'end', calendar)).toBe(Date.parse('2024-03-05T22:59:59.999Z'));
    });

    it('refuse une saisie invalide', () => {
      expect(parseRangeBoundary('', 'start', calendar)).toBeNull();
      expect(parseRangeBoundary('31/02/2024', 'start', calendar)).toBeNull();
      expect(parseRangeBoundary('demain', 'end', calendar)).toBeNull();
      expect(parseRangeBoundary('12:00', 'end', { mode: 'chronometer' })).toBeNull();
    });

    it('formate et relit une durée en mode chronomètre', () => {
      const ms = CHRONOMETER_T0.getTime() + 90 * 60 * 1000 + 250;
      expect(formatRangeBoundary(ms, { mode: 'chronometer' })).toBe('000j 01:30:00.250');
      expect(parseRangeBoundary('000j 01:30:00.250', 'start', { mode: 'chronometer' })).toBe(ms);
    });

    it('choisit l’aide de saisie', () => {
      expect(rangeBoundaryPlaceholderKey({ mode: 'chronometer' })).toBe('duration');
      expect(rangeBoundaryPlaceholderKey({ mode: 'calendar', dateOnly: true })).toBe('date');
      expect(rangeBoundaryPlaceholderKey({ mode: 'calendar' })).toBe('dateTime');
    });
  });
});
