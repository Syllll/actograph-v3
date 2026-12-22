/**
 * @actograph/graph
 *
 * Activity graph component using PixiJS.
 * This package provides a shared graph component for front/ and mobile/.
 */
// Classe PixiApp principale
export { PixiApp } from './pixi-app';
export { DEFAULT_GRAPH_RENDER_OPTIONS, normalizeGraphRenderOptions, normalizeAxisFontSize, normalizeXAxisLabelOrientation, hasGraphRenderOptionsChanged, isTimeFormatOnlyChange, } from './types/graph-render-options';
export { computePauseOverlayRects, shouldDrawPauseOverlay, resolveMaskPausesOption, } from './utils/pause-overlay.utils';
// Utilitaires
export { getObservableGraphPreferences, parseProtocolItems, hydrateProtocolItemsFromStringIfNeeded, } from './utils/protocol.utils';
export { formatCompact, formatFromDate, millisecondsToParts } from './utils/duration.utils';
export { CHRONOMETER_T0 } from './utils/chronometer.constants';
export { getGraphPausePeriods } from './utils/pause-periods.utils';
export { DEFAULT_GRAPH_COLOR } from './lib/graph-defaults';
export { ObservationModeEnum, ReadingTypeEnum, BackgroundPatternEnum, DisplayModeEnum, ProtocolItemActionEnum, ProtocolItemTypeEnum, TimeDisplayFormatEnum, } from '@actograph/core';
export { AxisLabelOverlay } from './layers/AxisLabelOverlay';
export { createSvgDocument, combineSvgDocuments, escapeXml } from './utils/svg-document';
export { clampTimeRangeToData } from './utils/time-range.utils';
export { computeCalendarTicks, formatCalendarTickLabel, resolveAxisOriginMs, startOfCivilDayMs, } from './utils/calendar-ticks.utils';
// Interaction avec le tracé (événement `plotClick` de PixiApp)
export { hitTestPlot } from './utils/plot-hit-test.utils';
export { PlotClickTracker, PLOT_CLICK_MAX_MOVE_PX } from './utils/plot-click.utils';
//# sourceMappingURL=index.js.map