import { omit } from '@utils/general/omit';
import {
  normalizeProtocolItemAction,
  ProtocolItemTypeEnum,
} from '@actograph/core';
import { ConflictException } from '@nestjs/common';
import { randomUUID } from 'node:crypto';
import { isDeepStrictEqual } from 'node:util';
import type { ProtocolItem } from '../../entities/protocol.entity';

type Occurrence = { item: ProtocolItem; categoryName: string };

function append<T>(groups: Map<string, T[]>, key: string, value: T): void {
  const group = groups.get(key);
  if (group) group.push(value);
  else groups.set(key, [value]);
}

function observableConflict(name: string, categoryNames: string[]): never {
  const categories = [...new Set(categoryNames)];
  throw new ConflictException({
    code: 'MERGE_OBSERVABLE_CONFLICT',
    observableName: name,
    categoryNames: categories,
    message: `L’observable « ${name} » a des définitions incompatibles dans le protocole fusionné (${categories.join(
      ', ',
    )}).`,
  });
}

function collectObservables(items: ProtocolItem[]): Map<string, Occurrence[]> {
  const occurrences = new Map<string, Occurrence[]>();
  const visit = (item: ProtocolItem, categoryName: string): void => {
    if (item.type === ProtocolItemTypeEnum.Observable) {
      append(occurrences, item.name, { item, categoryName });
    } else {
      for (const child of item.children ?? []) visit(child, item.name);
    }
  };
  for (const item of items) visit(item, item.name);
  return occurrences;
}

function prepareSource(items: ProtocolItem[]) {
  const mergedItems = new Map<ProtocolItem, ProtocolItem>();
  const categoriesById = new Map<string, ProtocolItem[]>();
  const categoriesByName = new Map<string, ProtocolItem[]>();

  const indexCategories = (siblings: ProtocolItem[]): void => {
    for (const item of siblings) {
      if (item.type === ProtocolItemTypeEnum.Category) {
        append(categoriesById, item.id, item);
        append(categoriesByName, item.name, item);
        indexCategories(item.children ?? []);
      }
    }
  };
  indexCategories(items);

  const resolveSupport = (item: ProtocolItem): ProtocolItem | undefined => {
    const { supportCategoryId, supportCategoryName } =
      item.graphPreferences ?? {};
    if (supportCategoryId) {
      const byId = categoriesById.get(supportCategoryId);
      if (byId?.length === 1) return byId[0];
    }
    if (supportCategoryName) {
      const byName = categoriesByName.get(supportCategoryName);
      if (byName?.length === 1) return byName[0];
    }
    return undefined;
  };

  const withoutReferences = (item: ProtocolItem): unknown => {
    const { children, action, graphPreferences, ...fields } = omit(item, 'id');
    const preferences = graphPreferences
      ? omit(graphPreferences, 'supportCategoryId', 'supportCategoryName')
      : {};
    return {
      ...fields,
      action: normalizeProtocolItemAction(action),
      children: (children ?? []).map(withoutReferences),
      preferences,
    };
  };

  // Compare duplicate siblings without their local IDs, including the target
  // of a graphical support reference and all fields that distinguish siblings.
  const comparable = (item: ProtocolItem): unknown => {
    const support = resolveSupport(item);
    const supportDefinition = support && withoutReferences(support);
    const sameSupportDefinitions =
      support &&
      categoriesByName
        .get(support.name)
        ?.filter((category) =>
          isDeepStrictEqual(supportDefinition, withoutReferences(category)),
        );
    return {
      definition: withoutReferences(item),
      childDefinitions: (item.children ?? []).map(comparable),
      supportDefinition,
      supportPosition: support && sameSupportDefinitions?.indexOf(support),
    };
  };

  return { mergedItems, resolveSupport, comparable };
}

export interface MergedProtocol {
  items: ProtocolItem[];
  /** Merged ID of every category and observable, by its ID in each source. */
  leftIds: Map<string, string>;
  rightIds: Map<string, string>;
}

/** A repeated source ID designates its first item, as in any lookup by ID. */
function idsBySource(
  items: ProtocolItem[],
  mergedItems: ReadonlyMap<ProtocolItem, ProtocolItem>,
): Map<string, string> {
  const ids = new Map<string, string>();
  const visit = (item: ProtocolItem): void => {
    const merged = mergedItems.get(item);
    if (merged && !ids.has(item.id)) ids.set(item.id, merged.id);
    item.children?.forEach(visit);
  };
  items.forEach(visit);
  return ids;
}

