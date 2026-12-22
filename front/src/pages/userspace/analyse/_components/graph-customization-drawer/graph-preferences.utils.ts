import {
  BackgroundPatternEnum,
  DisplayModeEnum,
  IGraphPreferences,
  IProtocolItem,
  ProtocolItemActionEnum,
} from '@services/observations/interface';
import {
  displayModeHasAxisRow,
  displayModeUsesSupportTarget,
  getEffectiveDisplayMode,
  isGraphCategoryType,
  isValidDisplayMode,
  listEligibleBackgroundSupportCategories,
  normalizeProtocolItemAction,
  resolveSupportCategoryId as resolveSupportCategoryIdFromCore,
} from '@actograph/core';

export function isDiscreteCategory(category: IProtocolItem): boolean {
  return normalizeProtocolItemAction(category.action) === ProtocolItemActionEnum.Discrete;
}

export function resolveCategoryDisplayMode(category: IProtocolItem): DisplayModeEnum {
  return getEffectiveDisplayMode(category);
}

export function sanitizeGraphPreferencePatch(
  preference: Partial<IGraphPreferences>
): Partial<IGraphPreferences> {
  const patch: Partial<IGraphPreferences> = {};

  if (typeof preference.color === 'string' && preference.color.trim() !== '') {
    patch.color = preference.color;
  }
  if (typeof preference.strokeWidth === 'number' && Number.isFinite(preference.strokeWidth)) {
    patch.strokeWidth = preference.strokeWidth;
  }
  if (
    preference.backgroundPattern !== undefined &&
    Object.values(BackgroundPatternEnum).includes(preference.backgroundPattern)
  ) {
    patch.backgroundPattern = preference.backgroundPattern;
  }
  if (
    preference.displayMode !== undefined &&
    Object.values(DisplayModeEnum).includes(preference.displayMode)
  ) {
    patch.displayMode = preference.displayMode;
  }

  if (preference.supportCategoryId === '' || preference.supportCategoryId === null) {
    patch.supportCategoryId = null;
  } else if (typeof preference.supportCategoryId === 'string') {
    patch.supportCategoryId = preference.supportCategoryId;
  }

  if (preference.supportGroupName === null) {
    patch.supportGroupName = null;
  } else if (typeof preference.supportGroupName === 'string') {
    patch.supportGroupName = preference.supportGroupName.trim() || null;
  }

  // Cibles d'arrière-plan / de trait vertical exclusives : catégorie ou groupe.
  if (patch.supportCategoryId) {
    patch.supportGroupName = null;
  } else if (patch.supportGroupName) {
    patch.supportCategoryId = null;
  }

  if (
    patch.displayMode !== undefined &&
    !displayModeUsesSupportTarget(patch.displayMode)
  ) {
    patch.supportCategoryId = null;
    patch.supportGroupName = null;
  }

  if (typeof preference.visible === 'boolean') {
    patch.visible = preference.visible;
  }

  if (typeof preference.showLabel === 'boolean') {
    patch.showLabel = preference.showLabel;
  }

  return patch;
}

/** Préférences héritables par les observables (pas displayMode ni les cibles d'arrière-plan). */
export function getObservablePropagationPatch(
  preference: Partial<IGraphPreferences>
): Partial<IGraphPreferences> {
  const patch: Partial<IGraphPreferences> = {};

  if (preference.color !== undefined) {
    patch.color = preference.color;
  }
  if (preference.strokeWidth !== undefined) {
    patch.strokeWidth = preference.strokeWidth;
  }
  if (preference.backgroundPattern !== undefined) {
    patch.backgroundPattern = preference.backgroundPattern;
  }

  return patch;
}

export function resolveSupportCategoryId(
  categoryId: string,
  supportCategoryId: string | null | undefined,
  categories: IProtocolItem[],
  getDisplayMode: (category: IProtocolItem) => DisplayModeEnum = resolveCategoryDisplayMode
): string | null {
  if (getDisplayMode === resolveCategoryDisplayMode) {
    return resolveSupportCategoryIdFromCore(categoryId, supportCategoryId, categories);
  }

  if (!supportCategoryId) {
    return null;
  }

  const isValid = categories.some(
    (category) =>
      category.id === supportCategoryId &&
      category.id !== categoryId &&
      displayModeHasAxisRow(getDisplayMode(category))
  );

  return isValid ? supportCategoryId : null;
}

export function listBackgroundSupportCategories(
  categoryId: string,
  categories: IProtocolItem[]
): IProtocolItem[] {
  return listEligibleBackgroundSupportCategories(categoryId, categories);
}

export type DisplayModeChoice = {
  displayMode: DisplayModeEnum;
  supportCategoryId: string | null;
  /** Arrière-plan ciblant un groupe (exclusif avec supportCategoryId). */
  supportGroupName?: string | null;
};

/**
 * Mode qui se dessine sur une cible verticale (tout le graphe, un groupe ou
 * une catégorie) : arrière-plan (continue) ou trait vertical (ponctuelle).
 */
export function usesSupportTarget(mode: DisplayModeEnum): boolean {
  return displayModeUsesSupportTarget(mode);
}

