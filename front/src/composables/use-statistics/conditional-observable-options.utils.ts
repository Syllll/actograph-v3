import { isStateEndObservable } from '@actograph/core';
import { ProtocolItemActionEnum } from '@services/observations/interface';

export interface IConditionalObservableOption {
  label: string;
  value: string;
}

export interface IConditionalObservableProtocolItem {
  type?: string;
  id?: string;
  name?: string;
  action?: string;
  meta?: Record<string, unknown> | null;
  children?: IConditionalObservableProtocolItem[];
}

function findProtocolCategory(
  items: IConditionalObservableProtocolItem[],
  categoryId: string,
): IConditionalObservableProtocolItem | null {
  for (const item of items) {
    if (item.type === 'category' && item.id === categoryId) {
      return item;
    }
    if (item.children?.length) {
      const found = findProtocolCategory(item.children, categoryId);
      if (found) {
        return found;
      }
    }
  }
  return null;
}

export function isContinuousCategoryAction(
  action?: string | ProtocolItemActionEnum,
): boolean {
  return !action || action === ProtocolItemActionEnum.Continuous;
}

export function resolveCategoryIsContinuous(
  items: IConditionalObservableProtocolItem[],
  categoryId: string,
): boolean {
  const category = findProtocolCategory(items, categoryId);
  if (!category) {
    return true;
  }

  return isContinuousCategoryAction(category.action);
}

/**
 * Observables proposables comme conditions du mode avancé :
 * catégories continues uniquement, hors observables de la catégorie cible et
 * hors observables de fin explicite (une fin n'est pas un état).
 */
export function buildConditionalObservableOptions(
  items: IConditionalObservableProtocolItem[],
  targetCategoryId: string | null,
): IConditionalObservableOption[] {
  const targetCategoryObservableNames = new Set<string>();

  if (targetCategoryId) {
    const targetCategory = findProtocolCategory(items, targetCategoryId);
    if (targetCategory?.children) {
      for (const child of targetCategory.children) {
        if (child.type === 'observable' && child.name) {
          targetCategoryObservableNames.add(child.name);
        }
      }
    }
  }

  const observables: IConditionalObservableOption[] = [];

  for (const item of items) {
    if (
      item.type !== 'category' ||
      !item.children ||
      !isContinuousCategoryAction(item.action)
    ) {
      continue;
    }

    for (const child of item.children) {
      if (
        child.type === 'observable' &&
        child.name &&
        !isStateEndObservable(child) &&
        !targetCategoryObservableNames.has(child.name)
      ) {
        observables.push({
          label: child.name,
          value: child.name,
        });
      }
    }
  }

  return observables;
}
