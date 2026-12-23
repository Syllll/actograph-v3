import {
  ConditionOperatorEnum,
  ObservableStateEnum,
  ProtocolItemActionEnum,
  ProtocolItemTypeEnum,
  ReadingTypeEnum,
} from '../../enums';
import { IProtocolItem, IReading } from '../../types';
import { calculateCategoryStatistics } from '../../statistics/category-statistics';
import { calculateGeneralStatistics } from '../../statistics/general-statistics';
import { calculateConditionalStatistics } from '../../statistics/conditional-statistics';
import { scopeReadingsForStatistics } from '../../statistics/reading-scope';
import { parseCalendarDateAtNoonInTimeZone } from '../../utils/observation-time-zone';

/**
 * Chroniques longues en dates seules (relevés à midi, Europe/Paris), données
 * inventées. Les attendus sont des jours civils comptés indépendamment du code.
 */
const DAY = 86_400_000;
const HOUR = 3_600_000;
const TZ = 'Europe/Paris';

let nextId = 1;
function noon(dmy: string): Date {
  const date = parseCalendarDateAtNoonInTimeZone(dmy, TZ);
  if (!date) throw new Error(`date invalide : ${dmy}`);
  return date;
}
function reading(type: ReadingTypeEnum, dmy: string, name = ''): IReading {
  return { id: nextId++, type, name, dateTime: noon(dmy) };
}
const start = (dmy: string) => reading(ReadingTypeEnum.START, dmy);
const stop = (dmy: string) => reading(ReadingTypeEnum.STOP, dmy);
const data = (dmy: string, name: string) => reading(ReadingTypeEnum.DATA, dmy, name);

const observable = (name: string, meta?: Record<string, unknown>): IProtocolItem => ({
  id: `o-${name}`,
  name,
  type: ProtocolItemTypeEnum.Observable,
  ...(meta ? { meta } : {}),
});
function category(
  id: string,
  children: IProtocolItem[],
  options: { group?: string; discrete?: boolean; explicitEnd?: boolean } = {},
): IProtocolItem {
  return {
    id,
    name: id,
    type: ProtocolItemTypeEnum.Category,
    action: options.discrete ? ProtocolItemActionEnum.Discrete : ProtocolItemActionEnum.Continuous,
    meta: {
      ...(options.group ? { group: options.group } : {}),
      ...(options.explicitEnd ? { explicitEnd: true } : {}),
    },
    children,
  };
}

/** Jours civils entre deux dates JJ/MM/AAAA, en UTC pur. */
function civilDays(from: string, to: string): number {
  const utc = (dmy: string) => {
    const [d, m, y] = dmy.split('/').map(Number);
    const date = new Date(0);
    date.setUTCFullYear(y, m - 1, d);
    return date.getTime();
  };
  return (utc(to) - utc(from)) / DAY;
}

function categoryStats(item: IProtocolItem, readings: IReading[]) {
  const scope = scopeReadingsForStatistics(readings);
  return calculateCategoryStatistics(
    item,
    scope.scopedReadings,
    scope.observationStart as Date,
    scope.observationEnd as Date,
  );
}
const durationOf = (stats: ReturnType<typeof categoryStats>, name: string) =>
  stats.observables.find((o) => o.observableName === name)?.onDuration;

