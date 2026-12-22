import {
  chooseCalendarStep,
  civilFromDays,
  computeCalendarTickPlan,
  computeCalendarTicks,
  daysFromCivil,
  formatCalendarTickLabel,
  isoWeekOfDays,
  resolveAxisOriginMs,
  startOfCivilDayMs,
} from '../utils/calendar-ticks.utils';

const ms = (iso: string) => Date.parse(iso);
const isoList = (ticks: Array<{ timeMs: number }>) => ticks.map((t) => new Date(t.timeMs).toISOString());

describe('arithmétique civile', () => {
  it('aller-retour jours ↔ date, années bissextiles comprises', () => {
    expect(daysFromCivil(1970, 1, 1)).toBe(0);
    expect(civilFromDays(daysFromCivil(2016, 2, 29))).toEqual({ year: 2016, month: 2, day: 29 });
    expect(daysFromCivil(2016, 3, 1) - daysFromCivil(2016, 2, 28)).toBe(2);
    expect(daysFromCivil(1900, 3, 1) - daysFromCivil(1900, 2, 28)).toBe(1);
    expect(daysFromCivil(2000, 3, 1) - daysFromCivil(2000, 2, 28)).toBe(2);
    expect(civilFromDays(-1)).toEqual({ year: 1969, month: 12, day: 31 });
  });

  it('semaines ISO : semaine 53 et semaine 1 de l\'année suivante', () => {
    // 2020 compte 53 semaines ; le 1er janvier 2021 (vendredi) est en S53 2020.
    expect(isoWeekOfDays(daysFromCivil(2020, 12, 28))).toEqual({ isoYear: 2020, week: 53 });
    expect(isoWeekOfDays(daysFromCivil(2021, 1, 1))).toEqual({ isoYear: 2020, week: 53 });
    expect(isoWeekOfDays(daysFromCivil(2021, 1, 4))).toEqual({ isoYear: 2021, week: 1 });
    // 2014 : le 30 décembre 2013 (lundi) ouvre la S01 2014.
    expect(isoWeekOfDays(daysFromCivil(2013, 12, 30))).toEqual({ isoYear: 2014, week: 1 });
  });
});

describe('début de jour dans un fuseau', () => {
  it('suit les changements d\'heure (Europe/Paris)', () => {
    expect(new Date(startOfCivilDayMs(2024, 3, 31, 'Europe/Paris')).toISOString())
      .toBe('2024-03-30T23:00:00.000Z');
    expect(new Date(startOfCivilDayMs(2024, 4, 1, 'Europe/Paris')).toISOString())
      .toBe('2024-03-31T22:00:00.000Z');
    expect(new Date(startOfCivilDayMs(2024, 10, 28, 'Europe/Paris')).toISOString())
      .toBe('2024-10-27T23:00:00.000Z');
  });

  it('prend le premier instant existant quand minuit est sauté (America/Santiago)', () => {
    // Le 11/09/2022 à Santiago, 00:00 passe directement à 01:00 (UTC−3).
    expect(new Date(startOfCivilDayMs(2022, 9, 11, 'America/Santiago')).toISOString())
      .toBe('2022-09-11T04:00:00.000Z');
  });

  it('UTC et fuseaux à décalage fixe', () => {
    expect(startOfCivilDayMs(2014, 1, 1, 'UTC')).toBe(ms('2014-01-01T00:00:00Z'));
    expect(startOfCivilDayMs(2014, 1, 1, 'Asia/Kolkata')).toBe(ms('2013-12-31T18:30:00Z'));
  });
});

