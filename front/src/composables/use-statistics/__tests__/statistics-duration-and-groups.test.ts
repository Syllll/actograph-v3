import {
  createStatisticsDurationFormatter,
  formatLongDuration,
  formatShortDuration,
  LONG_DURATION_THRESHOLD_MS,
  shouldUseLongDurationFormat,
  splitLongDuration,
} from '../statistics-duration.utils';
import { buildGroupStatisticsRows } from '../group-statistics.utils';
import { buildStatisticsWorksheets } from '../statistics-export.utils';
import { buildConditionalObservableOptions } from '../conditional-observable-options.utils';
import { ProtocolItemActionEnum } from '@services/observations/interface';
import type { IGeneralStatistics } from '@services/observations/statistics.interface';

const DAY = 24 * 60 * 60 * 1000;
const fr = { year: 'an', years: 'ans', month: 'mois', day: 'j', lessThanOneDay: 'moins d\'1 j' };

describe('formateur des durées de statistiques', () => {
  it('garde le format historique jusqu\'à 60 jours inclus', () => {
    expect(shouldUseLongDurationFormat(LONG_DURATION_THRESHOLD_MS)).toBe(false);
    expect(shouldUseLongDurationFormat(LONG_DURATION_THRESHOLD_MS + 1)).toBe(true);
    expect(shouldUseLongDurationFormat(undefined)).toBe(false);
    expect(shouldUseLongDurationFormat(Number.NaN)).toBe(false);
    const format = createStatisticsDurationFormatter(60 * DAY, fr);
    expect(format).toBe(formatShortDuration);
    expect(format(3_725_000)).toBe('1h 2min 5s');
    expect(format(2 * DAY + 3 * 3_600_000)).toBe('2j 3h 0min');
    expect(format(65_000)).toBe('1min 5s');
    expect(format(4_000)).toBe('4s');
  });

  it('garde les heures d\'une durée courte dans une longue chronique', () => {
    const format = createStatisticsDurationFormatter(400 * DAY, fr);
    expect(format(2 * 3_600_000)).toBe('2h 0min 0s');
    expect(format(366 * DAY)).toBe('1 an 1 j');
  });

  it('exprime en années, mois et jours une chronique en dates seules', () => {
    const format = createStatisticsDurationFormatter(61 * DAY, fr, true);
    expect(format(0)).toBe('0 j');
    expect(format(3_600_000)).toBe('moins d\'1 j');
    expect(format(12 * DAY)).toBe('12 j');
    expect(format(45 * DAY)).toBe('1 mois 15 j');
    expect(format(366 * DAY)).toBe('1 an 1 j');
    // 3 ans (1 096 j) + 4 mois (122 j) + 12 j, en moyennes grégoriennes arrondies.
    expect(format(1230 * DAY)).toBe('3 ans 4 mois 12 j');
    expect(formatLongDuration(2 * 365.2425 * DAY, { ...fr, years: 'y' })).toBe('2 y');
  });

  it('ne produit jamais de partie négative ni 12 mois', () => {
    for (let days = 0; days <= 4 * 366; days += 1) {
      const { years, months, days: rest } = splitLongDuration(days * DAY);
      expect(years).toBeGreaterThanOrEqual(0);
      expect(months).toBeGreaterThanOrEqual(0);
      expect(months).toBeLessThanOrEqual(11);
      expect(rest).toBeGreaterThanOrEqual(0);
      expect(rest).toBeLessThanOrEqual(31);
    }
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