describe('chronique de 15 ans : fins explicites, trous, chevauchements, groupe', () => {
  const END = 'Fin · Scolarité';
  const schooling = category(
    'Scolarité',
    [observable('Collège'), observable('Lycée'), observable('Université'), observable(END, { role: 'stateEnd' })],
    { explicitEnd: true, group: 'Vie' },
  );
  const housing = category('Logement', [observable('Parents'), observable('Appart')], { group: 'Vie' });
  const events = category('Événements', [observable('Déménagement')], { discrete: true });
  const items = [schooling, housing, events];
  const readings = [
    start('01/09/2009'),
    data('01/09/2009', 'Collège'),
    data('01/09/2009', 'Parents'),
    data('01/07/2013', END),
    data('15/11/2013', 'Lycée'),
    data('01/07/2016', END),
    data('01/09/2016', 'Université'),
    data('01/09/2016', 'Appart'),
    data('01/09/2016', 'Déménagement'),
    data('03/01/2020', 'Déménagement'),
    stop('01/09/2024'),
  ];
  const general = calculateGeneralStatistics(readings, items, false, {
    categoryGroups: [{ name: 'Vie' }],
  });
  const stats = categoryStats(schooling, readings);

  it('durée totale en jours civils', () => {
    expect(civilDays('01/09/2009', '01/09/2024')).toBe(5479);
    expect(general.totalDuration).toBe(5479 * DAY);
  });

  it('durées par état, heure d\'été comprise, fin jamais comptée', () => {
    expect(durationOf(stats, 'Collège')).toBe(civilDays('01/09/2009', '01/07/2013') * DAY);
    // 15/11/2013 à midi en hiver (UTC+1), 01/07/2016 à midi en été (UTC+2) : une heure de moins.
    expect(durationOf(stats, 'Lycée')).toBe(civilDays('15/11/2013', '01/07/2016') * DAY - HOUR);
    // État ouvert au STOP.
    expect(durationOf(stats, 'Université')).toBe(civilDays('01/09/2016', '01/09/2024') * DAY);
    expect(durationOf(stats, END)).toBeUndefined();
  });

  it('les pourcentages ont pour base la chronique : leur somme est la part couverte', () => {
    const covered = stats.observables.reduce((sum, o) => sum + o.onDuration, 0);
    const sum = stats.observables.reduce((total, o) => total + o.onPercentage, 0);
    expect(sum).toBeCloseTo((covered / (5479 * DAY)) * 100, 8);
    expect(sum).toBeLessThan(100);
  });

  it('groupe : union sans double compte, fin non comptée', () => {
    const life = general.groups?.find((group) => group.groupName === 'Vie');
    expect(life?.coveredDuration).toBe(5479 * DAY);
    expect(life?.coveredPercentage).toBe(100);
    expect(life?.onCount).toBe(3 + 2);
  });

  it('catégorie ponctuelle : un compte, aucune durée', () => {
    const summary = general.categories.find((c) => c.categoryName === 'Événements');
    expect(summary?.totalDuration).toBe(0);
    expect(categoryStats(events, readings).observables[0].onCount).toBe(2);
  });
});

describe('quatre siècles et heure solaire de Paris', () => {
  it('l\'écart d\'heure légale entre 1620 et 2024 est exact', () => {
    const readings = [start('15/03/1620'), data('15/03/1620', 'X'), stop('15/03/2024')];
    const stats = calculateGeneralStatistics(readings, [category('C', [observable('X')])]);
    expect(civilDays('15/03/1620', '15/03/2024')).toBe(147_558);
    // Heure solaire (UTC+0:09:21) en 1620, UTC+1 en mars 2024 : 50 min 39 s de moins.
    expect(147_558 * DAY - stats.totalDuration).toBe((50 * 60 + 39) * 1000);
    expect(stats.categories[0].totalDuration).toBe(stats.totalDuration);
  });

  it('de l\'an 1 à l\'an 9999, les millisecondes restent des entiers exacts', () => {
    const readings = [start('01/01/0001'), data('01/01/0001', 'X'), stop('31/12/9999')];
    const stats = calculateGeneralStatistics(readings, [category('C', [observable('X')])]);
    expect(Number.isSafeInteger(stats.totalDuration)).toBe(true);
    expect(Math.round(stats.totalDuration / DAY)).toBe(civilDays('01/01/0001', '31/12/9999'));
  });
});

