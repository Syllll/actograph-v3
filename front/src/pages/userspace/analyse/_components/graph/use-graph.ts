import { onMounted, onUnmounted, shallowReactive, watch } from 'vue';
import { PixiApp } from '@actograph/graph';
import type { IGraphRenderOptions } from '@actograph/graph';
import { DEFAULT_GRAPH_RENDER_OPTIONS, TimeDisplayFormatEnum } from '@actograph/graph';
import { useObservation } from 'src/composables/use-observation';
import { useAppResume } from 'src/composables/use-app-resume';
import { isElementVisible } from 'src/utils/dom.utils';
import { graphRenderOptionsFromMeta } from 'src/utils/graph-render-meta';
import { getObservationTimeZone } from '@actograph/core';
import { shouldCommitGraphInit } from 'src/utils/graph-init-ownership';
import type { TimeBoundsMs } from 'src/utils/graph-time-range';
import { IObservation, IReading } from '@services/observations/interface';
import type { IObservation as ICoreObservation, IReading as ICoreReading } from '@actograph/core';

/** API may deserialize dateTime as string; normalize before graph helpers. */
function normalizeReadingsForGraph(readings: IReading[]): ICoreReading[] {
  return readings.map((reading) => ({
    ...reading,
    dateTime:
      reading.dateTime instanceof Date ? reading.dateTime : new Date(reading.dateTime),
  }));
}

/**
 * État partagé du graphique.
 * Permet de conserver une référence à l'instance PixiApp entre les différents
 * composants qui utilisent le composable useGraph.
 */
// shallowReactive : garder le type nominal PixiApp (reactive() applique UnwrapNestedRefs
// et vue-tsc voit alors un simple objet de méthodes publiques, plus assignable à PixiApp).
const sharedState = shallowReactive({
  pixiApp: null as PixiApp | null,
  // true tant que PixiJS n'a pas fini son init() + premier rendu.
  // Sert à afficher un overlay pour masquer le buffer GPU noir.
  loading: false,
  // true une fois que init() a abouti (renderer + axes/dataArea créés).
  // Garde pour éviter les setData()/draw() avant que PixiApp soit prêt.
  ready: false,
  graphRenderOptions: {
    ...DEFAULT_GRAPH_RENDER_OPTIONS,
  } as IGraphRenderOptions,
  // Miroir réactif de PixiApp.axisStretch, pour piloter les sliders du menu
  // de réglages d'échelle (graph/Index.vue). PixiApp reste la source de
  // vérité pour le rendu ; ceci n'est utile qu'à l'affichage des sliders.
  axisStretch: { x: 1, y: 1 },
  /**
   * Plage de temps visible demandée (null = toute la chronique). Persistée
   * par chronique dans observation.meta.graphTimeRange par graph/Index.vue.
   * Le mini-graphe ne passe pas par ce composable et ne l'applique donc pas.
   */
  timeRange: null as TimeBoundsMs | null,
  /** Plage effective, bornée aux données par le moteur. */
  effectiveTimeRange: null as TimeBoundsMs | null,
  /** Bornes de données de la chronique affichée (pour la réglette). */
  dataTimeBounds: null as TimeBoundsMs | null,
});

function toBoundsMs(range: { start: Date; end: Date } | null): TimeBoundsMs | null {
  return range ? { startMs: range.start.getTime(), endMs: range.end.getTime() } : null;
}

function toRangeInput(range: TimeBoundsMs | null): { start: number; end: number } | null {
  return range ? { start: range.startMs, end: range.endMs } : null;
}

function sameBounds(a: TimeBoundsMs | null, b: TimeBoundsMs | null): boolean {
  return a === b || (!!a && !!b && a.startMs === b.startMs && a.endMs === b.endMs);
}

function syncTimeRangeState(pixiApp: PixiApp): void {
  const dataBounds = toBoundsMs(pixiApp.getDataTimeBounds());
  if (!sameBounds(dataBounds, sharedState.dataTimeBounds)) sharedState.dataTimeBounds = dataBounds;
  const effective = toBoundsMs(pixiApp.getTimeRange());
  if (!sameBounds(effective, sharedState.effectiveTimeRange)) sharedState.effectiveTimeRange = effective;
}

