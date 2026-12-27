/**
 * Mise en données du moteur, dans l'ordre qu'il attend. Partagé par l'écran
 * d'analyse et le rendu sans navigateur. Le moteur n'est importé que comme
 * type : ce fichier ne charge pas Pixi.
 */
import type { IObservation, IReading } from '@actograph/core';
import type { PixiApp } from '../pixi-app';
import type { IGraphRenderOptions } from '../types/graph-render-options';
import type { GraphTimeRangeInput } from '../utils/time-range.utils';

export type GraphFeedEngine = Pick<
  PixiApp,
  'setGraphRenderOptions' | 'setTimeRange' | 'setData' | 'setAxisStretch' | 'draw'
>;

export interface GraphFeed {
  observation: IObservation;
  renderOptions: IGraphRenderOptions;
  /** `null` : toute la chronique. */
  timeRange: GraphTimeRangeInput | null;
  axisStretch: { x?: number; y?: number };
}

export interface GraphFeedHooks {
  /** Faux : une demande plus récente a pris le relais, on s'arrête là. */
  isCurrent?: () => boolean;
  /** Juste avant `setData` : ce qui dépend des relevés arrive avec le même dessin. */
  beforeData?: () => void;
  afterData?: () => void;
  /** Faux : l'appelant dessine lui-même, une fois tout en place. */
  draw?: boolean;
}

/** L'API peut rendre `dateTime` en texte ; le moteur attend des dates. */
export function normalizeReadingsForGraph(readings: readonly IReading[]): IReading[] {
  return readings.map((reading) => ({
    ...reading,
    dateTime:
      reading.dateTime instanceof Date ? reading.dateTime : new Date(reading.dateTime),
  }));
}

export async function feedGraph(
  engine: GraphFeedEngine,
  { observation, renderOptions, timeRange, axisStretch }: GraphFeed,
  { isCurrent = () => true, beforeData, afterData, draw = true }: GraphFeedHooks = {},
): Promise<void> {
  const readings = normalizeReadingsForGraph(observation.readings ?? []);
  engine.setGraphRenderOptions(renderOptions, { redraw: false });
  if (!isCurrent()) return;

  // Plage visible appliquée avant setData : le moteur la borne aux données.
  void engine.setTimeRange(timeRange, { redraw: false });

  beforeData?.();
  engine.setData({ ...observation, readings });
  if (!isCurrent()) return;
  afterData?.();

  // Étirement appliqué sans draw : le dessin suit.
  await engine.setAxisStretch(axisStretch, { redraw: false });
  if (!isCurrent() || !draw) return;

  await engine.draw();
}
