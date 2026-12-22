/**
 * @actograph/graph
 *
 * Activity graph component using PixiJS.
 * This package provides a shared graph component for front/ and mobile/.
 */
export { PixiApp } from './pixi-app';
export type { IGraphRenderOptions, XAxisLabelOrientation } from './types/graph-render-options';
export { DEFAULT_GRAPH_RENDER_OPTIONS, normalizeGraphRenderOptions, normalizeAxisFontSize, normalizeXAxisLabelOrientation, hasGraphRenderOptionsChanged, isTimeFormatOnlyChange, } from './types/graph-render-options';
export { computePauseOverlayRects, shouldDrawPauseOverlay, resolveMaskPausesOption, } from './utils/pause-overlay.utils';
export type { PauseOverlayRect, PauseOverlayBounds } from './utils/pause-overlay.utils';
export { getObservableGraphPreferences, parseProtocolItems, hydrateProtocolItemsFromStringIfNeeded, } from './utils/protocol.utils';
export { formatCompact, formatFromDate, millisecondsToParts } from './utils/duration.utils';
export { CHRONOMETER_T0 } from './utils/chronometer.constants';
export { getGraphPausePeriods } from './utils/pause-periods.utils';
export { DEFAULT_GRAPH_COLOR } from './lib/graph-defaults';
export type { IObservation, IProtocol, IProtocolItem, IReading, IGraphPreferences, IPeriod, } from '@actograph/core';
export { ObservationModeEnum, ReadingTypeEnum, BackgroundPatternEnum, DisplayModeEnum, ProtocolItemActionEnum, ProtocolItemTypeEnum, TimeDisplayFormatEnum, } from '@actograph/core';
export type { DrawError } from './engine/types';
export { AxisLabelOverlay } from './layers/AxisLabelOverlay';
export type { AxisLabelDescriptor, AxisLabelKind } from './layers/AxisLabelOverlay';
export { createSvgDocument, combineSvgDocuments, escapeXml } from './utils/svg-document';
export type { SvgDocument } from './utils/svg-document';
export type { GraphImageExportOptions, GraphSvgExportOptions, GraphExportTimeRangeMode, } from './engine/ExportPipeline';
export type { GraphTimeRangeInput } from './utils/time-range.utils';
export { clampTimeRangeToData } from './utils/time-range.utils';
export { computeCalendarTicks, formatCalendarTickLabel, resolveAxisOriginMs, startOfCivilDayMs, } from './utils/calendar-ticks.utils';
export type { CalendarTick, CalendarTickUnit } from './utils/calendar-ticks.utils';
export { hitTestPlot } from './utils/plot-hit-test.utils';
export type { PlotHit, PlotHitRange, PlotHitContext } from './utils/plot-hit-test.utils';
export { PlotClickTracker, PLOT_CLICK_MAX_MOVE_PX } from './utils/plot-click.utils';
//# sourceMappingURL=index.d.ts.map