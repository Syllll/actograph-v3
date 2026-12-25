/**
 * Rendu du graphe en SVG sous Node, sans navigateur, par le vrai moteur.
 *
 * À importer seulement par `dist-cjs/headless` : jamais depuis l'index du
 * paquet, que le front et le mobile compilent. Un seul rendu à la fois par
 * processus ou fil : le moteur garde un magasin de motifs global.
 */
import { restoreNavigator } from './pre-pixi';
import { Container, Rectangle, Texture, type Application } from 'pixi.js';
import {
  normalizeGraphTimeRange,
  readAnnotations,
  resolveAnnotationsForGraph,
  type IObservation,
} from '@actograph/core';
import { feedGraph } from '../export/feed';
import { buildLegendRows, buildLegendSvg } from '../export/legend';
import { buildFittedLegendSvg } from './fitted-legend';
import { graphRenderOptionsFromMeta } from '../export/render-meta';
import { PixiApp } from '../pixi-app';
import { hydrateProtocolItemsFromStringIfNeeded, parseProtocolItems } from '../utils/protocol.utils';
import { COMBINED_PADDING, combineSvgDocuments, type SvgDocument } from '../utils/svg-document';
import { createFontMeasurer, type FontMeasurer, type HeadlessFonts } from './font-measurer';
import { installHeadlessAdapter } from './install-adapter';

restoreNavigator();

export type { HeadlessFont, HeadlessFonts } from './font-measurer';

export interface HeadlessGraphConfig {
  /** Polices déjà lues, par opentype.js ou équivalent. */
  fonts: HeadlessFonts;
}

export interface HeadlessRenderOptions {
  /** Taille du canevas en px : elle joue le rôle de la fenêtre dans l'interface. */
  width?: number;
  height?: number;
  content?: 'graph' | 'legend' | 'combined';
  /** Absente : la plage enregistrée dans la chronique, comme l'export de l'interface. */
  timeRange?: { start: Date; end: Date };
  /** Absent : le réglage enregistré dans la chronique. */
  annotations?: boolean;
  /**
   * `application` (défaut) : la légende de l'export de l'interface, large de
   * 900 px. `text` : un cadre ajusté aux noms.
   */
  legendWidth?: 'application' | 'text';
}

export interface HeadlessGraph {
  svg: string;
  width: number;
  height: number;
  /** Période dessinée ; `null` si l'image n'a pas d'axe du temps. */
  period: { startMs: number; endMs: number } | null;
  /** Zone du tracé (entre les axes) dans l'image ; absente d'une légende seule. */
  plot?: { x: number; y: number; width: number; height: number };
}

let measurer: FontMeasurer | undefined;

/** À appeler une fois avant le premier rendu. */
export function configureHeadlessGraph({ fonts }: HeadlessGraphConfig): void {
  measurer = createFontMeasurer(fonts);
  installHeadlessAdapter(measurer);
}

export async function renderChronicleToSvg(
  source: IObservation,
  options: HeadlessRenderOptions = {},
): Promise<HeadlessGraph> {
  const fonts = measurer;
  if (!fonts) throw new Error('Headless graph: call configureHeadlessGraph first');
  const { width = 1200, height = 700, content = 'graph' } = options;
  if (!source.protocol) throw new Error('Headless graph: chronicle without protocol');
  // Copie : la lecture du protocole y ajoute `_items`.
  const observation = { ...source, protocol: { ...source.protocol } };
  hydrateProtocolItemsFromStringIfNeeded(observation.protocol);
  const legendRows = content === 'graph' ? [] : buildLegendRows(observation.protocol);
  const drawLegend = () => options.legendWidth === 'text'
    ? buildFittedLegendSvg(legendRows, fonts)
    : buildLegendSvg(legendRows);
  if (content === 'legend') return toResult(drawLegend(), null);

  const meta = (observation as { meta?: Record<string, unknown> | null }).meta;
  const canvas = createCanvas(width, height);
  const engine = new PixiApp({
    application: createApplication(canvas, width, height),
    createPatternTexture: () => new Texture(),
  });
  try {
    await engine.init({ view: canvas });
    const annotations = readAnnotations(meta);
    await feedGraph(
      engine,
      {
        observation,
        renderOptions: graphRenderOptionsFromMeta(meta),
        timeRange: options.timeRange ?? normalizeGraphTimeRange(meta?.graphTimeRange),
        axisStretch: {
          x: meta?.graphXStretch as number | undefined,
          y: meta?.graphYCompact as number | undefined,
        },
      },
      {
        beforeData: () =>
          engine.setAnnotations(
            resolveAnnotationsForGraph(annotations, parseProtocolItems(observation.protocol)),
            { visible: options.annotations ?? annotations.visible },
          ),
      },
    );
    await engine.settleInitialLayoutFit();
    // Le moteur note ses erreurs et garde un dessin partiel : ici, pas d'image.
    const [error] = engine.lastDrawErrors;
    if (error) throw new Error(`Headless graph: ${error.message}`);
    const graph = await engine.exportAsSvg({ timeRange: 'visible' });
    if (!graph) throw new Error('Headless graph: nothing exported');
    const shown = engine.getTimeRange() ?? engine.getDataTimeBounds();
    const period = shown && { startMs: shown.start.getTime(), endMs: shown.end.getTime() };
    const plot = graph.plot ?? undefined;
    if (!legendRows.length) return { ...toResult(graph, period), plot };
    return {
      ...toResult(combineSvgDocuments(graph, drawLegend()), period),
      plot: plot && { ...plot, x: plot.x + COMBINED_PADDING, y: plot.y + COMBINED_PADDING },
    };
  } finally {
    engine.destroy();
  }
}

const toResult = (
  { markup, width, height }: SvgDocument,
  period: HeadlessGraph['period'],
): HeadlessGraph => ({ svg: markup, width, height, period });

/** Ce que le moteur lit d'un canevas : sa taille. Sans pointeur ni fenêtre. */
function createCanvas(width: number, height: number): HTMLCanvasElement {
  const ignore = () => undefined;
  return {
    style: {},
    parentElement: null,
    ownerDocument: { defaultView: null },
    getBoundingClientRect: () => ({
      left: 0, top: 0, right: width, bottom: height, width, height,
    }),
    addEventListener: ignore,
    removeEventListener: ignore,
  } as unknown as HTMLCanvasElement;
}

/** Double de l'`Application` Pixi : une scène et une taille, sans moteur de rendu. */
function createApplication(
  canvas: HTMLCanvasElement,
  width: number,
  height: number,
): Application {
  const ignore = () => undefined;
  const screen = new Rectangle(0, 0, width, height);
  return {
    canvas,
    screen,
    stage: new Container(),
    ticker: { stop: ignore },
    renderer: {
      resize(nextWidth: number, nextHeight: number) {
        screen.width = nextWidth;
        screen.height = nextHeight;
      },
    },
    init: async () => undefined,
    render: ignore,
    destroy: ignore,
  } as unknown as Application;
}
