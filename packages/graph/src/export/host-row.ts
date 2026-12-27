/**
 * Une chronique dessinée par le vrai moteur, sans canevas, pour prendre place
 * dans une image qui en réunit plusieurs (graphe d'un projet). Le rendu est
 * celui de son propre graphe ; seuls l'échelle de temps et l'alignement
 * viennent de l'hôte.
 */
import { Texture, type Application } from 'pixi.js';
import { readAnnotations, resolveAnnotationsForGraph, type IObservation } from '@actograph/core';
import { PixiApp, type GraphHostFrame, type GraphHostRow } from '../pixi-app';
import { YAxis } from '../pixi-app/axis/y-axis';
import { parseProtocolItems } from '../utils/protocol.utils';
import { svgBody } from '../utils/svg-document';
import { feedGraph } from './feed';
import { createOffscreenApplication, createOffscreenCanvas } from './offscreen-application';
import { graphRenderOptionsFromMeta } from './render-meta';

type Meta = Record<string, unknown> | null | undefined;
const metaOf = (observation: IObservation) => (observation as { meta?: Meta }).meta;
const compaction = (meta: Meta) => meta?.graphYCompact as number | undefined;

export interface HostRowSize {
  /** Place de ses noms de lignes : abscisse de son axe vertical. */
  left: number;
  /** Ordonnée du bas de son tracé. */
  bottom: number;
}

/** Largeur d'écran qui laisse aux noms toute la place utile : la même mesure sur tous les écrans. */
const MEASURE_WIDTH = 900;

/** Place nécessaire, sans les relevés et sans dessin. */
export function measureHostRow(observation: IObservation): HostRowSize {
  const meta = metaOf(observation);
  const options = graphRenderOptionsFromMeta(meta);
  const axis = new YAxis({ screen: { width: MEASURE_WIDTH } } as unknown as Application);
  try {
    const y = clampStretch(compaction(meta));
    axis.setFontSize(options.yAxisFontSize);
    axis.setLayoutOptions({
      friezeHeight: options.graphFriezeHeight,
      categoryGroups: options.categoryGroups,
      friezeLabels: options.graphFriezeLabels,
    });
    axis.setAxisStretch({ x: 1, y });
    axis.setData(observation);
    return { left: axis.getAxisStartX(), bottom: axis.getAxisStartY() * y };
  } finally {
    axis.destroy({ children: true });
  }
}

/** Mêmes bornes que `PixiApp.setAxisStretch`. */
function clampStretch(value: number | undefined): number {
  return typeof value === 'number' && Number.isFinite(value) ? Math.max(0.25, Math.min(4, value)) : 1;
}

export class HostRow {
  private readonly canvas = createOffscreenCanvas(600, 400);
  private readonly engine = new PixiApp({
    application: createOffscreenApplication(this.canvas, 600, 400),
    createPatternTexture: () => new Texture(),
  });
  private ready: Promise<void> | null = null;

  /**
   * Un appel à la fois. `prefix` rend uniques les identifiants SVG de cette
   * chronique dans l'image. `null` s'il n'y a rien à dessiner.
   */
  async draw(
    observation: IObservation,
    frame: GraphHostFrame,
    prefix: string,
  ): Promise<GraphHostRow | null> {
    this.ready ??= this.engine.init({ view: this.canvas, interactive: false });
    await this.ready;
    const meta = metaOf(observation);
    const annotations = readAnnotations(meta);
    this.engine.setHostFrame(frame);
    await feedGraph(
      this.engine,
      {
        observation,
        renderOptions: graphRenderOptionsFromMeta(meta),
        timeRange: null,
        axisStretch: { x: 1, y: compaction(meta) },
      },
      {
        draw: false,
        beforeData: () =>
          this.engine.setAnnotations(
            resolveAnnotationsForGraph(annotations, parseProtocolItems(observation.protocol!)),
            { visible: annotations.visible },
          ),
      },
    );
    const row = await this.engine.exportHostRow();
    return row && { ...row, body: svgBody(row.body, prefix) };
  }

  destroy(): void {
    this.engine.destroy();
  }
}
