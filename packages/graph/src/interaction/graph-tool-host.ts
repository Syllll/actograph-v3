import {
  BackgroundPatternEnum,
  ProtocolItemActionEnum,
  resolveGraphColor,
  type IReading,
} from '@actograph/core';
import type { GraphContext } from '../engine/GraphContext';
import { normalizeAxisFontSize, type IGraphRenderOptions } from '../types/graph-render-options';
import type { GraphRowExtent } from '../types/row-layout';
import { buildOpenStateEndReading } from '../utils/continuous-segments.utils';
import type { IPlotBounds } from '../utils/crosshair.utils';
import type { PlotHit } from '../utils/plot-hit-test.utils';
import { buildPlotRows } from './plot-rows';
import { computeRowAnchor } from './row-anchor';
import type { GraphToolHost, PlotRow, RowAnchor, SeriesStyle } from './types';

/** Fond du graphe, repris par les calques d'outil qui masquent une partie du tracé. */
export const GRAPH_BACKGROUND_COLOR = 'white';

const DAY_MS = 86_400_000;

/** Ce que l'hôte lit du graphe. */
export interface GraphToolScene {
  /** Vrai si les positions de la scène peuvent être lues, y compris à la fin d'un dessin. */
  isReadable(): boolean;
  buildContext(): GraphContext;
  /** Lignes de l'axe Y, en coordonnées monde. */
  getRowExtents(): readonly GraphRowExtent[];
  /** Caméra : le tracé y est à l'origine, sans échelle propre. */
  getViewport(): { x: number; y: number; scale: { x: number; y: number } };
  /** Échelle de la loupe, sans l'étirement des axes. */
  getZoomScale(): number;
  getCanvasSize(): { width: number; height: number };
  /** Zone du tracé, en pixels écran. */
  getPlotBounds(): IPlotBounds | null;
  /** Période affichée et canevas, en pixels écran. */
  getVisibleBounds(): { minX: number; maxX: number; minY: number; maxY: number } | null;
  getDataTimeBounds(): { start: Date; end: Date } | null;
  /** Abscisse monde d'un instant : linéaire. */
  getPosFromDateTime(date: Date): number;
  hitTestPlotPoint(point: { x: number; y: number }): PlotHit | null;
  getReadings(): IReading[];
  getRenderOptions(): IGraphRenderOptions;
  formatTime(ms: number): string;
}

/** Ce que les outils demandent au graphe. */
export type GraphToolActions = Pick<
  GraphToolHost,
  | 'overlayRoot' | 'requestRender' | 'emit' | 'setCursor' | 'setHoverSuppressed'
  | 'takeGesture' | 'holdGesture' | 'releaseHold' | 'toggleTooltip'
>;

/** Passage du monde à l'écran, relu une seule fois par dessin et par mouvement de la vue. */
interface View {
  x: number;
  y: number;
  scaleX: number;
  scaleY: number;
  /** Abscisse écran de `originMs` et pixels par milliseconde, `null` sans échelle de temps. */
  time: { originMs: number; originX: number; pxPerMs: number } | null;
}

export interface SceneToolHost {
  host: GraphToolHost;
  /** À appeler après chaque dessin de scène, avant de synchroniser les calques. */
  sceneChanged(): void;
}

