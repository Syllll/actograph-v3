/**
 * @actograph/graph
 *
 * Activity graph component using PixiJS.
 * This package provides a shared graph component for front/ and mobile/.
 */

// Classe PixiApp principale
export { PixiApp } from './pixi-app';

// Une chronique dans une image qui en réunit plusieurs (graphe d'un projet)
export { HostRow, measureHostRow } from './export/host-row';
export type { HostRowSize } from './export/host-row';
export type { GraphHostFrame, GraphHostRow, GraphTimeFit } from './pixi-app';

// Options de rendu graphe (niveau session, pas par catégorie)
export type { IGraphRenderOptions, XAxisLabelOrientation } from './types/graph-render-options';
export {
  DEFAULT_GRAPH_RENDER_OPTIONS,
  normalizeGraphRenderOptions,
  normalizeAxisFontSize,
  normalizeXAxisLabelOrientation,
  hasGraphRenderOptionsChanged,
  isTimeFormatOnlyChange,
} from './types/graph-render-options';
export {
  computePauseOverlayRects,
  shouldDrawPauseOverlay,
  resolveMaskPausesOption,
} from './utils/pause-overlay.utils';
export type { PauseOverlayRect, PauseOverlayBounds } from './utils/pause-overlay.utils';

// Utilitaires
export {
  getObservableGraphPreferences,
  parseProtocolItems,
  hydrateProtocolItemsFromStringIfNeeded,
} from './utils/protocol.utils';
export { formatCompact, formatFromDate, millisecondsToParts } from './utils/duration.utils';
export { CHRONOMETER_T0 } from './utils/chronometer.constants';
export { getGraphPausePeriods, getGraphSessionGaps } from './utils/pause-periods.utils';
export { DEFAULT_GRAPH_COLOR } from './lib/graph-defaults';

// Réexporter les types de @actograph/core pour commodité
export type {
  IObservation,
  IProtocol,
  IProtocolItem,
  IReading,
  IGraphPreferences,
  IPeriod,
} from '@actograph/core';

export {
  ObservationModeEnum,
  ReadingTypeEnum,
  BackgroundPatternEnum,
  DisplayModeEnum,
  ProtocolItemActionEnum,
  ProtocolItemTypeEnum,
  TimeDisplayFormatEnum,
} from '@actograph/core';

export type { DrawError } from './engine/types';
export { AxisLabelOverlay } from './layers/AxisLabelOverlay';
export type { AxisLabelDescriptor, AxisLabelKind } from './layers/AxisLabelOverlay';
export { createSvgDocument, combineSvgDocuments, escapeXml } from './utils/svg-document';
export type { SvgDocument } from './utils/svg-document';

export type {
  GraphImageExportOptions,
  GraphSvgExportOptions,
  GraphExportTimeRangeMode,
} from './engine/ExportPipeline';
export type { GraphTimeRangeInput } from './utils/time-range.utils';
export { clampTimeRangeToData } from './utils/time-range.utils';
export {
  computeCalendarTicks,
  formatCalendarTickLabel,
  resolveAxisOriginMs,
  startOfCivilDayMs,
} from './utils/calendar-ticks.utils';
export type { CalendarTick, CalendarTickUnit } from './utils/calendar-ticks.utils';

// Test de position sur le tracé (`PixiApp.hitTestAtClient`, `PixiApp.hitTestEventAt`)
export { hitTestPlot } from './utils/plot-hit-test.utils';
export type { PlotHit, PlotHitRange, PlotHitContext } from './utils/plot-hit-test.utils';
export type { VerticalLineHit } from './utils/vertical-line.utils';
export type { VerticalAlign } from './utils/viewport.utils';

// Disposition des lignes en pixels écran (`PixiApp.getRowLayout()`, événement `layout`)
export type { GraphRowLayout, GraphRowExtent } from './types/row-layout';

// Outils du graphe : Consulter, Ajuster, Annoter.
export type {
  GraphToolId,
  AnnotationToolKind,
  AnnotationToolOptions,
  AdjustTargets,
  AdjustOptions,
  AdjustScreenTarget,
  AdjustTapEvent,
  AdjustDropEvent,
  AdjustDensityEvent,
  AnnotationTapEvent,
  AnnotationCreateEvent,
  AnnotationChangeEvent,
} from './interaction/types';
export { DENSE_ZOOM_FACTOR } from './interaction/constants';
