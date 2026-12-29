<template>
  <unmatched-readings-banner analysis class="q-mx-sm q-mb-xs" />
  <readings-after-last-stop-banner
    v-if="hasReadingsAfterLastStop"
    class="graph-scope-warning q-mx-sm q-mb-xs"
  />
  <missing-end-banner class="graph-scope-warning q-mx-sm q-mb-xs" />

  <q-banner
    v-if="hasCategoryDrawErrors"
    dense
    rounded
    class="graph-scope-warning q-mx-sm q-mb-xs"
    inline-actions
  >
    <template #avatar>
      <q-icon name="warning" color="warning" />
    </template>
    {{ $t('graphUi.categoryDrawErrorsWarning') }}
    <template #action>
      <q-btn
        flat
        dense
        no-caps
        color="warning"
        :label="$t('graphUi.categoryDrawErrorsRetry')"
        @click="methods.retryDraw"
      />
    </template>
  </q-banner>

  <!-- 
    Composant canvas personnalisé qui sera utilisé par PixiJS pour le rendu.
    Le canvas est référencé pour être passé à PixiApp lors de l'initialisation.
  -->
  <div class="canvas-container relative-position" @pointerdown.capture="closeMenusOnPress">
    <d-canvas class="fit" ref="canvasRef" @resize="graph.onCanvasResize" />
    <StudentWatermark />

    <!--
      Overlay de chargement SUPERPOSÉ au canvas (ne le détruit pas).
      Masque le buffer GPU non initialisé (zone noire) tant que PixiJS
      n'a pas terminé son init() + premier rendu.
    -->
    <div
      v-if="graph.sharedState.loading"
      class="graph-loading-overlay column items-center justify-center"
    >
      <q-spinner-dots color="primary" size="50px" />
      <div class="text-body2 text-grey-7 q-mt-md">
        {{ $t('graphUi.loading') }}
      </div>
    </div>
  </div>

  <time-range-slider
    :data-bounds="graph.sharedState.dataTimeBounds"
    :model-value="graph.sharedState.effectiveTimeRange"
    :mode="timeRangeFieldMode"
    :time-zone="observationTimeZone"
    :date-only="timeDisplayFormat === TimeDisplayFormatEnum.DateOnly"
    :disable="graphControlsDisabled"
    :view-changed="viewChanged || undefined"
    @update:model-value="methods.previewTimeRange"
    @change="methods.setTimeRange"
    @show-all="fitView"
  />

  <event-panel-host :controller="eventPanel" />
</template>

<script lang="ts">
import { computed, defineComponent, onUnmounted, ref, watch, type PropType } from 'vue';
import type { GraphTimeFit, PixiApp } from '@actograph/graph';
import { useGraph } from './use-graph';
import { useGraphToolsAttachment } from 'src/composables/graph-tools/use-graph-tools-attachment';
import type { GraphSettings } from './use-graph-settings';
import { closeMenusOnPress } from 'src/utils/close-menus-on-press';
import { useObservation } from 'src/composables/use-observation';
import { hasReadingsAfterLastStop as detectReadingsAfterLastStop } from '@actograph/core';
import StudentWatermark from '@components/student-watermark/Index.vue';
import TimeRangeSlider from './TimeRangeSlider.vue';
import { eventPreview } from 'src/composables/use-event-panel';
import EventPanelHost from 'src/components/ranges/EventPanelHost.vue';
import UnmatchedReadingsBanner from 'src/pages/userspace/_components/UnmatchedReadingsBanner.vue';
import MissingEndBanner from 'src/pages/userspace/_components/MissingEndBanner.vue';
import ReadingsAfterLastStopBanner from 'src/pages/userspace/_components/ReadingsAfterLastStopBanner.vue';

