import {
  Clock,
  clockOf,
  formatDuration,
  formatLocal,
  parsePeriodBound,
  parseTime,
} from './times';

const paris: Extract<Clock, { mode: 'calendar' }> = {
  mode: 'calendar',
  timeZone: 'Europe/Paris',
  timeZoneSource: 'stored',
};
const chrono: Clock = { mode: 'chronometer' };
const iso = (value: string | number, clock: Clock = paris) =>
  parseTime(value, clock, 'time').toISOString();
const failure = (value: string | number, clock: Clock = paris) => {
  try {
    return iso(value, clock);
  } catch (error: any) {
    return error.code;
  }
};

describe('MCP times', () => {
  it('reads local times in the zone, and instants with an offset', () => {
    expect(iso('2026-12-14 09:05')).toBe('2026-12-14T08:05:00.000Z');
    expect(iso(' 2026-07-14T09:05:12.25 ')).toBe('2026-07-14T07:05:12.250Z');
    expect(iso('2026-12-14T09:05-05:00')).toBe('2026-12-14T14:05:00.000Z');
    expect(iso('2026-12-14 09:05Z')).toBe('2026-12-14T09:05:00.000Z');
    expect(iso('2026-12-14')).toBe('2026-12-14T11:00:00.000Z');
  });

  it('refuses what is not a real time', () => {
    for (const value of [
      '2026-02-31 10:00',
      '2026-02-31T10:00:00Z',
      '2026-12-14 24:00',
      '2026-12-14 09:05+1',
      '2026-12-14T09:05:00+25:00',
      '2026-12-14T09:05:00Z00',
      '14/12/2026 09:05',
      '09:05',
      '9h05',
      '',
      1_700_000_000_000,
    ]) {
      expect([value, failure(value)]).toEqual([value, 'INVALID_TIME']);
    }
  });

  it('names both instants of a repeated time, which it then accepts', () => {
    try {
      parseTime('2026-10-25 02:30', paris, 'readings[3].time');
      throw new Error('accepted');
    } catch (error: any) {
      expect(error.code).toBe('AMBIGUOUS_TIME');
      expect(error.details).toEqual({
        field: 'readings[3].time',
        suggestions: ['2026-10-25T02:30:00+02:00', '2026-10-25T02:30:00+01:00'],
      });
      expect(
        error.details.suggestions.map((text: string) => iso(text)),
      ).toEqual(['2026-10-25T00:30:00.000Z', '2026-10-25T01:30:00.000Z']);
    }
    expect(failure('2026-03-29 02:30')).toBe('NONEXISTENT_TIME');
  });

  it('reads a day as a period in the zone, 25 hours long if need be', () => {
    const bounds = (clock: Clock, day: string) =>
      (['from', 'to'] as const).map((side) =>
        parsePeriodBound(day, clock, side).toISOString(),
      );
    expect(bounds(paris, '2026-10-25')).toEqual([
      '2026-10-24T22:00:00.000Z',
      '2026-10-25T22:59:59.999Z',
    ]);
    // Au Liban, l'heure d'été commence à minuit : 0 h n'existe pas ce jour-là.
    expect(bounds({ ...paris, timeZone: 'Asia/Beirut' }, '2026-03-29')[0]).toBe(
      '2026-03-28T22:00:00.000Z',
    );
  });

  it('reads elapsed times, never a bare number of seconds in text', () => {
    expect(iso('00:09:05', chrono)).toBe('1989-02-09T00:09:05.000Z');
    expect(iso('1:09:05.25', chrono)).toBe('1989-02-09T01:09:05.250Z');
    expect(iso(90_000, chrono)).toBe('1989-02-09T00:01:30.000Z');
    for (const value of ['90', '1:30', '00:61:00', -5, 1.5, '2026-12-14']) {
      expect([value, failure(value, chrono)]).toEqual([value, 'INVALID_TIME']);
    }
  });

  it('writes times it can read again', () => {
    const ms = Date.parse('2026-12-14T08:05:12.007Z');
    expect(formatLocal(ms, 'Europe/Paris')).toBe('2026-12-14 09:05:12.007');
    expect(iso(formatLocal(ms, 'Europe/Paris'))).toBe(
      new Date(ms).toISOString(),
    );
    expect(formatDuration(100 * 3_600_000 + 61_002)).toBe('100:01:01.002');
    expect(formatDuration(-2)).toBe('-00:00:00.002');
    expect(formatDuration(0)).toBe('00:00:00');
  });

  it('says where the zone comes from', () => {
    const meta = { timeZone: 'America/Montreal' };
    expect(clockOf({ mode: 'calendar', meta }, 'web')).toMatchObject({
      timeZoneSource: 'stored',
    });
    expect(clockOf({ mode: 'calendar' }, 'desktop')).toMatchObject({
      timeZoneSource: 'computer',
    });
    expect(
      clockOf({ mode: 'calendar', meta: { timeZone: 'Mars/Base' } }, 'web'),
    ).toMatchObject({ timeZone: 'UTC', timeZoneSource: 'utc' });
  });
});
