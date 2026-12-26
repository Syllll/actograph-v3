import type { ICategoryGroupStatistics } from '@services/observations/statistics.interface';

/** Ligne du tableau « par groupe » : un groupe, puis le détail de ses catégories. */
export interface GroupStatisticsRow {
  key: string;
  kind: 'group' | 'category';
  name: string;
  /** Durée formatée ; vide pour une catégorie ponctuelle (sans durée). */
  duration: string;
  /** Pourcentage formaté (`12.5%`) ; vide pour une ligne de détail. */
  percentage: string;
  /** Mêmes chiffres, non formatés ; `null` quand le texte est vide. */
  durationMs: number | null;
  percentageValue: number | null;
  onCount: number;
}

export interface BuildGroupStatisticsRowsOptions {
  formatDuration: (ms: number) => string;
  /** Libellé du bloc des catégories sans groupe. */
  ungroupedLabel: string;
}

/**
 * Lignes partagées par le tableau de la vue globale et par l'export, pour
 * qu'ils restent identiques.
 */
export function buildGroupStatisticsRows(
  groups: ICategoryGroupStatistics[],
  options: BuildGroupStatisticsRowsOptions,
): GroupStatisticsRow[] {
  return groups.flatMap((group, groupIndex) => {
    const groupKey = `group-${groupIndex}`;
    const groupRow: GroupStatisticsRow = {
      key: groupKey,
      kind: 'group',
      name: group.groupName ?? options.ungroupedLabel,
      duration: options.formatDuration(group.coveredDuration),
      percentage: `${(group.coveredPercentage || 0).toFixed(1)}%`,
      durationMs: group.coveredDuration,
      percentageValue: group.coveredPercentage || 0,
      onCount: group.onCount,
    };
    const categoryRows = group.categories.map((category): GroupStatisticsRow => ({
      key: `${groupKey}-${category.categoryId}`,
      kind: 'category',
      name: category.categoryName,
      duration: category.continuous ? options.formatDuration(category.coveredDuration) : '',
      percentage: '',
      durationMs: category.continuous ? category.coveredDuration : null,
      percentageValue: null,
      onCount: category.onCount,
    }));
    return [groupRow, ...categoryRows];
  });
}
