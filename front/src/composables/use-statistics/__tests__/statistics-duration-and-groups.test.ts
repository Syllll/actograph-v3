import {
  createRangeDurationFormatter,
  createStatisticsDurationFormatter,
  formatCalendarSpan,
  formatLongDuration,
  formatShortDuration,
  LONG_DURATION_THRESHOLD_MS,
  shouldUseLongDurationFormat,
  splitCalendarSpan,
  splitLongDuration,
} from '../statistics-duration.utils';
import { parseCalendarDateAtNoonInTimeZone, parseCalendarDateTimeInTimeZone } from '@actograph/core';
import { buildGroupStatisticsRows } from '../group-statistics.utils';
import {
  buildGeneralMetricRows,
  buildStatisticsWorksheets,
  formatCategorySummaryDuration,
} from '../statistics-export.utils';
import { buildConditionalObservableOptions } from '../conditional-observable-options.utils';
import { ProtocolItemActionEnum } from '@services/observations/interface';
import type { IGeneralStatistics } from '@services/observations/statistics.interface';

const DAY = 24 * 60 * 60 * 1000;
const fr = { year: 'an', years: 'ans', month: 'mois', day: 'j', lessThanOneDay: 'moins d\'1 j' };
const enShort = { day: 'd', hour: 'h', minute: 'min', second: 's' };

describe('formateur des durées de statistiques', () => {
  it('garde le format historique jusqu\'à 60 jours inclus', () => {
    expect(shouldUseLongDurationFormat(LONG_DURATION_THRESHOLD_MS)).toBe(false);
    expect(shouldUseLongDurationFormat(LONG_DURATION_THRESHOLD_MS + 1)).toBe(true);
    expect(shouldUseLongDurationFormat(undefined)).toBe(false);
    expect(shouldUseLongDurationFormat(Number.NaN)).toBe(false);
    const format = createStatisticsDurationFormatter(60 * DAY, fr);
    expect(format(3_725_000)).toBe('1h 2min 5s');
    expect(format(2 * DAY + 3 * 3_600_000)).toBe('2j 3h 0min');
    expect(format(65_000)).toBe('1min 5s');
    expect(format(4_000)).toBe('4s');
    expect(formatShortDuration(2 * DAY + 3 * 3_600_000)).toBe('2j 3h 0min');
  });

  it('format historique : unités de la langue, pas de « j » en anglais', () => {
    const en = { year: 'y', years: 'y', month: 'mo', day: 'd', lessThanOneDay: 'less than 1 d' };
    const format = createStatisticsDurationFormatter(10 * DAY, en, false, enShort);
    expect(format(2 * DAY + 3 * 3_600_000)).toBe('2d 3h 0min');
  });

  it('garde les heures d\'une durée courte dans une longue chronique', () => {
    const format = createStatisticsDurationFormatter(400 * DAY, fr);
    expect(format(2 * 3_600_000)).toBe('2h 0min 0s');
    expect(format(366 * DAY)).toBe('1 an');
    expect(format(200 * DAY)).toBe('200 j');
  });

  it('somme de durées : jours sous un an, années et mois arrondis au mois au-delà', () => {
    const format = createStatisticsDurationFormatter(61 * DAY, fr, true);
    expect(format(0)).toBe('0 j');
    expect(format(3_600_000)).toBe('moins d\'1 j');
    expect(format(12 * DAY)).toBe('12 j');
    expect(format(45 * DAY)).toBe('45 j');
    expect(format(181 * DAY)).toBe('181 j');
    expect(format(364 * DAY)).toBe('364 j');
    expect(format(365 * DAY)).toBe('1 an');
    expect(format(366 * DAY)).toBe('1 an');
    expect(format(729 * DAY)).toBe('2 ans');
    expect(format(731 * DAY)).toBe('2 ans');
    // 01/09/2009 → 01/07/2013 : 1 399 j, soit 3 ans 9,97 mois.
    expect(format(1399 * DAY)).toBe('3 ans 10 mois');
    expect(format(1230 * DAY)).toBe('3 ans 4 mois');
    expect(format(5479 * DAY)).toBe('15 ans');
    // 15/03/1620 → 15/03/2024, heure solaire de Paris comprise.
    expect(format(147_558 * DAY - (50 * 60 + 39) * 1000)).toBe('404 ans');
    expect(formatLongDuration(2 * 365.2425 * DAY, { ...fr, years: 'y' })).toBe('2 y');
  });

  it('dates seules sous 60 jours : jamais d\'heures ni de minutes', () => {
    const format = createStatisticsDurationFormatter(31 * DAY - 3_600_000, fr, true);
    // 01/03 → 01/04 à midi, à Paris : 31 j moins l'heure d'été.
    expect(format(31 * DAY - 3_600_000)).toBe('31 j');
    // Nuit du passage à l'heure d'été : 23 h ; à l'heure d'hiver : 25 h.
    expect(format(23 * 3_600_000)).toBe('1 j');
    expect(format(25 * 3_600_000)).toBe('1 j');
    expect(format(DAY)).toBe('1 j');
    expect(format(0)).toBe('0 j');
  });

  it('ne produit jamais de partie négative ni 12 mois', () => {
    for (let days = 0; days <= 30 * 366; days += 1) {
      const { years, months, days: rest } = splitLongDuration(days * DAY);
      expect(years).toBeGreaterThanOrEqual(0);
      expect(months).toBeGreaterThanOrEqual(0);
      expect(months).toBeLessThanOrEqual(11);
      expect(rest).toBeGreaterThanOrEqual(0);
      expect(rest).toBeLessThan(365);
      if (years > 0 || months > 0) expect(rest).toBe(0);
    }
  });
});