/**
 * Cœur du graphe d'analyse : canevas PixiJS (créé au montage, détruit au
 * démontage par `useGraph`), réglette de temps, outils du graphe,
 * bandeaux d'avertissement et d'erreur de dessin. Les réglages (plage
 * visible, format, axes…) et leur persistance viennent de `settings`
 * (`useGraphSettings`), créés par l'écran qui monte le graphe.
 *
 * Un seul graphe d'analyse monté à la fois : le moteur est partagé au niveau
 * du module `use-graph`.
 */
export default defineComponent({
  name: 'GraphCore',
  components: {
    EventPanelHost,
    StudentWatermark,
    TimeRangeSlider,
    MissingEndBanner,
    ReadingsAfterLastStopBanner,
    UnmatchedReadingsBanner,
  },
  props: {
    settings: { type: Object as PropType<GraphSettings>, required: true },
    /**
     * Ne dessine pas les noms des catégories ni les titres de groupe (option générale du
     * moteur `hideCategoryLabels`) : l'écran les affiche lui-même d'après
     * `PixiApp.getRowLayout()`. Les exports les gardent. Faux par défaut.
     */
    hideCategoryLabels: { type: Boolean, default: false },
    /**
     * La molette sur le tracé resserre ou élargit la plage de temps visible
     * (champs « Du / Au » compris) au lieu de grossir tout le dessin. Faux
     * par défaut (zoom caméra).
     */
    wheelZoomsTime: { type: Boolean, default: false },
    /** Graphe moins haut que sa zone : ancré en haut au lieu d'être centré. Faux par défaut. */
    alignTop: { type: Boolean, default: false },
    /** Noms des événements (traits verticaux) gardés quand les étiquettes de frise sont éteintes. Faux par défaut. */
    eventLabelsAlways: { type: Boolean, default: false },
  },
  setup(props) {
    // Référence au canvas HTML qui sera utilisé par PixiJS pour le rendu WebGL
    const canvasRef = ref<HTMLCanvasElement | null>(null);

    // Initialisation du composable graphique qui gère toute la logique PixiJS
    // Le composable reçoit la référence au canvas pour l'initialisation
    const graph = useGraph({
      init: {
        canvasRef,
      },
    });

    // Option d'écran, pas de chronique : posée à chaque montage (le moteur et
    // ses options sont partagés entre les écrans qui montent le graphe).
    watch(() => props.hideCategoryLabels, (hideCategoryLabels) => {
      graph.setGraphOptions({ hideCategoryLabels });
    }, { immediate: true });

    // Vue changée à la main (molette, déplacement) : « Tout afficher » la recadre.
    const viewMoved = ref(false);
    const onViewMoved = (moved: boolean) => { viewMoved.value = moved; };
    // Temps trop étiré ou canevas rétréci : « Tout afficher » recadre aussi. Le réglage montre l'étirement dessiné.
    const cutOff = ref(false);
    const onTimeFit = (fit: GraphTimeFit) => {
      cutOff.value = !fit.whole;
      props.settings.methods.showTimeStretch(fit.stretchX);
    };
    const viewChanged = computed(() => viewMoved.value || cutOff.value);
    const onWheelTimeRange = (range: { start: Date; end: Date } | null) => {
      props.settings.methods.setTimeRange(range ? { startMs: range.start.getTime(), endMs: range.end.getTime() } : null);
    };
    const pixiApp = computed(() => graph.sharedState.pixiApp as PixiApp | null);
    watch([pixiApp, () => props.wheelZoomsTime, () => props.alignTop, () => props.eventLabelsAlways] as const,
      ([app, wheelZoomsTime, alignTop, eventLabelsAlways], previous) => {
      const previousApp = previous?.[0] ?? null;
      if (previousApp && previousApp !== app) {
        previousApp.events.off('viewMoved', onViewMoved);
        previousApp.events.off('timeFit', onTimeFit);
        previousApp.events.off('wheelTimeRange', onWheelTimeRange);
      }
      if (!app) return;
      app.events.off('viewMoved', onViewMoved);
      app.events.off('timeFit', onTimeFit);
      app.events.off('wheelTimeRange', onWheelTimeRange);
      app.events.on('viewMoved', onViewMoved);
      app.events.on('timeFit', onTimeFit);
      app.events.on('wheelTimeRange', onWheelTimeRange);
      // Moteurs simulés des tests : méthodes facultatives.
      app.setWheelZoomsTimeRange?.(wheelZoomsTime);
      app.setVerticalAlign?.(alignTop ? 'top' : 'center');
      app.setVerticalLineLabelsAlways?.(eventLabelsAlways);
      viewMoved.value = app.isViewMoved?.() ?? false;
      const fit = app.getTimeFit?.();
      if (fit) onTimeFit(fit);
      else cutOff.value = false;
    }, { immediate: true });
    onUnmounted(() => {
      pixiApp.value?.events.off('viewMoved', onViewMoved);
      pixiApp.value?.events.off('timeFit', onTimeFit);
      pixiApp.value?.events.off('wheelTimeRange', onWheelTimeRange);
    });
    const fitView = async () => {
      const app = pixiApp.value;
      if (!viewChanged.value || !app) return;
      await app.fitView?.();
      // Un étirement ramené à la largeur de la vue devient le réglage de la chronique.
      const x = app.getTimeFit?.()?.stretchX;
      if (app === pixiApp.value && x !== undefined && x !== graph.sharedState.axisStretch.x) {
        props.settings.methods.setAxisStretch({ x });
      }
    };

    // Outils (Consulter, Ajuster, Annoter), annotations et tracé d'origine.
    const { eventPanel } = useGraphToolsAttachment(() => (graph.sharedState.ready ? pixiApp.value : null), {
      onBeforeRedraw: graph.onBeforeRedraw,
      timeRange: {
        shown: () => graph.sharedState.effectiveTimeRange,
        data: () => graph.sharedState.dataTimeBounds,
        set: (range) => props.settings.methods.setTimeRange(range),
      },
    });

    // Événement en cours de saisie : son trait paraît déjà sur le graphe.
    watch([eventPreview, () => graph.sharedState.ready && pixiApp.value] as const, ([date, app]) => {
      if (app) app.setSelectedReadingTime?.(date ? date.getTime() : null);
    });

    const observation = useObservation();
    const hasReadingsAfterLastStop = computed(() => {
      const readings = observation.readings?.sharedState?.currentReadings ?? [];
      const normalized = readings.map((reading) => ({
        ...reading,
        dateTime:
          reading.dateTime instanceof Date ? reading.dateTime : new Date(reading.dateTime),
      }));
      return detectReadingsAfterLastStop(normalized);
    });

    return {
      ...props.settings,
      graph,
      canvasRef,
      eventPanel,
      hasReadingsAfterLastStop,
      viewChanged,
      fitView,
      closeMenusOnPress,
    };
  },
});
</script>

<style scoped lang="scss">
.graph-scope-warning {
  flex-shrink: 0;
  background-color: var(--notice-bg);
  color: var(--notice-text);
}

.canvas-container {
  flex: 1;
  min-height: 0;
  /* overflow: hidden : le canvas ne grossit plus (rendu Pixi contraint à sa
     boîte CSS), on clippe au lieu de scroller. Le mélange précédent
     `fit` (height: 100% !important) + `flex: 1` + `overflow: auto` rendait la
     hauteur fragile lors des relayouts du splitter (bug A3 : zone blanche +
     scrollbar immense). `fit` a été retiré de la classe ; on s'appuie
     uniquement sur `flex: 1; min-height: 0` pour remplir la hauteur restante
     sous le header. */
  overflow: hidden;
  /* Fond blanc pour éviter le flash noir du buffer GPU avant le premier rendu PixiJS */
  background-color: #ffffff;
}

.graph-loading-overlay {
  position: absolute;
  inset: 0;
  z-index: 2;
  background-color: rgba(255, 255, 255, 0.95);
}
</style>
