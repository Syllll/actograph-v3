/** Faux hôte des outils du graphe : 10 ms par pixel, tracé de (100, 50) à (500, 350). */
import { Container } from 'pixi.js';
import { DisplayModeEnum, type ResolvedAnnotation } from '@actograph/core';
import type { GraphToolHost, PlotRow, RowAnchor } from '../interaction/types';

export const ROWS: Record<string, RowAnchor> = {
  'cat:On': { y: 100, top: 80, bottom: 140, displayMode: DisplayModeEnum.Normal },
  'cat:Off': { y: 130, top: 80, bottom: 140, displayMode: DisplayModeEnum.Normal },
  cat: { y: 110, top: 80, bottom: 140, displayMode: DisplayModeEnum.Normal },
};

/** Lignes de l'axe Y : la seule catégorie affichée, et ses deux observables. */
export const PLOT_ROWS: PlotRow[] = [{
  categoryId: 'cat', top: 80, bottom: 140,
  lines: [{ observableName: 'On', top: 80, bottom: 115 }, { observableName: 'Off', top: 115, bottom: 140 }],
}];

/** Sans `getRevision`, chaque lecture est une vue nouvelle : rien n'est jugé inchangé d'avance. */
export function fakeHost(overrides: Partial<GraphToolHost> = {}) {
  let revision = 0;
  const host = {
    overlayRoot: new Container(),
    getRevision: () => (revision += 1),
    getContext: () => null,
    getPlotRect: () => ({ left: 100, right: 500, top: 50, bottom: 350 }),
    getPlotArea: () => ({ left: 100, right: 500, top: 50, bottom: 350 }),
    getCanvasSize: () => ({ width: 500, height: 350 }),
    timeToX: (ms: number) => 100 + ms / 10,
    xToTime: (x: number) => (x - 100) * 10,
    msPerPixel: () => 10,
    getRowAnchor: jest.fn((categoryId: string, name?: string | null) =>
      ROWS[name ? `${categoryId}:${name}` : categoryId] ?? null),
    hitTestPlot: jest.fn((x: number, y: number) =>
      Math.abs(y - 100) <= 15
        ? { categoryId: 'cat', continuous: true, observableName: 'On', timeMs: (x - 100) * 10, range: null }
        : null),
    getPlotRows: (): PlotRow[] => PLOT_ROWS,
    getSeriesColor: () => '#000000',
    getSeriesStyle: () => ({ width: 2, solid: true }),
    getOpenStateEndMs: (): number | null => null,
    formatTime: (ms: number) => `${ms} ms`,
    getBackgroundColor: () => '#ffffff',
    getFontSize: () => 10,
    requestRender: jest.fn(),
    emit: jest.fn(),
    setCursor: jest.fn(),
    setHoverSuppressed: jest.fn(),
    takeGesture: jest.fn(() => true),
    holdGesture: jest.fn(),
    releaseHold: jest.fn(),
    toggleTooltip: jest.fn(() => false),
  };
  return Object.assign(host, overrides);
}

export function note(extra: Partial<ResolvedAnnotation> = {}): ResolvedAnnotation {
  return {
    id: 'n', kind: 'note', atMs: 1000, categoryId: 'cat', observableName: 'On',
    text: 'Bonjour', show: 'always', offset: { dx: 80, dy: 60 }, shape: 'frame', color: 'yellow', ...extra,
  };
}

export function zone(extra: Partial<ResolvedAnnotation> = {}): ResolvedAnnotation {
  return {
    id: 'z', kind: 'zone', atMs: 1500, toMs: 2500, text: 'Pause', show: 'always',
    offset: { dx: 0, dy: 0 }, shape: 'band', color: 'yellow', ...extra,
  };
}