describe('durée d\'une plage : différence civile dans le fuseau de la chronique', () => {
  const paris = 'Europe/Paris';
  const at = (dmy: string) => {
    const date = parseCalendarDateAtNoonInTimeZone(dmy, paris);
    if (!date) throw new Error(dmy);
    return date;
  };
  const span = (from: string, to: string) => formatCalendarSpan(at(from), at(to), paris, fr, true);

  it('années, mois et jours du calendrier', () => {
    expect(span('01/09/2009', '01/07/2013')).toBe('3 ans 10 mois');
    expect(span('01/02/2021', '01/03/2021')).toBe('1 mois');
    expect(span('01/01/2012', '01/01/2014')).toBe('2 ans');
    expect(span('01/03/2011', '01/03/2012')).toBe('1 an');
    expect(span('01/01/2021', '01/07/2021')).toBe('6 mois');
    expect(span('15/11/2013', '01/07/2016')).toBe('2 ans 7 mois 16 j');
    expect(span('31/01/2021', '01/03/2021')).toBe('1 mois 1 j');
    // Un an après le 29 février : le 28 février (jour ramené à la fin du mois).
    expect(span('29/02/2020', '28/02/2021')).toBe('1 an');
    expect(span('10/05/2021', '10/05/2021')).toBe('0 j');
  });

  it('heure d\'été et heure solaire d\'avant 1911', () => {
    expect(span('27/03/2021', '28/03/2021')).toBe('1 j');
    expect(span('01/03/2021', '01/04/2021')).toBe('1 mois');
    expect(span('15/03/1620', '15/03/2024')).toBe('404 ans');
    expect(span('01/01/1911', '01/06/1911')).toBe('5 mois');
    expect(span('01/01/0001', '01/01/9999')).toBe('9998 ans');
  });

  it('avec heures : la différence civile suit l\'heure murale', () => {
    const start = parseCalendarDateTimeInTimeZone('2021-01-10 18:00', paris) as Date;
    const end = parseCalendarDateTimeInTimeZone('2021-07-10 09:00', paris) as Date;
    // Le 10/07 à 9 h précède le 10/07 à 18 h : 5 mois (au 10/06 à 18 h), puis 29 jours pleins.
    expect(splitCalendarSpan(start, end, paris)).toEqual({ years: 0, months: 5, days: 29 });
  });

  it('vue Plages : différence civile en calendrier, somme au chronomètre', () => {
    const range = { start: at('01/09/2009'), end: at('01/07/2013') };
    const ms = range.end.getTime() - range.start.getTime();
    const calendar = createRangeDurationFormatter({
      observedDurationMs: 15 * 365 * DAY, units: fr, dateOnly: true, calendar: true, timeZone: paris,
    });
    expect(calendar(ms, range)).toBe('3 ans 10 mois');
    const chronometer = createRangeDurationFormatter({
      observedDurationMs: 15 * 365 * DAY, units: fr, dateOnly: false, calendar: false, timeZone: paris,
    });
    expect(chronometer(ms, range)).toBe('3 ans 10 mois');
    expect(chronometer(45 * DAY)).toBe('45j 0h 0min');
    // Chronique courte avec heures : format historique, même avec les dates.
    const short = createRangeDurationFormatter({
      observedDurationMs: 10 * DAY, units: fr, dateOnly: false, calendar: true, timeZone: paris,
    });
    expect(short(2 * DAY + 3 * 3_600_000, range)).toBe('2j 3h 0min');
  });
});

