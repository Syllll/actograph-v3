import { shiftCivilDays } from '@actograph/core';
import { parseShift, shifter } from './shift-duration';

describe('shift duration', () => {
  it.each([
    ['+90s', { ms: 90_000 }],
    ['-00:02:00', { ms: -120_000 }],
    ['\u22121,5 min', { ms: -90_000 }],
    ['+250ms', { ms: 250 }],
    ['+01:00:00.5', { ms: 3_600_500 }],
    ['-2h', { ms: -7_200_000 }],
    ['+7d', { days: 7 }],
  ])('reads %s', (text, shift) => {
    expect(parseShift(text, 'by')).toEqual(shift);
  });

  it.each(['90s', '+90', '+0d', '-0.2ms', '+0.5d', '+1 week', '', '+1:00'])(
    'refuses %s',
    (text) => {
      expect(() => parseShift(text, 'by')).toThrow(/not a shift/);
    },
  );

  it('gives the same days as the core, across both clock changes', () => {
    const timeZone = 'Europe/Paris';
    const move = shifter(
      { days: 1 },
      { mode: 'calendar', timeZone, timeZoneSource: 'stored' },
    );
    for (const start of ['2026-03-27T00:00:00Z', '2026-10-23T00:00:00Z']) {
      for (let step = 0; step < 4 * 24 * 6; step += 1) {
        const ms = Date.parse(start) + step * 10 * 60_000 + 123;
        expect(move(ms)).toBe(shiftCivilDays(ms, 1, timeZone));
      }
    }
  });
});
