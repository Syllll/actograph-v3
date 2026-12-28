/**
 * Une chronique dessinée par le vrai moteur, sans canevas, pour prendre place
 * dans une image qui en réunit plusieurs (graphe d'un projet). Le rendu est
 * celui de son propre graphe ; seuls l'échelle de temps et l'alignement
 * viennent de l'hôte.
 */
import { Texture, type Application } from 'pixi.js';
import {
  readAnnotations,
  resolveAnnotationsForGraph,
  type IObservation,
  type ResolvedAnnotation,
} from '@actograph/core';
import { annotationsBottom } from '../annotations/annotation-extent';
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
  /** Ordonnée du bas de son tracé, ou des annotations posées dessous. */
  bottom: number;
}

/** Annotations dessinées. Une bulle se rapproche de sa pointe comme les lignes entre elles. */
function drawnAnnotations(observation: IObservation, scale: number): ResolvedAnnotation[] {
  const annotations = readAnnotations(metaOf(observation));
  if (!annotations.visible || !annotations.items.length) return [];
  return resolveAnnotationsForGraph(annotations, parseProtocolItems(observation.protocol!)).map((item) =>
    (scale === 1 ? item : { ...item, offset: { ...item.offset, dy: item.offset.dy * scale } }));
}

/** Largeur d'écran qui laisse aux noms toute la place utile : la même mesure sur tous les écrans. */
const MEASURE_WIDTH = 900;

/**
 * Place nécessaire, sans les relevés et sans dessin. `scale` : hauteur voulue par
 * l'hôte, de 0,3 à 1 (1 : la chronique telle qu'elle est dans son propre graphe).
 */
export function measureHostRow(observation: IObservation, scale = 1): HostRowSize {
  const meta = metaOf(observation);
  const options = graphRenderOptionsFromMeta(meta);
  const axis = new YAxis({ screen: { width: MEASURE_WIDTH } } as unknown as Application);
  try {
    const y = clampStretch(compaction(meta)) * scale;
    axis.setHostScale(scale);
    axis.setFontSize(options.yAxisFontSize);
    axis.setLayoutOptions({
      friezeHeight: options.graphFriezeHeight,
      categoryGroups: options.categoryGroups,
      friezeLabels: options.graphFriezeLabels,
    });
    axis.setAxisStretch({ x: 1, y });
    axis.setData(observation);
    const items = drawnAnnotations(observation, scale);
    return {
      left: axis.getAxisStartX(),
      bottom: Math.max(axis.getAxisStartY() * y, annotationsBottom(items, axis, y, options.yAxisFontSize)),
    };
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
    /** Hauteur voulue par l'hôte, de 0,3 à 1. */
    scale = 1,
  ): Promise<GraphHostRow | null> {
    this.ready ??= this.engine.init({ view: this.canvas, interactive: false });
    await this.ready;
    const meta = metaOf(observation);
    this.engine.setHostFrame(frame, scale);
    await feedGraph(
      this.engine,
      {
        observation,
        renderOptions: graphRenderOptionsFromMeta(meta),
        timeRange: null,
        // Toujours donné : le moteur sert à toutes les chroniques.
        axisStretch: { x: 1, y: clampStretch(compaction(meta)) * scale },
      },
      {
        draw: false,
        beforeData: () =>
          this.engine.setAnnotations(drawnAnnotations(observation, scale), { visible: true }),
      },
    );
    const row = await this.engine.exportHostRow();
    return row && { ...row, body: svgBody(row.body, prefix) };
  }

  destroy(): void {
    this.engine.destroy();
  }
}
