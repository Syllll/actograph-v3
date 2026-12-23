import { ProtocolItemActionEnum, ProtocolItemTypeEnum, ReadingTypeEnum } from '../enums';
import {
  ICategoryGroupStatistics,
  ICategoryGroupStatisticsDetail,
  IPeriod,
  IProtocolItem,
  IReading,
} from '../types';
import { getCategoryGroup, syncCategoryGroups } from '../utils/observation-graph-meta';
import { splitCategoryObservables } from './category-statistics';
import { subtractPausesFromPeriods, unionPeriods } from './period-calculator';
import { sortCategoryReadingsByTime } from '../utils/reading-order';

function isContinuousCategory(category: IProtocolItem): boolean {
  return !category.action || category.action === ProtocolItemActionEnum.Continuous;
}

function sumPeriods(periods: IPeriod[]): number {
  return periods.reduce((sum, period) => sum + (period.end.getTime() - period.start.getTime()), 0);
}

/**
 * États d'une catégorie continue, en périodes : un état commence au relevé
 * d'un de ses observables et se termine au relevé suivant de la catégorie (état
 * suivant ou fin explicite) ou au STOP qui clôt la session, comme dans le
 * graphe, sinon à `observationEnd`. Les commentaires (`#…`)
 * sont ignorés, comme dans les autres statistiques.
 */
export function collectCategoryStatePeriods(
  category: IProtocolItem,
  readings: IReading[],
  observationEnd: Date,
): { periods: IPeriod[]; onCount: number } {
  const { stateObservables, terminatorNames, stateEndName } = splitCategoryObservables(category);
  const stateNames = new Set(stateObservables.map((observable) => observable.name || ''));
  const terminators = new Set(terminatorNames);
  const relevant = sortCategoryReadingsByTime(
    readings.filter((reading) =>
      reading.type === ReadingTypeEnum.STOP || (
        reading.type === ReadingTypeEnum.DATA &&
        !reading.name?.startsWith('#') &&
        terminators.has(reading.name || ''))),
    stateEndName,
  );

  const periods: IPeriod[] = [];
  let onCount = 0;
  let currentStart: Date | null = null;
  for (const reading of relevant) {
    if (currentStart) {
      periods.push({ start: currentStart, end: reading.dateTime });
      currentStart = null;
    }
    if (reading.type === ReadingTypeEnum.DATA && stateNames.has(reading.name || '')) {
      currentStart = reading.dateTime;
      onCount += 1;
    }
  }
  if (currentStart) {
    periods.push({ start: currentStart, end: observationEnd });
  }
  return { periods: periods.filter((period) => period.start < period.end), onCount };
}

function countDiscreteOccurrences(category: IProtocolItem, readings: IReading[]): number {
  const names = new Set(
    splitCategoryObservables(category).stateObservables.map((observable) => observable.name || ''),
  );
  return readings.filter((reading) =>
    reading.type === ReadingTypeEnum.DATA &&
    !reading.name?.startsWith('#') &&
    names.has(reading.name || '')).length;
}

/**
 * Statistiques par groupe de catégories (`meta.group`).
 *
 * Pour chaque groupe : durée couverte (union des états de ses catégories
 * continues, sans double compte quand deux catégories se chevauchent), nombre
 * d'occurrences (somme sur ses catégories) et détail par catégorie. Les groupes
 * suivent l'ordre de `categoryGroups` (voir `syncCategoryGroups`) ; les
 * catégories sans groupe forment un dernier bloc `groupName = null`.
 *
 * Renvoie `[]` quand aucune catégorie n'a de groupe.
 */
export function calculateCategoryGroupStatistics(
  protocolItems: IProtocolItem[],
  readings: IReading[],
  options: {
    pausePeriods: IPeriod[];
    observationEnd: Date;
    observationDuration: number;
    includePauses?: boolean;
    categoryGroups?: unknown;
  },
): ICategoryGroupStatistics[] {
  const categories = protocolItems.filter((item) => item.type === ProtocolItemTypeEnum.Category);
  if (!categories.some((category) => getCategoryGroup(category))) {
    return [];
  }

  const removePauses = (periods: IPeriod[]) =>
    options.includePauses ? periods : subtractPausesFromPeriods(periods, options.pausePeriods);

  const details = categories.map((category): {
    group: string | null;
    periods: IPeriod[];
    detail: ICategoryGroupStatisticsDetail;
  } => {
    const continuous = isContinuousCategory(category);
    if (!continuous) {
      return {
        group: getCategoryGroup(category),
        periods: [],
        detail: {
          categoryId: category.id,
          categoryName: category.name || '',
          continuous,
          coveredDuration: 0,
          onCount: countDiscreteOccurrences(category, readings),
        },
      };
    }
    const { periods, onCount } = collectCategoryStatePeriods(category, readings, options.observationEnd);
    const effective = unionPeriods([removePauses(periods)]);
    return {
      group: getCategoryGroup(category),
      periods: effective,
      detail: {
        categoryId: category.id,
        categoryName: category.name || '',
        continuous,
        coveredDuration: sumPeriods(effective),
        onCount,
      },
    };
  });

  const order: Array<string | null> = syncCategoryGroups(options.categoryGroups, categories)
    .map((group) => group.name);
  if (details.some((entry) => entry.group === null)) order.push(null);

  return order.map((groupName) => {
    const members = details.filter((entry) => entry.group === groupName);
    const coveredDuration = sumPeriods(unionPeriods(members.map((entry) => entry.periods)));
    return {
      groupName,
      coveredDuration,
      coveredPercentage: options.observationDuration > 0
        ? (coveredDuration / options.observationDuration) * 100
        : 0,
      onCount: members.reduce((sum, entry) => sum + entry.detail.onCount, 0),
      categories: members.map((entry) => entry.detail),
    };
  });
}
