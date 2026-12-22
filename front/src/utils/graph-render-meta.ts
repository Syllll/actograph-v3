import {
  DEFAULT_GRAPH_FRIEZE_HEIGHT,
  DEFAULT_GRAPH_FRIEZE_LABELS,
  getObservationProfile,
  getObservationTimeZone,
  getProfileDefaults,
  normalizeReadingBounds,
  type GraphFriezeLabelMode,
  type TimeDisplayFormatEnum,
} from '@actograph/core';
import {
  normalizeGraphRenderOptions,
  type IGraphRenderOptions,
  type XAxisLabelOrientation,
} from '@actograph/graph/types/graph-render-options';

/** Shared by analysis and independent mini-graph instances, without importing Pixi. */
export function graphRenderOptionsFromMeta(meta: Record<string, unknown> | null | undefined): IGraphRenderOptions {
  return normalizeGraphRenderOptions({
    timeDisplayFormat: meta?.timeDisplayFormat as TimeDisplayFormatEnum,
    timeZone: getObservationTimeZone(meta),
    xAxisFontSize: meta?.graphXAxisFontSize as number,
    yAxisFontSize: meta?.graphYAxisFontSize as number,
    xAxisLabelOrientation: meta?.graphXAxisLabelOrientation as XAxisLabelOrientation,
    graphAxisUnit: meta?.graphAxisUnit as IGraphRenderOptions['graphAxisUnit'],
    graphAxisOrigin: meta?.graphAxisOrigin as string | null,
    graphFriezeHeight: meta?.graphFriezeHeight as number,
    graphFriezeLabels: meta?.graphFriezeLabels as IGraphRenderOptions['graphFriezeLabels'],
    categoryGroups: meta?.categoryGroups as IGraphRenderOptions['categoryGroups'],
    readingBounds: normalizeReadingBounds(meta),
  });
}

/**
 * Valeurs des frises rétablies par « Réinitialiser les axes » : celles du
 * profil de la chronique s'il en a un, sinon les valeurs générales.
 */
export function friezeAxisDefaultsFromMeta(meta: Record<string, unknown> | null | undefined): {
  graphFriezeHeight: number;
  graphFriezeLabels: GraphFriezeLabelMode;
} {
  const profile = getProfileDefaults(getObservationProfile(meta));
  return {
    graphFriezeHeight: profile?.observationMeta.graphFriezeHeight ?? DEFAULT_GRAPH_FRIEZE_HEIGHT,
    graphFriezeLabels: profile?.observationMeta.graphFriezeLabels ?? DEFAULT_GRAPH_FRIEZE_LABELS,
  };
}
