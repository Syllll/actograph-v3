/**
 * Réglages d'affichage d'une catégorie ou d'un observable, avec les règles de
 * cohérence de l'application (`updateItemGraphPreferences`). Là où elle ramène
 * sans le dire un réglage impossible à « normal », l'IA reçoit un refus.
 */
import {
  BackgroundPatternEnum,
  DisplayModeEnum,
  displayModeHasAxisRow,
  displayModeUsesSupportTarget,
  getCategoryGroup,
  getEffectiveDisplayMode,
  isContinuousCategory,
  isEligibleBackgroundSupportCategory,
  normalizeGraphColor,
  type IGraphPreferences,
  type IProtocolItem,
} from '@actograph/core';
import { quote, quoteList } from '../read/names';
import type { Problems } from './problems';
import { findCategory, ProtocolDraft } from './protocol-draft';

export const BACKGROUND_PATTERNS = Object.values(BackgroundPatternEnum);
export const DISPLAY_MODES = Object.values(DisplayModeEnum);

export interface DisplayInput {
  color?: string;
  strokeWidth?: number;
  backgroundPattern?: BackgroundPatternEnum;
  showLabel?: boolean;
  displayMode?: DisplayModeEnum;
  visible?: boolean;
  /** Null : sur tout le graphe. */
  targetCategory?: string | null;
  targetGroup?: string | null;
}

const FOR_BOTH = [
  'color',
  'strokeWidth',
  'backgroundPattern',
  'showLabel',
] as const;
const FOR_CATEGORIES = [
  'displayMode',
  'visible',
  'targetCategory',
  'targetGroup',
] as const;

/** Applique les réglages à `item` et rend les noms des champs réglés. */
export function applyDisplay(
  draft: ProtocolDraft,
  item: IProtocolItem,
  isCategory: boolean,
  input: DisplayInput,
  at: string,
  problems: Problems,
  warnings: string[],
): string[] | undefined {
  const sent = [...FOR_BOTH, ...FOR_CATEGORIES].filter(
    (key) => input[key] !== undefined,
  );
  if (!sent.length) {
    problems.add({
      field: at,
      code: 'NOTHING_TO_CHANGE',
      message: `${at}: send at least one display setting, such as "color".`,
    });
    return undefined;
  }
  const misplaced = FOR_CATEGORIES.filter(
    (key) => !isCategory && sent.includes(key),
  );
  if (misplaced.length) {
    problems.add({
      field: `${at}.${misplaced[0]}`,
      code: 'INVALID_DISPLAY',
      message: `${at}: ${quoteList(
        misplaced,
      )} can only be set on a category, not on one observable.`,
    });
    return undefined;
  }
  const next: IGraphPreferences = { ...item.graphPreferences };
  const { color, strokeWidth, backgroundPattern, showLabel, visible } = input;
  if (color !== undefined) {
    const normalized = normalizeGraphColor(color, '');
    if (!normalized) {
      problems.add({
        field: `${at}.color`,
        code: 'INVALID_COLOR',
        message: `${at}.color: ${quote(
          color,
        )} is not a colour. Send "#rrggbb", "rgb(r, g, b)" or a CSS name such as "orange".`,
      });
    } else {
      next.color = normalized;
      const own = (item.children ?? []).filter(
        ({ graphPreferences }) => graphPreferences?.color,
      );
      if (isCategory && own.length) {
        warnings.push(
          `The observables of ${quote(
            item.name,
          )} keep their own colours. To change them, use "setDisplay" on each observable.`,
        );
      }
    }
  }
  if (strokeWidth !== undefined) next.strokeWidth = strokeWidth;
  if (backgroundPattern !== undefined) {
    next.backgroundPattern = backgroundPattern;
  }
  if (showLabel !== undefined) next.showLabel = showLabel;
  if (visible !== undefined) next.visible = visible;
  if (isCategory && !applyMode(draft, item, input, next, at, problems)) {
    return undefined;
  }
  item.graphPreferences = next;
  if (
    isCategory &&
    !displayModeHasAxisRow(getEffectiveDisplayMode(item)) &&
    clearSupport(draft.items, item.id)
  ) {
    warnings.push(
      `${quote(
        item.name,
      )} no longer has its own row: categories drawn behind it are now drawn over the whole graph.`,
    );
  }
  return sent;
}

function applyMode(
  draft: ProtocolDraft,
  item: IProtocolItem,
  { displayMode, targetCategory, targetGroup }: DisplayInput,
  next: IGraphPreferences,
  at: string,
  problems: Problems,
): boolean {
  const refuse = (field: string, message: string) => {
    problems.add({
      field: `${at}.${field}`,
      code: 'INVALID_DISPLAY',
      message: `${at}.${field}: ${message}`,
    });
    return false;
  };
  if (displayMode !== undefined) {
    const allowed = isContinuousCategory(item)
      ? [
          DisplayModeEnum.Normal,
          DisplayModeEnum.Background,
          DisplayModeEnum.Frieze,
        ]
      : [DisplayModeEnum.Normal, DisplayModeEnum.VerticalLine];
    if (!allowed.includes(displayMode)) {
      return refuse(
        'displayMode',
        `${quote(item.name)} holds ${
          isContinuousCategory(item) ? 'states' : 'events'
        }, so its mode is one of ${quoteList(allowed)}.`,
      );
    }
    next.displayMode = displayMode;
  }
  const uses = displayModeUsesSupportTarget(
    getEffectiveDisplayMode({ action: item.action, graphPreferences: next }),
  );
  if (!uses) {
    if (targetCategory || targetGroup) {
      return refuse(
        targetCategory ? 'targetCategory' : 'targetGroup',
        'only used with the display mode "background" (states) or "verticalLine" (events). Send it with "displayMode".',
      );
    }
    if (next.supportCategoryId) next.supportCategoryId = null;
    if (next.supportGroupName) next.supportGroupName = null;
    return true;
  }
  if (targetCategory && targetGroup) {
    return refuse(
      'targetGroup',
      'send either "targetCategory" or "targetGroup", not both.',
    );
  }
  if (targetCategory) {
    const support = findCategory(
      draft,
      targetCategory,
      `${at}.targetCategory`,
      problems,
    );
    if (!support) return false;
    if (!isEligibleBackgroundSupportCategory(item.id, support)) {
      return refuse(
        'targetCategory',
        `${quote(
          support.name,
        )} has no row of its own on the graph, or is the same category. Choose a category shown as "normal" or "frieze".`,
      );
    }
    next.supportCategoryId = support.id;
    next.supportGroupName = null;
  } else if (targetGroup) {
    const groups = [
      ...new Set(draft.items.map(getCategoryGroup).filter(Boolean)),
    ] as string[];
    if (!groups.includes(targetGroup.trim())) {
      return refuse(
        'targetGroup',
        `there is no group of categories named ${quote(targetGroup)}. Groups: ${
          quoteList(groups) || 'none'
        }.`,
      );
    }
    next.supportGroupName = targetGroup.trim();
    next.supportCategoryId = null;
  } else if (targetCategory === null || targetGroup === null) {
    next.supportCategoryId = null;
    next.supportGroupName = null;
  }
  return true;
}

/** Une catégorie qui n'a plus de ligne ne peut plus en porter une autre. */
export function clearSupport(
  items: readonly IProtocolItem[],
  id: string,
): boolean {
  let cleared = false;
  for (const { graphPreferences } of items) {
    if (graphPreferences?.supportCategoryId !== id) continue;
    graphPreferences.supportCategoryId = null;
    cleared = true;
  }
  return cleared;
}