describe('plusieurs sessions : un STOP clôt l\'état, comme dans le graphe', () => {
  const item = category('C', [observable('A'), observable('B')], { group: 'G' });
  // Session 1 : A du 01/01 au STOP du 11/01. Session 2 : reprise le 21/01, B le 26/01.
  const readings = [
    start('01/01/2021'),
    data('01/01/2021', 'A'),
    stop('11/01/2021'),
    start('21/01/2021'),
    data('26/01/2021', 'B'),
    stop('31/01/2021'),
  ];

  it('A = 10 j, B = 5 j ; la durée totale reste du premier START au dernier STOP', () => {
    const stats = categoryStats(item, readings);
    expect(durationOf(stats, 'A')).toBe(10 * DAY);
    expect(durationOf(stats, 'B')).toBe(5 * DAY);
    expect(stats.observationDuration).toBe(30 * DAY);
    const general = calculateGeneralStatistics(readings, [item]);
    expect(general.totalDuration).toBe(30 * DAY);
    expect(general.categories[0].totalDuration).toBe(15 * DAY);
    expect(general.groups?.[0].coveredDuration).toBe(15 * DAY);
  });

  it('mode avancé : mêmes durées, et « A est On » s\'arrête au STOP', () => {
    const none = calculateConditionalStatistics(readings, [item], {
      targetCategoryId: 'C',
      conditionGroups: [],
      groupOperator: ConditionOperatorEnum.AND,
    });
    expect(none.categoryStatistics.observables.map((o) => o.onDuration)).toEqual([10 * DAY, 5 * DAY]);
    const onA = calculateConditionalStatistics(readings, [item], {
      targetCategoryId: 'C',
      groupOperator: ConditionOperatorEnum.AND,
      conditionGroups: [{
        operator: ConditionOperatorEnum.AND,
        observables: [{ observableName: 'A', state: ObservableStateEnum.ON }],
      }],
    });
    expect(onA.filteredPeriods).toEqual([{ start: noon('01/01/2021'), end: noon('11/01/2021') }]);
  });

  it('un STOP et un START au même instant : l\'état de la nouvelle session compte', () => {
    const sameInstant = [
      start('01/01/2021'),
      data('01/01/2021', 'A'),
      stop('11/01/2021'),
      start('11/01/2021'),
      data('11/01/2021', 'B'),
      stop('21/01/2021'),
    ];
    const stats = categoryStats(item, sameInstant);
    expect(durationOf(stats, 'A')).toBe(10 * DAY);
    expect(durationOf(stats, 'B')).toBe(10 * DAY);
  });
});

describe('chronique sans STOP : l\'état ouvert dure jusqu\'au dernier relevé partout', () => {
  const states = category('C', [observable('A'), observable('B')]);
  const other = category('K', [observable('X')]);
  const readings = [start('01/01/2021'), data('01/01/2021', 'A'), data('31/01/2021', 'X')];

  it('vue globale et mode avancé donnent 30 j', () => {
    const general = calculateGeneralStatistics(readings, [states, other]);
    expect(general.categories[0].totalDuration).toBe(30 * DAY);
    const none = calculateConditionalStatistics(readings, [states, other], {
      targetCategoryId: 'C',
      conditionGroups: [],
      groupOperator: ConditionOperatorEnum.AND,
    });
    expect(none.categoryStatistics.observables[0].onDuration).toBe(30 * DAY);
  });

  it('la condition « A est On » couvre l\'état ouvert', () => {
    const onA = calculateConditionalStatistics(readings, [states, other], {
      targetCategoryId: 'K',
      groupOperator: ConditionOperatorEnum.AND,
      conditionGroups: [{
        operator: ConditionOperatorEnum.AND,
        observables: [{ observableName: 'A', state: ObservableStateEnum.ON }],
      }],
    });
    expect(onA.filteredPeriods).toEqual([{ start: noon('01/01/2021'), end: noon('31/01/2021') }]);
  });
});

describe('bornes : le START gouverne, les relevés après le STOP sont écartés', () => {
  it('un état saisi avant le START et un relevé après le STOP ne comptent pas', () => {
    const item = category('C', [observable('A'), observable('B')]);
    const readings = [
      data('01/01/2020', 'A'),
      start('01/01/2021'),
      data('01/03/2021', 'B'),
      stop('01/01/2022'),
      data('01/02/2022', 'A'),
    ];
    const general = calculateGeneralStatistics(readings, [item]);
    expect(general.totalDuration).toBe(365 * DAY);
    expect(general.categories[0].totalDuration).toBe(civilDays('01/03/2021', '01/01/2022') * DAY);
    expect(general.totalReadings).toBe(3);
  });
});

describe('dates seules : jours à midi', () => {
  const item = category('C', [observable('A')]);
  const duration = (from: string, to: string) =>
    calculateGeneralStatistics([start(from), data(from, 'A'), stop(to)], [item]).categories[0].totalDuration;

  it('du jour J au jour J+1 : 24 h ; le même jour : 0', () => {
    expect(duration('10/05/2021', '11/05/2021')).toBe(DAY);
    expect(duration('10/05/2021', '10/05/2021')).toBe(0);
  });

  it('la nuit du passage à l\'heure d\'été dure 23 h', () => {
    expect(duration('27/03/2021', '28/03/2021')).toBe(23 * HOUR);
    expect(duration('01/03/2021', '01/04/2021')).toBe(31 * DAY - HOUR);
  });
});
