/**
 * Branchement de l'outil Ajuster sur le moteur du graphe : cibles et
 * accrochage donnés au moteur, gestes et nombre de points désactivés reçus de
 * lui.
 */
import { effectScope, watch } from 'vue';
import { isDateOnlyInstant, snapAdjustTime, type AdjustMark, type AdjustModel } from '@actograph/core';
import type { AdjustDensityEvent, AdjustDropEvent, AdjustTapEvent, PixiApp } from '@actograph/graph';
import type { RangeTimeKind } from 'src/pages/userspace/observation/_components/readings-side/range-time-text';
import { exposeE2eHook } from './e2e-hooks';

/** Portée de l'aimant des relevés des autres catégories. */
const MAGNET_PX = 6;

/** Instant accroché : jour, pas rond ou relevé d'une autre catégorie que `categoryId`. */
export type AdjustSnap = (
  ms: number,
  bounds: { msPerPixel: number; min: number; max: number; fromMs?: number },
  categoryId: string,
  marks: readonly AdjustMark[],
) => number;

export function createAdjustSnap(
  timeOptions: () => { timeKind: RangeTimeKind; timeZone: string; durationOrigin: Date | null },
): AdjustSnap {
  return (ms, bounds, categoryId, marks) => {
    const { timeKind, timeZone, durationOrigin } = timeOptions();
    // « Date » n'est parfois qu'un affichage : un relevé pris à une heure
    // réelle garde une heure, au lieu d'être ramené à midi.
    const reference = bounds.fromMs === undefined ? marks.map((mark) => mark.atMs) : [bounds.fromMs];
    return snapAdjustTime(ms, {
      ...bounds,
      dateOnly: timeKind === 'date' && reference.every((at) => isDateOnlyInstant(at, timeZone)),
      magnets: marks.filter((mark) => mark.categoryId !== categoryId).map((mark) => mark.atMs),
      magnetPx: MAGNET_PX,
      timeZone,
      ...(durationOrigin ? { originMs: durationOrigin.getTime() } : {}),
    });
  };
}

export interface AdjustEngineOptions {
  /** L'outil Ajuster est en service. */
  isActive: () => boolean;
  currentModel: () => AdjustModel;
  snap: AdjustSnap;
  formatTime: (ms: number) => string;
  /** Exécute une fonction juste avant chaque redessin complet (`useGraph`). */
  onBeforeRedraw: (prepare: () => void) => () => void;
  /** Écrit ce qu'un glisser a changé ; faux si rien n'est écrit. */
  onDrop: (drop: AdjustDropEvent) => Promise<boolean>;
  onTap: (event: AdjustTapEvent) => void;
  onDisabledCount: (count: number) => void;
}

/** Branche un graphe prêt ; rend la fonction de débranchement. */
export function bindAdjustEngine(pixiApp: PixiApp, options: AdjustEngineOptions): () => void {
  let marks: readonly AdjustMark[] = [];
  /** Dernières cibles données : les redonner annulerait un geste en cours. */
  let pushed: string | null = null;
  const push = () => {
    const model = options.isActive() ? options.currentModel() : null;
    const targets = model && { marks: model.marks, segments: model.segments, categories: model.categories };
    const signature = JSON.stringify(targets);
    if (signature === pushed) return;
    pushed = signature;
    marks = targets?.marks ?? [];
    pixiApp.setAdjustTargets(targets);
  };

  pixiApp.setAdjustOptions({
    snapTime: (ms, { categoryId, ...bounds }) => options.snap(ms, bounds, categoryId, marks),
    formatTime: options.formatTime,
  });

  const onDrop = async (drop: AdjustDropEvent) => {
    let written = false;
    try {
      written = await options.onDrop(drop);
    } finally {
      // Écrit : l'aperçu part avec le redessin des relevés.
      if (!written) pixiApp.clearAdjustPreview();
    }
  };
  const onTap = (event: AdjustTapEvent) => options.onTap(event);
  const onDensity = ({ disabledCount }: AdjustDensityEvent) => options.onDisabledCount(disabledCount);
  pixiApp.events.on('adjustDrop', onDrop);
  pixiApp.events.on('adjustTap', onTap);
  pixiApp.events.on('adjustDensity', onDensity);
  const removeHook = exposeE2eHook('__ACTOGRAPH_ADJUST_TARGETS__', () => pixiApp.getAdjustScreenTargets());

  const scope = effectScope(true);
  // Les relevés et le protocole qui changent passent par le redessin.
  scope.run(() => watch(options.isActive, push, { immediate: true }));
  const stopRedraw = options.onBeforeRedraw(push);

  return () => {
    scope.stop();
    stopRedraw();
    pixiApp.events.off('adjustDrop', onDrop);
    pixiApp.events.off('adjustTap', onTap);
    pixiApp.events.off('adjustDensity', onDensity);
    removeHook();
    options.onDisabledCount(0);
  };
}