/** Merge by exact reading name and preserve ambiguity already shared by the sources. */
export function mergeProtocolItems(
  left: ProtocolItem[],
  right: ProtocolItem[],
): MergedProtocol {
  const first = prepareSource(left);
  const second = prepareSource(right);

  const mergeSiblings = (
    a: ProtocolItem[],
    b: ProtocolItem[],
    parent?: string,
  ): ProtocolItem[] => {
    const group = (items: ProtocolItem[]): Map<string, ProtocolItem[]> => {
      const groups = new Map<string, ProtocolItem[]>();
      for (const item of items) {
        const categoryAction =
          item.type === ProtocolItemTypeEnum.Category
            ? normalizeProtocolItemAction(item.action)
            : undefined;
        append(
          groups,
          JSON.stringify([item.type, item.name, categoryAction]),
          item,
        );
      }
      return groups;
    };

    const matches = new Map<ProtocolItem, ProtocolItem>();
    const matchedRight = new Set<ProtocolItem>();
    const rightGroups = group(b);
    for (const [key, leftGroup] of group(a)) {
      const rightGroup = rightGroups.get(key);
      if (!rightGroup) continue;

      const pair = (leftItem: ProtocolItem, rightItem: ProtocolItem): void => {
        matches.set(leftItem, rightItem);
        matchedRight.add(rightItem);
      };
      if (leftGroup.length === 1 && rightGroup.length === 1) {
        pair(leftGroup[0], rightGroup[0]);
        continue;
      }

      // Exact clones retain IDs. Otherwise, use equivalent definitions to pair
      // duplicate siblings, even when two distinct siblings are reordered.
      for (const item of leftGroup) {
        const sameId = rightGroup.filter(
          (candidate) => candidate.id === item.id,
        );
        if (
          sameId.length === 1 &&
          leftGroup.filter((candidate) => candidate.id === item.id).length === 1
        ) {
          pair(item, sameId[0]);
        }
      }
      const unmatchedLeft = leftGroup.filter((item) => !matches.has(item));
      const unmatchedRight = rightGroup.filter(
        (item) => !matchedRight.has(item),
      );
      const leftDefinitions = unmatchedLeft.map(first.comparable);
      const rightDefinitions = unmatchedRight.map(second.comparable);
      if (isDeepStrictEqual(leftDefinitions, rightDefinitions)) {
        unmatchedLeft.forEach((item, index) =>
          pair(item, unmatchedRight[index]),
        );
        continue;
      }
      leftDefinitions.forEach((definition, index) => {
        const candidates = unmatchedRight.filter((_, rightIndex) =>
          isDeepStrictEqual(definition, rightDefinitions[rightIndex]),
        );
        if (
          candidates.length === 1 &&
          leftDefinitions.filter((other) =>
            isDeepStrictEqual(definition, other),
          ).length === 1
        ) {
          pair(unmatchedLeft[index], candidates[0]);
        }
      });
    }

    const mergeItem = (
      source: ProtocolItem,
      origin: typeof first,
      match?: ProtocolItem,
    ): ProtocolItem => {
      if (
        match &&
        normalizeProtocolItemAction(source.action) !==
          normalizeProtocolItemAction(match.action)
      ) {
        observableConflict(source.name, [parent ?? source.name]);
      }

      const { children, ...fields } = source;
      const item: ProtocolItem = {
        ...structuredClone(fields),
        id: randomUUID(),
      };
      origin.mergedItems.set(source, item);
      if (match) second.mergedItems.set(match, item);
      if (children !== undefined || match?.children !== undefined) {
        if (origin === first) {
          item.children = mergeSiblings(
            children ?? [],
            match?.children ?? [],
            source.name,
          );
        } else {
          item.children = mergeSiblings([], children ?? [], source.name);
        }
      }
      return item;
    };

    return [
      ...a.map((item) => mergeItem(item, first, matches.get(item))),
      ...b
        .filter((item) => !matchedRight.has(item))
        .map((item) => mergeItem(item, second)),
    ];
  };

  const merged = mergeSiblings(left, right);
  const rightObservables = collectObservables(right);
  for (const [name, leftOccurrences] of collectObservables(left)) {
    const rightOccurrences = rightObservables.get(name);
    if (!rightOccurrences) continue;
    const mappedLeft = new Set(
      leftOccurrences.map(({ item }) => first.mergedItems.get(item)),
    );
    if (
      leftOccurrences.length !== rightOccurrences.length ||
      rightOccurrences.some(
        ({ item }) => !mappedLeft.has(second.mergedItems.get(item)),
      )
    ) {
      // Readings refer to the name alone. They can keep an ambiguity common
      // to both sources, but the union must never add another interpretation.
      observableConflict(
        name,
        [...leftOccurrences, ...rightOccurrences].map(
          ({ categoryName }) => categoryName,
        ),
      );
    }
  }

  const updated = new Set<ProtocolItem>();
  for (const source of [first, second]) {
    for (const [original, item] of source.mergedItems) {
      if (updated.has(item)) continue;
      updated.add(item);
      const preferences = item.graphPreferences;
      if (!preferences) continue;
      const support = source.resolveSupport(original);
      const target = support && source.mergedItems.get(support);
      if (target) preferences.supportCategoryId = target.id;
      else if (preferences.supportCategoryId)
        delete preferences.supportCategoryId;
      if (preferences.supportCategoryName)
        delete preferences.supportCategoryName;
    }
  }
  return {
    items: merged,
    leftIds: idsBySource(left, first.mergedItems),
    rightIds: idsBySource(right, second.mergedItems),
  };
}