/** Debounce partagé : Index (watches) et drawer coalescent ensemble. */
let scheduledRedrawId: ReturnType<typeof setTimeout> | null = null;
/** Debounce du draw après resize canvas (present immédiat, rebuild 50 ms plus tard). */
let scheduledResizeDrawId: ReturnType<typeof setTimeout> | null = null;
/** Invalide un setData/draw dépassé si un redraw plus récent a démarré. */
let redrawGeneration = 0;
/**
 * Compteur de suppression : pendant un edit de préférence visuelle optimiste,
 * l'assignation de currentProtocol ne doit pas enchaîner un full setData via
 * le watch (sinon flicker + double travail avec redrawCategory/Observable).
 */
let scheduledRedrawSuppressionCount = 0;

/** Appelés juste avant `setData` : ce qui dépend des relevés arrive avec le même dessin. */
const beforeRedraw = new Set<() => void>();

const clearScheduledRedraw = (): void => {
  if (scheduledRedrawId !== null) {
    clearTimeout(scheduledRedrawId);
    scheduledRedrawId = null;
  }
  if (scheduledResizeDrawId !== null) {
    clearTimeout(scheduledResizeDrawId);
    scheduledResizeDrawId = null;
  }
};

/**
 * Composable Vue pour gérer le graphique d'activité avec PixiJS.
 *
 * Contrat de redraw :
 * - Full (setData + draw) : chargement obs, relevés, protocole structurel, rollback
 * - Resize canvas (draw seul) : splitter / fenêtre ; present immédiat dans PixiApp
 * - Partiel (setProtocol + redrawCategory/Observable) : prefs visuelles optimistes,
 *   enveloppées dans runWithoutScheduledRedraw pour ne pas déclencher le watch
 *
 * @param options - Options d'initialisation du graphique
 * @param options.init - Configuration d'initialisation
 * @param options.init.canvasRef - Référence Vue au canvas HTML qui sera utilisé par PixiJS
 */
/**
 * Moteur prêt à recevoir des réglages : initialisé, pas seulement créé. Un
 * écran qui en remplace un autre crée son moteur pendant que l'ancien, prêt,
 * n'est pas encore démonté.
 */
function readyPixiApp(): PixiApp | null {
  const pixiApp = sharedState.pixiApp;
  return sharedState.ready && pixiApp && pixiApp.isEngineReady() ? pixiApp : null;
}

