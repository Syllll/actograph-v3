import {
  TIME_RANGE_SLIDER_RESOLUTION,
  clampVisibleRange,
  formatRangeBoundary,
  needsMillisecondBoundaries,
  nextTrackWindow,
  parseRangeBoundary,
  rangeBoundaryPlaceholderKey,
  rangeToSliderPositions,
  sliderPositionsToRange,
  widenVisibleRange,
  zoomedVisibleRange,
} from './graph-time-range';
import { CHRONOMETER_T0 } from './chronometer.constants';

const DATA = {
  startMs: Date.parse('2024-01-01T00:00:00.000Z'),
  endMs: Date.parse('2024-01-11T00:00:00.000Z'),
};
const DAY = 24 * 60 * 60 * 1000;

describe('zoomedVisibleRange (« Agrandir ici »)', () => {
  const data = { startMs: 0, endMs: 1000 };

  it('centre la plage sur l’instant et la garde dans la chronique', () => {
    expect(zoomedVisibleRange(data, data, 500, 200)).toEqual({ startMs: 400, endMs: 600 });
    expect(zoomedVisibleRange(null, data, 990, 200)).toEqual({ startMs: 800, endMs: 1000 });
    expect(zoomedVisibleRange(null, data, 0, 200)).toEqual({ startMs: 0, endMs: 200 });
  });

  it('ne rend rien quand il n’y a plus à agrandir', () => {
    expect(zoomedVisibleRange({ startMs: 495, endMs: 505 }, data, 500, 2)).toBeNull();
    expect(zoomedVisibleRange(data, data, 500, 1000)).toBeNull();
    expect(zoomedVisibleRange(data, null, 500, 10)).toBeNull();
  });
});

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

  describe('piste resserrée', () => {
    const CENTURIES = { startMs: Date.parse('1650-01-01T00:00:00Z'), endMs: Date.parse('2050-01-01T00:00:00Z') };
    const span = (range: { startMs: number; endMs: number } | null) => range!.endMs - range!.startMs;

    it('descend de quatre siècles à moins d’une journée en quelques gestes', () => {
      let track: ReturnType<typeof nextTrackWindow> = null;
      let range: ReturnType<typeof sliderPositionsToRange> = null;
      let gestures = 0;
      do {
        // Poignées à 2 % l'une de l'autre : une dizaine de pixels.
        range = sliderPositionsToRange({ min: 490, max: 510 }, CENTURIES, track);
        track = nextTrackWindow(track, range, CENTURIES, 1000);
        gestures += 1;
      } while (span(range) > DAY && gestures < 20);
      expect(gestures).toBeLessThanOrEqual(5);
      const shown = rangeToSliderPositions(range, CENTURIES, track);
      expect(shown.max - shown.min).toBeCloseTo(1000 / 3, 0);
    });

    it('ne bouge pas tant que la plage reste réglable', () => {
      const wide = { startMs: DATA.startMs + DAY, endMs: DATA.startMs + 4 * DAY };
      expect(nextTrackWindow(null, wide, DATA, 1000)).toBeNull();
      const range = { startMs: DATA.startMs + 5 * DAY, endMs: DATA.startMs + 5.5 * DAY };
      const track = nextTrackWindow(null, range, DATA, 1000);
      expect(span(track)).toBe(1.5 * DAY);
      expect(nextTrackWindow(track, range, DATA, 1000)).toEqual(track);
      expect(nextTrackWindow(track, null, DATA, 1000)).toBeNull();
    });

    it('s’élargit quand une poignée touche un bord, puis revient à toute la chronique', () => {
      let track: ReturnType<typeof nextTrackWindow> = { startMs: DATA.startMs + 5 * DAY, endMs: DATA.startMs + 6 * DAY };
      const range = sliderPositionsToRange({ min: 0, max: 1000 }, DATA, track);
      expect(range).toEqual(track);
      track = nextTrackWindow(track, range, DATA, 1000);
      expect(track).toEqual({ startMs: DATA.startMs + 4 * DAY, endMs: DATA.startMs + 7 * DAY });
      track = nextTrackWindow(track, track, DATA, 1000);
      expect(span(track)).toBe(9 * DAY);
      expect(nextTrackWindow(track, track, DATA, 1000)).toBeNull();
    });

    it('suit une plage saisie hors de la piste et respecte la largeur minimale', () => {
      const track = { startMs: DATA.startMs, endMs: DATA.startMs + DAY };
      const range = { startMs: DATA.endMs - DAY, endMs: DATA.endMs };
      expect(nextTrackWindow(track, range, DATA, 1000)).toEqual({ startMs: DATA.endMs - 3 * DAY, endMs: DATA.endMs });
      const tiny = { startMs: DATA.startMs + DAY, endMs: DATA.startMs + DAY + 10 };
      expect(span(nextTrackWindow(null, tiny, DATA, 1000))).toBe(1000);
    });
  });

  describe('élargir d’un cran', () => {
    it('triple la plage autour de son centre, sans sortir de la chronique', () => {
      expect(widenVisibleRange({ startMs: DATA.startMs + 4 * DAY, endMs: DATA.startMs + 5 * DAY }, DATA))
        .toEqual({ startMs: DATA.startMs + 3 * DAY, endMs: DATA.startMs + 6 * DAY });
      // Contre le début : la plage élargie part du début.
      expect(widenVisibleRange({ startMs: DATA.startMs, endMs: DATA.startMs + DAY }, DATA))
        .toEqual({ startMs: DATA.startMs, endMs: DATA.startMs + 3 * DAY });
    });

    it('revient à toute la chronique quand la plage élargie la couvre, ou sans plage', () => {
      expect(widenVisibleRange({ startMs: DATA.startMs + 2 * DAY, endMs: DATA.startMs + 7 * DAY }, DATA)).toBeNull();
      expect(widenVisibleRange(null, DATA)).toBeNull();
      expect(widenVisibleRange({ startMs: 0, endMs: 1 }, null)).toBeNull();
    });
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

    it('accepte une année, un mois ou un jour abrégés', () => {
      // Paris : UTC+1 en hiver, UTC+2 en été ; heure solaire (+00:09:21) avant 1911.
      expect(parseRangeBoundary('2024', 'start', calendar)).toBe(Date.parse('2023-12-31T23:00:00.000Z'));
      expect(parseRangeBoundary('2024', 'end', calendar)).toBe(Date.parse('2024-12-31T22:59:59.999Z'));
      expect(parseRangeBoundary('02/2024', 'start', calendar)).toBe(Date.parse('2024-01-31T23:00:00.000Z'));
      expect(parseRangeBoundary('02/2024', 'end', calendar)).toBe(Date.parse('2024-02-29T22:59:59.999Z'));
      expect(parseRangeBoundary('2/2023', 'end', calendar)).toBe(Date.parse('2023-02-28T22:59:59.999Z'));
      expect(parseRangeBoundary('5/3/2024', 'start', calendar)).toBe(Date.parse('2024-03-04T23:00:00.000Z'));
      expect(parseRangeBoundary('5/3/2024 08:30:00', 'start', calendar)).toBe(Date.parse('2024-03-05T07:30:00.000Z'));
      expect(parseRangeBoundary('13/2024', 'start', calendar)).toBeNull();
      expect(parseRangeBoundary('1789', 'start', calendar)).toBe(Date.parse('1788-12-31T23:50:39.000Z'));
    });

    it('accepte les chiffres seuls, comme les champs à masque', () => {
      expect(parseRangeBoundary('05032024', 'start', calendar)).toBe(Date.parse('2024-03-04T23:00:00.000Z'));
      expect(parseRangeBoundary('05032024', 'end', calendar)).toBe(Date.parse('2024-03-05T22:59:59.999Z'));
      expect(parseRangeBoundary('022024', 'end', calendar)).toBe(Date.parse('2024-02-29T22:59:59.999Z'));
    });

    it('affiche et relit les millisecondes sur une plage courte', () => {
      const options = { ...calendar, milliseconds: true };
      const instant = Date.parse('2024-03-05T07:30:03.250Z');
      expect(formatRangeBoundary(instant, options)).toBe('05/03/2024 08:30:03.250');
      expect(parseRangeBoundary('05/03/2024 08:30:03.250', 'start', options)).toBe(instant);
      // La saisie à la milliseconde est lue même quand l'affichage est à la seconde.
      expect(parseRangeBoundary('05/03/2024 08:30:03.250', 'end', calendar)).toBe(instant);
      expect(rangeBoundaryPlaceholderKey(options)).toBe('dateTimeMs');
      expect(needsMillisecondBoundaries({ startMs: 0, endMs: 59_999 })).toBe(true);
      expect(needsMillisecondBoundaries({ startMs: 0, endMs: 60_000 })).toBe(false);
      expect(needsMillisecondBoundaries(null)).toBe(false);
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