const general: IGeneralStatistics = {
  totalDuration: 100,
  totalReadings: 4,
  pauseCount: 0,
  pauseDuration: 0,
  observationDuration: 100,
  categories: [
    { categoryId: 'a', categoryName: 'Poste', activeObservablesCount: 1, totalDuration: 40 },
    { categoryId: 'b', categoryName: 'Lieu', activeObservablesCount: 1, totalDuration: 30 },
  ],
  groups: [
    {
      groupName: 'Emploi',
      coveredDuration: 40,
      coveredPercentage: 40,
      onCount: 3,
      categories: [
        { categoryId: 'a', categoryName: 'Poste', continuous: true, coveredDuration: 40, onCount: 1 },
        { categoryId: 'e', categoryName: 'Événements', continuous: false, coveredDuration: 0, onCount: 2 },
      ],
    },
    {
      groupName: null,
      coveredDuration: 30,
      coveredPercentage: 30,
      onCount: 1,
      categories: [{ categoryId: 'b', categoryName: 'Lieu', continuous: true, coveredDuration: 30, onCount: 1 }],
    },
  ],
};

describe('statistiques par groupe : lignes et export', () => {
  const formatDuration = (ms: number) => `${ms}ms`;

  it('produit une ligne par groupe suivie du détail de ses catégories', () => {
    const rows = buildGroupStatisticsRows(general.groups ?? [], { formatDuration, ungroupedLabel: 'Sans groupe' });
    expect(rows.map((row) => [row.kind, row.name, row.duration, row.percentage, row.onCount])).toEqual([
      ['group', 'Emploi', '40ms', '40.0%', 3],
      ['category', 'Poste', '40ms', '', 1],
      ['category', 'Événements', '', '', 2],
      ['group', 'Sans groupe', '30ms', '30.0%', 1],
      ['category', 'Lieu', '30ms', '', 1],
    ]);
  });

  it('exporte la feuille par groupe à la place de la feuille par catégorie', () => {
    const t = (key: string) => key;
    const byCategory = buildStatisticsWorksheets({
      activeTab: 'general', generalStatistics: general, categoryStatistics: null,
      conditionalStatistics: null, t, formatDuration,
    });
    expect(byCategory?.map((sheet) => sheet.name)).toEqual([
      'statisticsUi.exportSheetGeneral', 'statisticsUi.exportSheetGeneralByCategory',
    ]);
    const byGroup = buildStatisticsWorksheets({
      activeTab: 'general', generalStatistics: general, categoryStatistics: null,
      conditionalStatistics: null, t, formatDuration, generalBreakdown: 'group',
    });
    expect(byGroup?.[1]?.name).toBe('statisticsUi.exportSheetGeneralByGroup');
    expect(byGroup?.[1]?.rows[2]).toEqual({
      groupName: 'Emploi', categoryName: 'Événements', duration: '', percentage: '', onCount: 2,
      durationSeconds: null, percentageNumber: null,
    });
    // Sans groupes, la bascule « par groupe » retombe sur la feuille historique.
    const noGroups = buildStatisticsWorksheets({
      activeTab: 'general', generalStatistics: { ...general, groups: undefined }, categoryStatistics: null,
      conditionalStatistics: null, t, formatDuration, generalBreakdown: 'group',
    });
    expect(noGroups).toEqual(byCategory?.map((sheet) => ({ ...sheet })));
  });
});