export const useGraph = (options?: {
  init?: {
    canvasRef: any;
  };
}) => {
  const observation = useObservation();

  /**
   * Chemin unique de rendu cohérent : lit obs + protocole + relevés courants,
   * puis setData + draw. Ne pas appeler setProtocol/draw seuls pour un sync
   * structurel : dataArea ne reconstruit readingsPerCategory que dans setData.
   */
  const redrawFromObservation = async (pixiApp: PixiApp): Promise<void> => {
    // Pendant `_loadObservation`, relevés puis protocole sont hydratés alors que
    // `currentObservation` est encore null ; un rendu partiel serait incohérent.
    if (observation.sharedState.loading) return;

    const obs = observation.sharedState.currentObservation as IObservation;
    if (!obs) return;

    const readings = observation.readings?.sharedState?.currentReadings ?? [];
    const protocol = observation.protocol?.sharedState?.currentProtocol ?? null;
    if (!protocol) return;

    // Tout redraw immédiat (resize, requestRedraw, callback debounce) annule
    // un éventuel timer concurrent pour éviter un second full redraw 50 ms plus tard.
    clearScheduledRedraw();

    const generation = ++redrawGeneration;

    try {
      await pixiApp.waitForIdle();
      if (generation !== redrawGeneration || sharedState.pixiApp !== pixiApp) return;

      const normalizedReadings = normalizeReadingsForGraph(readings as IReading[]);
      pixiApp.setGraphRenderOptions({
        ...sharedState.graphRenderOptions,
        ...graphRenderOptionsFromMeta(obs.meta),
        timeZone: getObservationTimeZone(obs.meta),
      }, { redraw: false });
      if (generation !== redrawGeneration || sharedState.pixiApp !== pixiApp) return;

      // Plage visible appliquée avant setData : le moteur la borne aux données.
      void pixiApp.setTimeRange(toRangeInput(sharedState.timeRange), { redraw: false });

      beforeRedraw.forEach((prepare) => prepare());
      pixiApp.setData({
        ...(obs as ICoreObservation),
        readings: normalizedReadings,
        protocol: protocol as unknown as ICoreObservation['protocol'],
      });
      if (generation !== redrawGeneration || sharedState.pixiApp !== pixiApp) return;
      syncTimeRangeState(pixiApp);

      // Réapplique l'étirement persisté sans draw : redrawFromObservation
      // appelle toujours draw() après setData.
      await pixiApp.setAxisStretch(sharedState.axisStretch, { redraw: false });
      if (generation !== redrawGeneration || sharedState.pixiApp !== pixiApp) return;

      await pixiApp.draw();
      if (generation !== redrawGeneration || sharedState.pixiApp !== pixiApp) return;
    } catch (error) {
      // Guard rail: don't break the page on transient/partial data while editing.
      console.warn('Graph redraw skipped due to inconsistent data:', error);
    }
  };

  const getCanvasElement = (): HTMLCanvasElement | null => {
    return options?.init?.canvasRef?.value?.canvasRef ?? null;
  };

  /**
   * Planifie un redessin complet (setData + draw) après coalescence 50 ms.
   */
  const scheduleRedraw = (): void => {
    if (!sharedState.ready || !sharedState.pixiApp) return;
    if (observation.sharedState.loading) return;
    if (scheduledRedrawSuppressionCount > 0) return;
    clearScheduledRedraw();
    scheduledRedrawId = setTimeout(() => {
      scheduledRedrawId = null;
      if (!sharedState.ready || !sharedState.pixiApp) return;
      if (observation.sharedState.loading) return;
      void redrawFromObservation(sharedState.pixiApp);
    }, 50);
  };

  /**
   * Redessin complet immédiat (bypass debounce) — rollback / sync structurel.
   */
  const requestRedraw = (): void => {
    if (!sharedState.ready || !sharedState.pixiApp) return;
    if (observation.sharedState.loading) return;
    void redrawFromObservation(sharedState.pixiApp);
  };

  /**
   * Exécute `fn` sans qu'une assignation protocole/relevés ne planifie de full redraw.
   * À utiliser autour des updates optimistes purement visuels (couleur, motif, etc.).
   */
  const runWithoutScheduledRedraw = async (
    fn: () => void | Promise<void>,
  ): Promise<void> => {
    scheduledRedrawSuppressionCount += 1;
    try {
      await fn();
    } finally {
      scheduledRedrawSuppressionCount -= 1;
    }
  };

  /**
   * Change le format d'affichage du temps sur l'axe X et le survol du graphe.
   * La persistance par chronique (observation.meta.timeDisplayFormat) est gérée
   * par le composant graph/Index.vue.
   */
  const setTimeDisplayFormat = (format: TimeDisplayFormatEnum): void => {
    const previous = sharedState.graphRenderOptions.timeDisplayFormat;
    sharedState.graphRenderOptions = {
      ...sharedState.graphRenderOptions,
      timeDisplayFormat: format,
    };
    if (previous === format) return;
    if (observation.sharedState.loading) return;
    readyPixiApp()?.setGraphRenderOptions(sharedState.graphRenderOptions);
  };

  const setAxisLabelOptions = (next: Pick<IGraphRenderOptions,
    'xAxisFontSize' | 'yAxisFontSize' | 'xAxisLabelOrientation'>): void => {
    sharedState.graphRenderOptions = { ...sharedState.graphRenderOptions, ...next };
    if (!observation.sharedState.loading) readyPixiApp()?.setGraphRenderOptions(sharedState.graphRenderOptions);
  };

  /**
   * Options générales de l'axe et des frises (unité calendaire, origine d'axe,
   * hauteur des frises…). La persistance dans observation.meta est gérée par
   * graph/Index.vue. L'origine peut changer les bornes de données : la
   * réglette est resynchronisée aussitôt.
   */
  const setGraphOptions = (next: Partial<IGraphRenderOptions>): void => {
    sharedState.graphRenderOptions = { ...sharedState.graphRenderOptions, ...next };
    if (observation.sharedState.loading) return;
    const pixiApp = readyPixiApp();
    if (!pixiApp) return;
    pixiApp.setGraphRenderOptions(sharedState.graphRenderOptions);
    syncTimeRangeState(pixiApp);
  };

  /**
   * Étirement indépendant des axes (x = temps, y = catégories), par-dessus le
   * zoom uniforme existant. La persistance par chronique
   * (observation.meta.graphXStretch/graphYCompact) est gérée par graph/Index.vue.
   */
  const setAxisStretch = (
    next: { x?: number; y?: number },
    options?: { redraw?: boolean },
  ): void => {
    const resolved = {
      x: next.x ?? sharedState.axisStretch.x,
      y: next.y ?? sharedState.axisStretch.y,
    };
    const unchanged =
      resolved.x === sharedState.axisStretch.x && resolved.y === sharedState.axisStretch.y;
    sharedState.axisStretch = resolved;
    if (unchanged) return;
    if (observation.sharedState.loading) return;
    const pixiApp = readyPixiApp();
    if (pixiApp) {
      void pixiApp.setAxisStretch(next, {
        redraw: options?.redraw !== false,
      });
    }
  };

  /** Le dernier réglage de plage était un aperçu (geste en cours). */
  let lastTimeRangeWasPreview = false;

  /**
   * Plage de temps visible (null = toute la chronique). Le moteur la borne aux
   * données et redessine. `preview` : aperçu pendant un geste de la réglette. La persistance (observation.meta.graphTimeRange) est
   * gérée par graph/Index.vue.
   */
  const setTimeRange = (range: TimeBoundsMs | null, options?: { preview?: boolean }): void => {
    const preview = options?.preview === true;
    // Même plage : rien à faire, sauf à la fin d'un geste (aperçu puis
    // validation), où l'axe rejoue son pas sans mémoire.
    if (sameBounds(range, sharedState.timeRange) && (preview || !lastTimeRangeWasPreview)) return;
    lastTimeRangeWasPreview = preview;
    sharedState.timeRange = range ? { ...range } : null;
    if (observation.sharedState.loading) return;
    const pixiApp = readyPixiApp();
    if (!pixiApp) return;
    const drawn = pixiApp.setTimeRange(toRangeInput(sharedState.timeRange), { interactive: preview });
    // Range and ticks are applied synchronously; the redraw follows.
    syncTimeRangeState(pixiApp);
    void drawn
      .then(() => {
        if (sharedState.pixiApp === pixiApp) syncTimeRangeState(pixiApp);
      })
      .catch((error) => {
        console.warn('[use-graph] time range draw failed:', error);
      });
  };

  const refreshGraph = (attempt = 0): void => {
    if (!sharedState.ready || !sharedState.pixiApp) {
      return;
    }
    // After a browser tab switch the canvas can still be 0×0 for a few frames.
    // Skipping entirely left a cleared/stale WebGL scene (axes gone, crosshair only).
    if (!isElementVisible(getCanvasElement())) {
      if (attempt < 12) {
        window.setTimeout(() => refreshGraph(attempt + 1), 40 + attempt * 20);
      }
      return;
    }
    const pixiApp = sharedState.pixiApp;
    clearScheduledRedraw();
    pixiApp.prepareForResumeRefresh();
    // Wait for in-flight export/draw before resize. A resize during export is
    // deferred (`pendingCanvasResize`) and flushed when export ends.
    void (async () => {
      try {
        await pixiApp.waitForIdle();
        if (!sharedState.ready || sharedState.pixiApp !== pixiApp) return;
        if (!isElementVisible(getCanvasElement())) {
          if (attempt < 12) {
            window.setTimeout(() => refreshGraph(attempt + 1), 40 + attempt * 20);
          }
          return;
        }
        pixiApp.resizeFromCanvas({ skipRender: true });
        await redrawFromObservation(pixiApp);
      } catch (error) {
        console.error('[use-graph] refreshGraph failed:', error);
        if (attempt < 12) {
          window.setTimeout(() => refreshGraph(attempt + 1), 80 + attempt * 30);
        }
      }
    })();
  };

  const onCanvasResize = (): void => {
    // Tant que PixiApp n'est pas initialisé, resizeFromCanvas()/draw() n'ont
    // pas de renderer ni d'axes : on évite des appels qui lèveraient une
    // exception silencieuse (et du travail gaspillé) pendant l'init.
    if (!sharedState.ready || !sharedState.pixiApp) {
      return;
    }
    const pixiApp = sharedState.pixiApp;
    const didResize = pixiApp.resizeFromCanvas({ skipRender: true });
    if (didResize || pixiApp.hasPendingCanvasResize()) {
      // Present (ou file) déjà géré dans PixiApp. On rebuild 50 ms après le
      // dernier tick de splitter : un prepareWorld par frame pendant le drag
      // est inutile, les données n'ont pas changé.
      if (scheduledResizeDrawId !== null) {
        clearTimeout(scheduledResizeDrawId);
      }
      scheduledResizeDrawId = setTimeout(() => {
        scheduledResizeDrawId = null;
        if (!sharedState.ready || sharedState.pixiApp !== pixiApp) return;
        void pixiApp.draw().catch((error) => {
          console.warn('[use-graph] resize draw failed:', error);
        });
      }, 50);
    }
  };

  // Si des options d'initialisation sont fournies, créer et initialiser PixiApp
  if (options?.init) {
    const pixiApp = new PixiApp();
    sharedState.pixiApp = pixiApp;
    // Un moteur neuf n'est pas prêt, même si celui de l'écran précédent l'était
    // encore (il n'est démonté qu'après la création de celui-ci).
    sharedState.ready = false;

    // Enchaînement `_loadObservation` :
    //   loading=true → obs=null → readings=[] → protocol=null
    //   → await loadReadings → await loadProtocol → obs=… → loading=false
    // Pendant le chargement, les watches early-return. À la fin, loading/id
    // déclenchent le seul redessin cohérent du triplet.

    onMounted(async () => {
      if (!options.init) {
        throw new Error('No init options provided');
      }

      if (!options.init.canvasRef) {
        throw new Error('No canvasRef provided');
      }

      sharedState.loading = true;
      sharedState.ready = false;

      try {
        await pixiApp.init({
          view: options.init.canvasRef.value.canvasRef,
        });

        if (!shouldCommitGraphInit(sharedState.pixiApp, pixiApp, (app) => app.isEngineReady())) {
          return;
        }

        sharedState.ready = true;

        await redrawFromObservation(pixiApp);
        const generationAfterRedraw = redrawGeneration;

        console.info('Pixi app initialized');

        await new Promise<void>((resolve) =>
          requestAnimationFrame(() => requestAnimationFrame(() => resolve()))
        );

        if (
          generationAfterRedraw === redrawGeneration &&
          shouldCommitGraphInit(sharedState.pixiApp, pixiApp, (app) => app.isEngineReady())
        ) {
          await pixiApp.settleInitialLayoutFit();
        }
      } catch (error) {
        console.error('Failed to initialize Pixi app:', error);
      } finally {
        if (sharedState.pixiApp === pixiApp) {
          sharedState.loading = false;
        }
      }
    });

    useAppResume(refreshGraph);

    watch(
      () => observation.sharedState.loading,
      (loading) => {
        if (!loading) scheduleRedraw();
      }
    );

    watch(
      () => observation.sharedState.currentObservation?.id,
      () => scheduleRedraw()
    );

    watch(
      () => observation.readings?.sharedState?.currentReadings ?? [],
      scheduleRedraw,
      { deep: true }
    );

    watch(
      () => observation.protocol?.sharedState?.currentProtocol,
      scheduleRedraw,
      { deep: true }
    );

    onUnmounted(() => {
      clearScheduledRedraw();
      redrawGeneration += 1;
      try {
        pixiApp.destroy();
      } catch (error) {
        console.warn('[use-graph] pixiApp.destroy failed:', error);
      }
      // L'écran suivant a pu déjà créer son moteur : l'état partagé est à lui.
      if (sharedState.pixiApp !== pixiApp) return;
      sharedState.pixiApp = null;
      sharedState.ready = false;
      sharedState.loading = false;
      sharedState.dataTimeBounds = null;
      sharedState.effectiveTimeRange = null;
    });
  }

  return {
    sharedState,
    onCanvasResize,
    setTimeDisplayFormat,
    setAxisLabelOptions,
    setGraphOptions,
    setAxisStretch,
    setTimeRange,
    /** Exécute `prepare` juste avant chaque redessin complet ; rend le débranchement. */
    onBeforeRedraw: (prepare: () => void): (() => void) => {
      beforeRedraw.add(prepare);
      return () => { beforeRedraw.delete(prepare); };
    },
    /** Redessin complet immédiat (setData + draw). */
    requestRedraw,
    /** Redessin complet coalescé (50 ms). */
    scheduleRedraw,
    /** Coupe le scheduleRedraw pendant un update optimiste purement visuel. */
    runWithoutScheduledRedraw,
    /** Annule un redraw debounce en attente (ex. avant resetView / resume). */
    clearScheduledRedraw,
  };
};
