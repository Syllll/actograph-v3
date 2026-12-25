import { isGraphCategoryType, type IGraphPreferences } from '@actograph/core';

interface GroupedItem {
  type?: string;
  meta?: Record<string, any> | null;
  graphPreferences?: IGraphPreferences;
}

/**
 * Renomme un groupe dans les catégories : `meta.group`, et les arrière-plans ou
 * traits verticaux qui le visent. Modifie `items` sur place. L'ordre et le titre
 * des groupes sont ailleurs (`renameCategoryGroupInList` de `@actograph/core`).
 */
export function renameCategoryGroupInItems(
  items: readonly GroupedItem[],
  from: string,
  to: string,
): void {
  for (const item of items) {
    if (!isGraphCategoryType(item.type)) continue;
    if (
      typeof item.meta?.group === 'string' &&
      item.meta.group.trim() === from
    ) {
      item.meta = { ...item.meta, group: to };
    }
    if (item.graphPreferences?.supportGroupName === from) {
      item.graphPreferences = {
        ...item.graphPreferences,
        supportGroupName: to,
      };
    }
  }
}
