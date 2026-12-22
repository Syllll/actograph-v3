import {
  formatCalendarDateTime,
  getCalendarDateParts,
  getLocalTimeZone,
  getObservationTimeZone,
  isValidTimeZone,
  parseCalendarDateTimeInTimeZone,
  parseCalendarDateAtNoonInTimeZone,
} from '../../utils/observation-time-zone';

describe('observation time zone helpers', () => {
  it('formats one instant in its origin zone on devices with different local zones', () => {
    const instant = new Date('2026-10-25T01:10:00.123Z');
    expect(formatCalendarDateTime(instant, 'Europe/Paris', 'DD/MM/YYYY')).toBe('25/10/2026');
    expect(formatCalendarDateTime(instant, 'Europe/Paris', 'HH:mm:ss.SSS')).toBe('02:10:00.123');
    expect(formatCalendarDateTime(instant, 'Europe/Paris', 'HH:mm:ss')).toBe('02:10:00');
    expect(formatCalendarDateTime(instant, 'Europe/Paris', 'DD/MM/YYYY HH:mm:ss.SSS'))
      .toBe('25/10/2026 02:10:00.123');
    expect(formatCalendarDateTime(instant, 'America/Toronto', 'HH:mm:ss.SSS')).toBe('21:10:00.123');
    expect(getCalendarDateParts(instant, 'Europe/Paris')).toEqual({
      year: 2026, month: 10, day: 25, hour: 2, minute: 10, second: 0, millisecond: 123,
    });
  });

  it('validates metadata and keeps legacy device-local behavior when absent or invalid', () => {
    expect(getObservationTimeZone({ timeZone: 'Europe/Paris' })).toBe('Europe/Paris');
    expect(getObservationTimeZone({ timeZone: 'Not/AZone' })).toBeUndefined();
    expect(getObservationTimeZone(null)).toBeUndefined();
    expect(isValidTimeZone('America/Toronto')).toBe(true);
    expect(isValidTimeZone('Not/AZone')).toBe(false);
    const instant = new Date('2026-07-01T12:34:56.789Z');
    expect(getCalendarDateParts(instant)).toEqual(getCalendarDateParts(instant, getLocalTimeZone()));
  });

  it('parses explicit instants and resolves repeated and skipped wall times', () => {
    expect(parseCalendarDateTimeInTimeZone('2026-10-25T01:10:00.000Z', 'Europe/Paris')?.toISOString())
      .toBe('2026-10-25T01:10:00.000Z');
    expect(parseCalendarDateTimeInTimeZone('2026-10-25T02:10:00.000', 'Europe/Paris')?.toISOString())
      .toBe('2026-10-25T00:10:00.000Z');
    expect(parseCalendarDateTimeInTimeZone('2026-10-25T02:10:00.000', 'Europe/Paris', 'later')?.toISOString())
      .toBe('2026-10-25T01:10:00.000Z');
    expect(parseCalendarDateTimeInTimeZone('2026-10-25T02:10:00.000', 'Europe/Paris', 'reject'))
      .toBeNull();
    expect(parseCalendarDateTimeInTimeZone('2026-03-29T02:10:00.000', 'Europe/Paris'))
      .toBeNull();
    expect(parseCalendarDateTimeInTimeZone('25/10/2026 02:10:00.123', 'Europe/Paris')?.toISOString())
      .toBe('2026-10-25T00:10:00.123Z');
    expect(parseCalendarDateTimeInTimeZone('25/10/2026', 'Europe/Paris')?.toISOString())
      .toBe('2026-10-24T22:00:00.000Z');
  });
});

describe('parseCalendarDateAtNoonInTimeZone', () => {
  it('enregistre midi dans le fuseau de la chronique', () => {
    expect(parseCalendarDateAtNoonInTimeZone('15/03/2021', 'Europe/Paris')?.toISOString())
      .toBe('2021-03-15T11:00:00.000Z');
    expect(parseCalendarDateAtNoonInTimeZone('15/07/2021', 'Europe/Paris')?.toISOString())
      .toBe('2021-07-15T10:00:00.000Z');
    expect(parseCalendarDateAtNoonInTimeZone('28/03/2021', 'America/New_York')?.toISOString())
      .toBe('2021-03-28T16:00:00.000Z');
  });

  it('refuse une date invalide ou incomplète', () => {
    expect(parseCalendarDateAtNoonInTimeZone('31/02/2021', 'Europe/Paris')).toBeNull();
    expect(parseCalendarDateAtNoonInTimeZone('1/2/2021', 'Europe/Paris')).toBeNull();
    expect(parseCalendarDateAtNoonInTimeZone('15/03/2021 08:00', 'Europe/Paris')).toBeNull();
  });
});

describe('dates anciennes', () => {
  it.each(['04/03/1850', '04/03/1066', '04/03/0987', '04/03/0050'])('relit et réaffiche %s à l’identique', (text) => {
    for (const zone of ['Europe/Paris', 'UTC', 'America/New_York', 'Asia/Kolkata']) {
      const noon = parseCalendarDateAtNoonInTimeZone(text, zone);
      expect(noon).not.toBeNull();
      expect(formatCalendarDateTime(noon as Date, zone, 'DD/MM/YYYY HH:mm:ss')).toBe(`${text} 12:00:00`);
    }
    expect(parseCalendarDateAtNoonInTimeZone(text, 'UTC')?.toISOString())
      .toBe(`${text.slice(6)}-03-04T12:00:00.000Z`);
  });

  it('refuse un 29 février inexistant dans les premières années', () => {
    expect(parseCalendarDateAtNoonInTimeZone('29/02/0050', 'UTC')).toBeNull();
    expect(parseCalendarDateAtNoonInTimeZone('29/02/0004', 'UTC')).not.toBeNull();
  });

  it('numérote les années avant notre ère comme Date, sans les confondre', () => {
    expect(getCalendarDateParts(new Date('-000199-01-01T12:00:00.000Z'), 'UTC').year).toBe(-199);
    expect(getCalendarDateParts(new Date('0000-06-01T12:00:00.000Z'), 'UTC').year).toBe(0);
    expect(getCalendarDateParts(new Date('0001-06-01T12:00:00.000Z'), 'Europe/Paris').year).toBe(1);
  });
});
