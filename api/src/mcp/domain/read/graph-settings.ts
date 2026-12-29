/** Réglages du menu « Affichage » du graphe, enregistrés avec la chronique. */
import {
  BackgroundPatternEnum,
  DEFAULT_GRAPH_AXIS_UNIT,
  DEFAULT_GRAPH_FRIEZE_HEIGHT,
  DEFAULT_GRAPH_FRIEZE_LABELS,
  displayModeUsesSupportTarget,
  getEffectiveDisplayMode,
  normalizeObservationGraphOptions,
  type IProtocolItem,
} from '@actograph/core';
import { Clock, timeFields } from './times';

export const DATE_ONLY = /^\d{4}-\d{2}-\d{2}$/;

/**
 * Seulement ce qui diffère du réglage par défaut, avec les noms de champs de
 * `edit_chronicle`. L'unité et l'origine de l'axe n'existent qu'avec des dates.
 */
export function describeGraphSettings(
  meta: Record<string, unknown> | null | undefined,
  clock: Clock,
): Record<string, unknown> {
  const {
    graphFriezeHeight: friezeHeight,
    graphFriezeLabels: friezeLabels,
    graphAxisUnit: axisUnit,
    graphAxisOrigin: origin,
    graphTimeRange: range,
  } = normalizeObservationGraphOptions(meta);
  const dated = clock.mode === 'calendar';
  return {
    ...(friezeHeight !== DEFAULT_GRAPH_FRIEZE_HEIGHT && { friezeHeight }),
    ...(friezeLabels !== DEFAULT_GRAPH_FRIEZE_LABELS && { friezeLabels }),
    ...(dated && axisUnit !== DEFAULT_GRAPH_AXIS_UNIT && { axisUnit }),
    ...(dated &&
      origin && {
        axisOrigin: DATE_ONLY.test(origin)
          ? origin
          : timeFields(new Date(origin).getTime(), clock),
      }),
    ...(range && {
      period: {
        from: timeFields(range.start.getTime(), clock),
        to: timeFields(range.end.getTime(), clock),
      },
    }),
  };
}

const PATTERNS: readonly unknown[] = Object.values(BackgroundPatternEnum);

/** Réglages de tracé propres à un élément, tels que `setDisplay` les écrit. */
export function describeDrawing({ graphPreferences }: IProtocolItem) {
  const { strokeWidth, backgroundPattern, showLabel } = graphPreferences ?? {};
  return {
    ...(typeof strokeWidth === 'number' && { strokeWidth }),
    ...(PATTERNS.includes(backgroundPattern) && { backgroundPattern }),
    ...(typeof showLabel === 'boolean' && { showLabel }),
  };
}

/** Catégorie ou groupe derrière lequel une catégorie est dessinée. */
export function describeTarget(
  item: IProtocolItem,
  items: readonly IProtocolItem[],
) {
  if (!displayModeUsesSupportTarget(getEffectiveDisplayMode(item))) return {};
  const { supportCategoryId, supportGroupName } = item.graphPreferences ?? {};
  const support = supportCategoryId
    ? items.find(({ id }) => id === supportCategoryId)
    : undefined;
  return {
    ...(support && { targetCategory: support.name }),
    ...(!support && supportGroupName && { targetGroup: supportGroupName }),
  };
}