describe('computeCalendarTicks', () => {
  it('années : 1er janvier dans le fuseau, pas multiple quand il y en a trop', () => {
    const ticks = computeCalendarTicks({
      startMs: ms('2006-03-01T00:00:00Z'), endMs: ms('2010-06-01T00:00:00Z'),
      unit: 'year', timeZone: 'America/New_York',
    });
    expect(isoList(ticks)).toEqual([
      '2007-01-01T05:00:00.000Z', '2008-01-01T05:00:00.000Z',
      '2009-01-01T05:00:00.000Z', '2010-01-01T05:00:00.000Z',
    ]);
    expect(ticks.map((t) => t.label)).toEqual(['2007', '2008', '2009', '2010']);

    const long = computeCalendarTicks({
      startMs: ms('1950-01-01T00:00:00Z'), endMs: ms('2024-01-01T00:00:00Z'),
      unit: 'year', timeZone: 'UTC',
    });
    expect(long.map((t) => t.label)).toEqual(['1950', '1960', '1970', '1980', '1990', '2000', '2010', '2020']);
  });

  it('mois : pas de 3 ou 6 mois alignés sur janvier', () => {
    const ticks = computeCalendarTicks({
      startMs: ms('2014-01-15T00:00:00Z'), endMs: ms('2016-12-31T00:00:00Z'),
      unit: 'month', timeZone: 'UTC',
    });
    expect(ticks.map((t) => t.label)).toEqual(['07/2014', '01/2015', '07/2015', '01/2016', '07/2016']);
    expect(chooseCalendarStep('month', 35, 10)).toBe(6);
    expect(chooseCalendarStep('month', 24, 10)).toBe(3);
  });

  it('mois : année bissextile et changement d\'heure', () => {
    const ticks = computeCalendarTicks({
      startMs: ms('2016-01-20T00:00:00Z'), endMs: ms('2016-04-20T00:00:00Z'),
      unit: 'month', timeZone: 'Europe/Paris',
    });
    expect(isoList(ticks)).toEqual([
      '2016-01-31T23:00:00.000Z', '2016-02-29T23:00:00.000Z', '2016-03-31T22:00:00.000Z',
    ]);
    expect(ticks.map((t) => t.label)).toEqual(['02/2016', '03/2016', '04/2016']);
  });

  it('semaines ISO : lundis, semaine 53, libellés S.. année ISO', () => {
    const ticks = computeCalendarTicks({
      startMs: ms('2020-12-20T00:00:00Z'), endMs: ms('2021-01-12T00:00:00Z'),
      unit: 'isoWeek', timeZone: 'UTC',
    });
    expect(isoList(ticks)).toEqual([
      '2020-12-21T00:00:00.000Z', '2020-12-28T00:00:00.000Z',
      '2021-01-04T00:00:00.000Z', '2021-01-11T00:00:00.000Z',
    ]);
    expect(ticks.map((t) => t.label)).toEqual(['S52 2020', 'S53 2020', 'S01 2021', 'S02 2021']);
  });

  it('jours : minuit local, 29 février, jour de 23 h', () => {
    const leap = computeCalendarTicks({
      startMs: ms('2016-02-27T12:00:00Z'), endMs: ms('2016-03-02T12:00:00Z'),
      unit: 'day', timeZone: 'UTC',
    });
    expect(leap.map((t) => t.label)).toEqual(['28/02/2016', '29/02/2016', '01/03/2016', '02/03/2016']);

    const dst = computeCalendarTicks({
      startMs: ms('2024-03-30T12:00:00Z'), endMs: ms('2024-04-01T12:00:00Z'),
      unit: 'day', timeZone: 'Europe/Paris',
    });
    expect(isoList(dst)).toEqual(['2024-03-30T23:00:00.000Z', '2024-03-31T22:00:00.000Z']);
  });

  it('jours trop nombreux : monte aux semaines ISO (lundis), jamais à un multiple de jours', () => {
    const plan = computeCalendarTickPlan({
      startMs: ms('2024-01-01T00:00:00Z'), endMs: ms('2024-03-01T00:00:00Z'),
      unit: 'day', timeZone: 'UTC',
    });
    expect(plan?.unit).toBe('isoWeek');
    expect(plan?.step).toBe(1);
    expect(plan!.ticks.length).toBeLessThanOrEqual(10);
    for (const tick of plan!.ticks) expect(new Date(tick.timeMs).getUTCDay()).toBe(1);
    expect(plan!.ticks[0]!.label).toBe('S01 2024');
  });

  it('jour ou semaine sur plusieurs années : monte jusqu’à l’année, graduations au 1er janvier', () => {
    for (const unit of ['day', 'isoWeek'] as const) {
      const plan = computeCalendarTickPlan({
        startMs: ms('2009-01-01T11:00:00Z'), endMs: ms('2024-12-31T11:00:00Z'),
        unit, timeZone: 'Europe/Paris',
      });
      expect(plan?.unit).toBe('year');
      expect(plan!.ticks.map((t) => t.label)).toEqual(['2010', '2012', '2014', '2016', '2018', '2020', '2022', '2024']);
    }
    // Quelques mois : la semaine devient le mois, aligné sur le 1er.
    const months = computeCalendarTickPlan({
      startMs: ms('2024-01-01T00:00:00Z'), endMs: ms('2024-06-15T00:00:00Z'),
      unit: 'isoWeek', timeZone: 'UTC',
    });
    expect(months?.unit).toBe('month');
    expect(months!.ticks.map((t) => t.label)).toEqual(['01/2024', '02/2024', '03/2024', '04/2024', '05/2024', '06/2024']);
  });

  it('l’unité choisie redevient effective sur une plage courte (réglette)', () => {
    const plan = computeCalendarTickPlan({
      startMs: ms('2014-03-01T00:00:00Z'), endMs: ms('2014-03-08T00:00:00Z'),
      unit: 'day', timeZone: 'UTC',
    });
    expect(plan?.unit).toBe('day');
    expect(plan!.ticks).toHaveLength(8);
  });

  it('bornes incluses ; plage invalide ou sans graduation : liste vide', () => {
    expect(computeCalendarTicks({ startMs: ms('2014-01-01T00:00:00Z'), endMs: ms('2015-01-01T00:00:00Z'),
      unit: 'year', timeZone: 'UTC' }).map((t) => t.label)).toEqual(['2014', '2015']);
    expect(computeCalendarTicks({ startMs: 10, endMs: 5, unit: 'day' })).toEqual([]);
    expect(computeCalendarTicks({ startMs: ms('2014-03-01T00:00:00Z'), endMs: ms('2014-06-01T00:00:00Z'),
      unit: 'year', timeZone: 'UTC' })).toEqual([]);
  });
});

describe('libellés et origine', () => {
  it('formate selon l\'unité dans le fuseau', () => {
    const t = ms('2014-01-02T23:30:00Z');
    expect(formatCalendarTickLabel(t, 'day', 'UTC')).toBe('02/01/2014');
    expect(formatCalendarTickLabel(t, 'day', 'Europe/Paris')).toBe('03/01/2014');
    expect(formatCalendarTickLabel(t, 'month', 'Europe/Paris')).toBe('01/2014');
    expect(formatCalendarTickLabel(t, 'year', 'Europe/Paris')).toBe('2014');
  });

  it('résout une origine date seule dans le fuseau, ou un instant ISO', () => {
    expect(resolveAxisOriginMs('2006-01-01', 'Europe/Paris')).toBe(ms('2005-12-31T23:00:00Z'));
    expect(resolveAxisOriginMs('2006-01-01T10:00:00.000Z', 'Europe/Paris')).toBe(ms('2006-01-01T10:00:00Z'));
    expect(resolveAxisOriginMs(null)).toBeNull();
    expect(resolveAxisOriginMs('n\'importe quoi')).toBeNull();
  });
});