/** Ce que les outils et leurs calques voient du graphe, en pixels écran. */
export function createGraphToolHost(scene: GraphToolScene, actions: GraphToolActions): SceneToolHost {
  let revision = 0;
  let view: View | null = null;
  let context: GraphContext | null = null;
  /** Lignes déjà demandées, en coordonnées monde, par catégorie puis observable. */
  const anchors = new Map<string, Map<string, RowAnchor | null>>();
  /** Lignes de l'axe Y, en coordonnées monde. */
  let plotRows: PlotRow[] | null = null;

  const readTime = (x: number, scaleX: number): View['time'] => {
    const bounds = scene.getDataTimeBounds();
    if (!bounds) return null;
    const originMs = bounds.start.getTime();
    const origin = scene.getPosFromDateTime(bounds.start);
    // Mesuré sur un jour : une durée courte perdrait en précision.
    const day = scene.getPosFromDateTime(new Date(originMs + DAY_MS)) - origin;
    return { originMs, originX: x + scaleX * origin, pxPerMs: (scaleX * day) / DAY_MS };
  };

  const readView = (): View | null => {
    if (!scene.isReadable()) {
      if (view) revision += 1;
      view = null;
      return null;
    }
    const { x, y, scale } = scene.getViewport();
    if (!view || view.x !== x || view.y !== y || view.scaleX !== scale.x || view.scaleY !== scale.y) {
      revision += 1;
      view = { x, y, scaleX: scale.x, scaleY: scale.y, time: readTime(x, scale.x) };
    }
    return view;
  };

  const getContext = (): GraphContext | null => {
    if (!scene.isReadable()) return null;
    context ??= scene.buildContext();
    return context;
  };

  const worldAnchor = (ctx: GraphContext, categoryId: string, observableName: string): RowAnchor | null => {
    let rows = anchors.get(categoryId);
    if (!rows) anchors.set(categoryId, rows = new Map());
    let anchor = rows.get(observableName);
    if (anchor === undefined) {
      anchor = computeRowAnchor(ctx, scene.getRowExtents(), categoryId, observableName);
      rows.set(observableName, anchor);
    }
    return anchor;
  };

  const msPerPixel = (): number | null => {
    const pxPerMs = readView()?.time?.pxPerMs;
    return pxPerMs && Number.isFinite(1 / pxPerMs) ? Math.abs(1 / pxPerMs) : null;
  };

  const host: GraphToolHost = {
    ...actions,
    getRevision: () => {
      readView();
      return revision;
    },
    getContext,
    getPlotRect: () => {
      const plot = scene.isReadable() ? scene.getPlotBounds() : null;
      return plot && { left: plot.leftX, right: plot.rightX, top: plot.topY, bottom: plot.bottomY };
    },
    getPlotArea: () => {
      const plot = host.getPlotRect();
      const visible = plot && scene.getVisibleBounds();
      if (!plot || !visible) return null;
      const area = {
        left: visible.minX,
        right: visible.maxX,
        top: Math.max(plot.top, visible.minY),
        bottom: Math.min(plot.bottom, visible.maxY),
      };
      return area.right > area.left && area.bottom > area.top ? area : null;
    },
    getCanvasSize: () => scene.getCanvasSize(),
    timeToX: (ms) => {
      const time = Number.isFinite(ms) ? readView()?.time : null;
      return time ? time.originX + (ms - time.originMs) * time.pxPerMs : null;
    },
    xToTime: (x) => {
      const time = readView()?.time;
      // Échelle nulle (chronique sans durée) : une abscisse ne désigne aucun instant.
      if (!time || !Number.isFinite(x) || msPerPixel() === null) return null;
      return time.originMs + (x - time.originX) / time.pxPerMs;
    },
    msPerPixel,
    getRowAnchor: (categoryId, observableName) => {
      const current = readView();
      const ctx = current && getContext();
      const anchor = ctx && worldAnchor(ctx, categoryId, observableName || '');
      if (!current || !anchor) return null;
      const toScreenY = (worldY: number) => current.y + current.scaleY * worldY;
      return {
        ...anchor, y: toScreenY(anchor.y), top: toScreenY(anchor.top), bottom: toScreenY(anchor.bottom),
      };
    },
    getPlotRows: () => {
      const current = readView();
      const ctx = current && getContext();
      if (!current || !ctx) return [];
      plotRows ??= buildPlotRows(ctx, scene.getRowExtents());
      const toScreen = <T extends { top: number; bottom: number }>(extent: T): T => ({
        ...extent, top: current.y + current.scaleY * extent.top, bottom: current.y + current.scaleY * extent.bottom,
      });
      return plotRows.map((row) => toScreen({ ...row, lines: row.lines.map(toScreen) }));
    },
    hitTestPlot: (x, y) => {
      const current = readView();
      return current && scene.hitTestPlotPoint({
        x: (x - current.x) / current.scaleX, y: (y - current.y) / current.scaleY,
      });
    },
    getSeriesColor: (categoryId, observableName) => {
      const ctx = getContext();
      const category = ctx?.getCategoryById(categoryId);
      if (!ctx || !category) return resolveGraphColor(null);
      return resolveGraphColor(observableName
        ? ctx.getObservablePreferences(category, observableName)
        : category.graphPreferences);
    },
    /** Mêmes épaisseurs que `SeriesLayer` et `FriezeLayer`, à l'échelle de l'écran. */
    getSeriesStyle: (categoryId, observableName): SeriesStyle => {
      const ctx = getContext();
      const category = ctx?.getCategoryById(categoryId);
      const prefs = category && ctx?.getObservablePreferences(category, observableName);
      const pattern = prefs?.backgroundPattern ?? category?.graphPreferences?.backgroundPattern;
      const discrete = category?.action === ProtocolItemActionEnum.Discrete;
      return {
        // Un point garde sa forme quand les axes sont étirés, pas l'épaisseur d'un trait.
        width: (prefs?.strokeWidth ?? (discrete ? 4 : 2))
          * (discrete ? scene.getZoomScale() : scene.getViewport().scale.y),
        solid: !pattern || pattern === BackgroundPatternEnum.Solid,
      };
    },
    getOpenStateEndMs: () => {
      const end = buildOpenStateEndReading(scene.getReadings(), scene.getRenderOptions().drawOpenStates);
      return end && new Date(end.dateTime).getTime();
    },
    formatTime: (ms) => scene.formatTime(ms),
    getBackgroundColor: () => GRAPH_BACKGROUND_COLOR,
    getFontSize: () => normalizeAxisFontSize(scene.getRenderOptions().yAxisFontSize),
  };

  return {
    host,
    sceneChanged: () => {
      revision += 1;
      view = null;
      context = null;
      anchors.clear();
      plotRows = null;
    },
  };
}