describe('conditions : l\'observable de fin n\'est pas proposé', () => {
  it('écarte meta.role = stateEnd', () => {
    const options = buildConditionalObservableOptions([
      {
        id: 'a', type: 'category', action: ProtocolItemActionEnum.Continuous,
        children: [
          { type: 'observable', name: 'Cheffe' },
          { type: 'observable', name: 'Fin · Poste', meta: { role: 'stateEnd' } },
        ],
      },
    ], null);
    expect(options.map((option) => option.value)).toEqual(['Cheffe']);
  });
});

describe('vue globale : lignes sobres', () => {
  const t = (key: string) => (key === 'statisticsUi.noDuration' ? '—' : key);
  const formatDuration = (ms: number) => `${ms}ms`;

  it('sans pause, les lignes de pauses sont omises, à l\'écran comme à l\'export', () => {
    expect(buildGeneralMetricRows(general, t, formatDuration).map((row) => row.label)).toEqual([
      'statisticsUi.metricTotalObservationDuration', 'statisticsUi.metricTotalReadings',
    ]);
    // Avec une pause : durée sans pauses, nombre, durée, et ce qu'elles deviennent.
    const withPause = { ...general, pauseCount: 1, pauseDuration: 10, observationDuration: general.totalDuration };
    const counted = buildGeneralMetricRows(withPause, t, formatDuration);
    expect(counted).toHaveLength(6);
    expect(counted[1]).toEqual({
      label: 'statisticsUi.metricObservationDurationExclPauses', value: `${general.totalDuration - 10}ms`,
      durationMs: general.totalDuration - 10,
    });
    expect(counted[5]).toEqual({ label: 'statisticsUi.metricPausesHandling', value: 'statisticsUi.pausesHandlingCounted' });
    // Pauses exclues : la durée sans pauses ne dépend pas du réglage, seule la dernière ligne change.
    const excluded = buildGeneralMetricRows(
      { ...withPause, observationDuration: general.totalDuration - 10 }, t, formatDuration, false,
    );
    expect(excluded.slice(0, 5)).toEqual(counted.slice(0, 5));
    expect(excluded[5].value).toBe('statisticsUi.pausesHandlingExcluded');
    const sheets = buildStatisticsWorksheets({
      activeTab: 'general', generalStatistics: general, categoryStatistics: null,
      conditionalStatistics: null, t, formatDuration,
    });
    expect(sheets?.[0].rows.map(({ label, value }) => ({ label, value })))
      .toEqual(buildGeneralMetricRows(general, t, formatDuration).map(({ label, value }) => ({ label, value })));
  });

  it('une catégorie ponctuelle n\'a pas de durée : « — », une continue vide garde « 0 »', () => {
    const stats = {
      ...general,
      categories: [
        { categoryId: 'a', categoryName: 'Poste', activeObservablesCount: 0, totalDuration: 0 },
        { categoryId: 'e', categoryName: 'Événements', activeObservablesCount: 1, totalDuration: 0 },
      ],
    };
    const isContinuous = (id: string) => id !== 'e';
    expect(stats.categories.map((c) => formatCategorySummaryDuration(c, formatDuration, t, isContinuous)))
      .toEqual(['0ms', '—']);
    const sheets = buildStatisticsWorksheets({
      activeTab: 'general', generalStatistics: stats, categoryStatistics: null,
      conditionalStatistics: null, t, formatDuration, categoryIsContinuous: isContinuous,
    });
    expect(sheets?.[1].rows.map((row) => row.totalDuration)).toEqual(['0ms', '—']);
  });
});