/** Les motifs ne s'appliquent qu'aux arrière-plans et aux frises. */
export function displayModeUsesPattern(mode: DisplayModeEnum): boolean {
  return mode === DisplayModeEnum.Background || mode === DisplayModeEnum.Frieze;
}

/**
 * Colonne « Étiquette » des observables : catégories en frise ou en trait
 * vertical, quand la chronique affiche les étiquettes.
 */
export function showsObservableLabelColumn(
  category: IProtocolItem,
  labelsEnabled: boolean
): boolean {
  if (!labelsEnabled) return false;
  const mode = resolveCategoryDisplayMode(category);
  return mode === DisplayModeEnum.Frieze || mode === DisplayModeEnum.VerticalLine;
}

/** Catégorie ciblée par un arrière-plan ou un trait vertical, `null` sinon. */
export function resolveSupportCategoryIdForDisplay(category: IProtocolItem): string | null {
  if (!usesSupportTarget(resolveCategoryDisplayMode(category))) return null;
  return category.graphPreferences?.supportCategoryId || null;
}

/** Groupe ciblé par un arrière-plan ou un trait vertical, `null` sinon ou sans groupe. */
export function resolveSupportGroupName(category: IProtocolItem): string | null {
  if (!usesSupportTarget(resolveCategoryDisplayMode(category))) return null;
  if (category.graphPreferences?.supportCategoryId) return null;
  const name = category.graphPreferences?.supportGroupName;
  return typeof name === 'string' && name.trim() ? name.trim() : null;
}

/** Patch de correction pour une catégorie dont les prefs graphiques sont incohérentes. */
export function getCategoryPreferenceRepairPatch(
  category: IProtocolItem,
  categories: IProtocolItem[]
): Partial<IGraphPreferences> {
  const prefs = category.graphPreferences;
  if (!prefs) {
    return {};
  }

  const patch: Partial<IGraphPreferences> = {};

  // Mode stocké incohérent avec l'action (discrète en arrière-plan ou frise,
  // continue en trait vertical) ou invalide : ramené au mode effectif.
  const effectiveMode = resolveCategoryDisplayMode(category);
  if (prefs.displayMode !== undefined && prefs.displayMode !== effectiveMode) {
    patch.displayMode = effectiveMode;
  }

  if (usesSupportTarget(effectiveMode)) {
    const resolvedSupport = resolveSupportCategoryId(
      category.id,
      prefs.supportCategoryId,
      categories
    );
    if (prefs.supportCategoryId && resolvedSupport === null) {
      patch.supportCategoryId = null;
    }
  } else {
    if (prefs.supportCategoryId) {
      patch.supportCategoryId = null;
    }
    if (prefs.supportGroupName) {
      patch.supportGroupName = null;
    }
  }

  return sanitizeGraphPreferencePatch(patch);
}

export function collectCategoryPreferenceRepairs(
  categories: IProtocolItem[]
): { categoryId: string; patch: Partial<IGraphPreferences> }[] {
  return categories
    .filter((category) => isGraphCategoryType(category.type))
    .map((category) => ({
      categoryId: category.id,
      patch: getCategoryPreferenceRepairPatch(category, categories),
    }))
    .filter(({ patch }) => Object.keys(patch).length > 0);
}

export function shouldApplyDisplayModeUpdate(
  category: IProtocolItem,
  nextMode: DisplayModeEnum,
  nextSupportCategoryId?: string | null,
  nextSupportGroupName?: string | null
): boolean {
  const rawMode = category.graphPreferences?.displayMode;
  const effectiveMode = resolveCategoryDisplayMode(category);
  const hasInvalidStoredMode = rawMode !== undefined && !isValidDisplayMode(rawMode);

  if (hasInvalidStoredMode) {
    return true;
  }

  if (effectiveMode !== nextMode) {
    return true;
  }

  if (usesSupportTarget(nextMode)) {
    const currentSupport = category.graphPreferences?.supportCategoryId ?? null;
    const nextSupport = nextSupportCategoryId ?? null;
    const currentGroup = currentSupport ? null : resolveSupportGroupName(category);
    const nextGroup = nextSupport ? null : nextSupportGroupName ?? null;
    return currentSupport !== nextSupport || currentGroup !== nextGroup;
  }

  return false;
}

/**
 * Patch à enregistrer pour un choix du sélecteur de mode, `null` si rien ne
 * change ou si la catégorie support choisie n'est pas une cible valide.
 */
export function buildDisplayModeChoicePatch(
  category: IProtocolItem,
  choice: DisplayModeChoice,
  categories: IProtocolItem[]
): Partial<IGraphPreferences> | null {
  const targeted = usesSupportTarget(choice.displayMode);
  let nextSupport: string | null = null;
  if (targeted && choice.supportCategoryId) {
    nextSupport = resolveSupportCategoryId(category.id, choice.supportCategoryId, categories);
    if (!nextSupport) return null;
  }
  const nextGroup = targeted && !nextSupport ? choice.supportGroupName ?? null : null;

  if (!shouldApplyDisplayModeUpdate(category, choice.displayMode, nextSupport, nextGroup)) {
    return null;
  }

  return targeted
    ? {
        displayMode: choice.displayMode,
        supportCategoryId: nextSupport,
        supportGroupName: nextGroup,
      }
    : { displayMode: choice.displayMode };
}
