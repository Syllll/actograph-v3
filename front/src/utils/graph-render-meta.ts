import {
  getObservationTimeZone,
  isEndRequired,
  type TimeDisplayFormatEnum,
} from '@actograph/core';
import {
  normalizeGraphRenderOptions,
  type IGraphRenderOptions,
  type XAxisLabelOrientation,
} from '@actograph/graph/types/graph-render-options';

/**
 * Shared by analysis and independent mini-graph instances, without importing Pixi.
 * Only options stored in the chronicle: screen options (`hideCategoryLabels`)
 * are left to the screen that mounts the graph.
 */
export function graphRenderOptionsFromMeta(meta: Record<string, unknown> | null | undefined): IGraphRenderOptions {
  const { hideCategoryLabels: _screenOption, ...options } = normalizeGraphRenderOptions({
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
    drawOpenStates: isEndRequired(meta),
  });
  return options;
}
