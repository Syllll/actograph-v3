<template>
  <!-- 
    Conteneur principal du graphique d'activité.
    Utilise la classe "fit" pour occuper tout l'espace disponible.
  -->
  <div class="fit column graph-shell">
    <!-- Header avec contrôles de zoom -->
    <div class="graph-header row items-center justify-end q-pa-sm">
      <div class="zoom-controls row items-center q-gutter-sm">
        <q-btn
          flat
          round
          dense
          icon="add"
          color="grey-8"
          @click="methods.zoomIn"
          :disable="graphControlsDisabled || state.zoomLevel >= 5"
        >
          <q-tooltip>{{ $t('graphUi.tooltipZoomIn') }}</q-tooltip>
        </q-btn>
        <q-btn
          flat
          round
          dense
          icon="remove"
          color="grey-8"
          @click="methods.zoomOut"
          :disable="graphControlsDisabled || state.zoomLevel <= 0.1"
        >
          <q-tooltip>{{ $t('graphUi.tooltipZoomOut') }}</q-tooltip>
        </q-btn>
        <q-separator v-if="showSeparatorBeforeReset" vertical />
        <q-btn
          flat
          round
          dense
          icon="restart_alt"
          color="grey-8"
          :disable="graphControlsDisabled"
          @click="methods.resetView"
        >
          <q-tooltip>{{ $t('graphUi.tooltipResetView') }}</q-tooltip>
        </q-btn>
        <q-separator v-if="showSeparatorBeforeReset" vertical />
        <q-select
          dense
          outlined
          emit-value
          map-options
          options-dense
          :model-value="timeDisplayFormat"
          :options="timeFormatOptions"
          :label="$t('graphUi.timeFormatLabel')"
          style="min-width: 190px"
          @update:model-value="methods.setTimeDisplayFormat"
        >
          <template #prepend>
            <q-icon name="mdi-clock-outline" size="xs" />
          </template>
        </q-select>
        <q-select
          v-if="isCalendarMode"
          dense
          outlined
          emit-value
          map-options
          options-dense
          data-test="graph-axis-unit"
          :model-value="axisOptions.graphAxisUnit"
          :options="axisUnitOptions"
          :label="$t('graphUi.axisUnitLabel')"
          style="min-width: 140px"
          @update:model-value="methods.setAxisUnit"
        />
        <q-separator v-if="showSeparatorBeforeReset" vertical />
        <q-btn
          flat
          round
          dense
          icon="mdi-tune"
          color="grey-8"
          :aria-label="$t('graphUi.axesTitle')"
        >
          <q-tooltip>{{ $t('graphUi.axesTitle') }}</q-tooltip>
          <q-menu anchor="bottom right" self="top right" :offset="[0, 8]">
            <div class="q-pa-md" style="min-width: 260px">
              <div class="text-weight-medium q-mb-sm">{{ $t('graphUi.axesTitle') }}</div>

              <div class="text-caption text-grey-7">{{ $t('graphUi.axisScaleXLabel') }}</div>
              <q-slider
                :model-value="axisStretch.x"
                :min="0.5"
                :max="3"
                :step="0.25"
                dense
                color="primary"
                label
                :label-value="`${axisStretch.x}×`"
                class="q-mb-md"
                @update:model-value="methods.onAxisStretchXChange"
              />

              <div class="text-caption text-grey-7">{{ $t('graphUi.axisScaleYLabel') }}</div>
              <q-slider
                :model-value="axisStretch.y"
                :min="0.4"
                :max="1"
                :step="0.1"
                dense
                color="primary"
                label
                :label-value="`${axisStretch.y}×`"
                class="q-mb-md"
                @update:model-value="methods.onAxisStretchYChange"
              />

              <q-separator class="q-mb-md" />
              <div class="row justify-between text-caption text-grey-7">
                <span>{{ $t('graphUi.xAxisFontSize') }}</span><span>{{ axisLabels.xAxisFontSize }} px</span>
              </div>
              <q-slider
                :model-value="axisLabels.xAxisFontSize" :min="10" :max="24" :step="1"
                dense label :label-value="`${axisLabels.xAxisFontSize} px`"
                :aria-label="$t('graphUi.xAxisFontSize')"
                @update:model-value="methods.setAxisLabels({ xAxisFontSize: $event })"
              />
              <div class="row justify-between text-caption text-grey-7">
                <span>{{ $t('graphUi.yAxisFontSize') }}</span><span>{{ axisLabels.yAxisFontSize }} px</span>
              </div>
              <q-slider
                :model-value="axisLabels.yAxisFontSize" :min="10" :max="24" :step="1"
                dense label :label-value="`${axisLabels.yAxisFontSize} px`"
                :aria-label="$t('graphUi.yAxisFontSize')"
                @update:model-value="methods.setAxisLabels({ yAxisFontSize: $event })"
              />
              <q-select
                class="q-my-md" dense outlined emit-value map-options options-dense
                :model-value="axisLabels.xAxisLabelOrientation" :options="axisOrientationOptions"
                :label="$t('graphUi.xAxisOrientation')"
                @update:model-value="methods.setAxisLabels({ xAxisLabelOrientation: $event })"
              />
              <div class="row justify-between text-caption text-grey-7">
                <span>{{ $t('graphUi.friezeHeight') }}</span><span>{{ axisOptions.graphFriezeHeight }} px</span>
              </div>
              <q-slider
                :model-value="axisOptions.graphFriezeHeight" :min="12" :max="80" :step="2"
                dense label :label-value="`${axisOptions.graphFriezeHeight} px`"
                data-test="graph-frieze-height"
                :aria-label="$t('graphUi.friezeHeight')"
                @update:model-value="methods.setFriezeHeight"
              />
              <q-select
                class="q-my-md" dense outlined emit-value map-options options-dense
                data-test="graph-frieze-labels"
                :model-value="axisOptions.graphFriezeLabels"
                :options="friezeLabelOptions"
                :label="$t('graphUi.friezeLabels')"
                @update:model-value="methods.setFriezeLabels"
              />
              <template v-if="isCalendarMode">
                <q-separator class="q-mb-md" />
                <div class="text-caption text-grey-7">{{ $t('graphUi.axisOriginLabel') }}</div>
                <div class="row items-center no-wrap q-gutter-x-sm q-mb-md">
                  <q-input
                    class="col"
                    dense
                    outlined
                    mask="##/##/####"
                    fill-mask="_"
                    data-test="graph-axis-origin"
                    :model-value="axisOriginField.text"
                    :placeholder="$t('graphUi.timeRange.placeholder.date')"
                    :error="axisOriginField.invalid"
                    :error-message="$t('graphUi.axisOriginInvalid')"
                    :hint="axisOptions.graphAxisOrigin ? $t('graphUi.axisOriginHint') : $t('graphUi.axisOriginAutoHint')"
                    :aria-label="$t('graphUi.axisOriginLabel')"
                    @update:model-value="methods.onAxisOriginInput"
                  >
                    <template #prepend>
                      <q-icon name="event" class="cursor-pointer">
                        <q-popup-proxy cover transition-show="scale" transition-hide="scale">
                          <q-date
                            :model-value="axisOriginField.text"
                            mask="DD/MM/YYYY"
                            @update:model-value="methods.onAxisOriginInput"
                          >
                            <div class="row items-center justify-end">
                              <q-btn v-close-popup :label="$t('common.ok')" color="primary" flat />
                            </div>
                          </q-date>
                        </q-popup-proxy>
                      </q-icon>
                    </template>
                  </q-input>
                  <q-btn
                    flat
                    dense
                    no-caps
                    color="primary"
                    :label="$t('graphUi.axisOriginAuto')"
                    :disable="!axisOptions.graphAxisOrigin"
                    @click="methods.setAxisOrigin(null)"
                  />
                </div>
              </template>
              <q-btn
                flat
                dense
                no-caps
                color="primary"
                :label="$t('graphUi.axesReset')"
                class="full-width"
                @click="methods.resetAxes"
              />
            </div>
          </q-menu>
        </q-btn>
        <q-separator v-if="showSeparatorBeforeReset" vertical />
        <q-btn
          flat
          dense
          no-caps
          color="grey-8"
          icon="mdi-download"
          :label="$t('graphUi.exportMenuLabel')"
        >
          <q-menu anchor="bottom right" self="top right" :offset="[0, 8]">
            <div class="q-pa-md" style="min-width: 280px">
              <div class="text-weight-medium q-mb-sm">{{ $t('graphUi.exportSectionContent') }}</div>
              <q-option-group
                v-model="exportSelection.content"
                type="radio"
                color="primary"
                dense
                :options="[
                  { label: $t('graphUi.exportContentGraph'), value: 'graph' },
                  { label: $t('graphUi.exportContentLegend'), value: 'legend' },
                  { label: $t('graphUi.exportContentCombined'), value: 'combined' },
                ]"
                class="q-mb-md"
              />
              <div class="text-weight-medium q-mb-sm">{{ $t('graphUi.exportSectionFormat') }}</div>
              <div class="row q-gutter-sm q-mb-md">
                <q-btn
                  v-for="opt in exportFormatOptions"
                  :key="opt.value"
                  :label="opt.label"
                  :color="exportSelection.format === opt.value ? 'primary' : 'grey-3'"
                  :text-color="exportSelection.format === opt.value ? 'white' : 'grey-9'"
                  no-caps
                  unelevated
                  class="col"
                  @click="exportSelection.format = opt.value"
                />
              </div>
              <template v-if="exportSelection.content !== 'legend' && isTimeRangeActive">
                <div class="text-weight-medium q-mb-sm">{{ $t('graphUi.exportSectionRange') }}</div>
                <q-option-group
                  v-model="exportSelection.timeRange"
                  type="radio"
                  color="primary"
                  dense
                  data-test="export-time-range"
                  :options="[
                    { label: $t('graphUi.exportRangeVisible'), value: 'visible' },
                    { label: $t('graphUi.exportRangeFull'), value: 'full' },
                  ]"
                  class="q-mb-md"
                />
              </template>
              <q-checkbox
                v-if="exportSelection.format === 'png'"
                v-model="exportSelection.transparentBackground"
                :label="$t('graphUi.transparentBackground')"
                dense class="q-mb-md"
              />
              <q-btn
                color="primary"
                no-caps
                unelevated
                icon="mdi-download"
                :label="$t('graphUi.exportAction')"
                :disable="exportSelection.content !== 'legend' && graphControlsDisabled"
                class="full-width"
                v-close-popup
                @click="methods.runExport"
              />
            </div>
          </q-menu>
        </q-btn>
      </div>
    </div>

    <div
      v-if="plotEditingEnabled"
      class="graph-plot-hint text-caption text-grey-7 q-px-sm q-pt-xs"
      data-test="graph-plot-edit-hint"
    >
      <q-icon name="mdi-cursor-default-click-outline" size="xs" class="q-mr-xs" />
      {{ $t('graphUi.plotEditHint') }}
    </div>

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
    <div class="canvas-container relative-position">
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
      @update:model-value="methods.previewTimeRange"
      @change="methods.setTimeRange"
    />
  </div>
</template>

<script lang="ts">
import { defineComponent, ref, reactive, watch, computed, onUnmounted } from 'vue';
import { useQuasar } from 'quasar';
import { useGraph } from './use-graph';
import { useGraphPlotEditing } from './use-graph-plot-editing';
import { useGraphCustomization } from '../graph-customization-drawer/use-graph-customization';
import { useObservation } from 'src/composables/use-observation';
import { observationService } from '@services/observations/index.service';
import { useI18n } from 'vue-i18n';
import { DEFAULT_GRAPH_COLOR, TimeDisplayFormatEnum, type DrawError } from '@actograph/graph';
import {
  getObservationTimeZone,
  hasReadingsAfterLastStop as detectReadingsAfterLastStop,
  isCategoryVisible,
  DEFAULT_GRAPH_FRIEZE_HEIGHT,
  isStateEndObservable,
  DisplayModeEnum,
  getEffectiveDisplayMode,
  normalizeGraphAxisOrigin,
  normalizeGraphAxisUnit,
  DEFAULT_GRAPH_FRIEZE_LABELS,
  normalizeGraphFriezeHeight,
  normalizeGraphFriezeLabels,
  normalizeGraphTimeRange,
  ObservationModeEnum,
  type GraphAxisUnit,
  type GraphFriezeLabelMode,
  serializeGraphTimeRange,
} from '@actograph/core';
import type { GraphExportTimeRangeMode } from '@actograph/graph';
import type { TimeBoundsMs } from 'src/utils/graph-time-range';
import {
  getObservableGraphPreferences,
  resolveGraphColor,
} from '@services/observations/protocol-graph-preferences.utils';
import StudentWatermark from '@components/student-watermark/Index.vue';
import TimeRangeSlider from './TimeRangeSlider.vue';
import UnmatchedReadingsBanner from 'src/pages/userspace/_components/UnmatchedReadingsBanner.vue';
import MissingEndBanner from 'src/pages/userspace/_components/MissingEndBanner.vue';
import ReadingsAfterLastStopBanner from 'src/pages/userspace/_components/ReadingsAfterLastStopBanner.vue';
import { graphExportFile, type GraphExportFormat } from 'src/utils/graph-export-file';
import { buildLegendSvg, type GraphLegendRow } from 'src/utils/graph-legend-export';
import { combineSvgDocuments, type SvgDocument } from '@actograph/graph';
import { graphRenderOptionsFromMeta } from 'src/utils/graph-render-meta';
import {
  normalizeGraphRenderOptions,
  type IGraphRenderOptions,
  type XAxisLabelOrientation,
} from '@actograph/graph/types/graph-render-options';
import { readPngTransparentBackground, persistPngTransparentBackground } from 'src/utils/graph-export-preferences';
import { buildGraphLegendCanvas, combineGraphLegendCanvas } from 'src/utils/graph-raster-export';
import { mergeMetaIfSameObservation, observationGraphMetaPersistQueue } from 'src/utils/observation-meta-update';
import { axisOriginFromDisplay, axisOriginToDisplay } from 'src/utils/axis-origin-field';

/**
 * Composant principal du graphique d'activité.
 * 
 * Ce composant affiche un graphique temporel des données d'observation en utilisant PixiJS.
 * Le graphique visualise :
 * - Les observables du protocole sur l'axe Y (vertical)
 * - Le temps sur l'axe X (horizontal)
 * - Les readings comme des segments ou marqueurs sur le graphique
 * 
 * Le composant délègue toute la logique de rendu au composable use-graph qui gère
 * l'initialisation et le cycle de vie de l'application PixiJS.
 */
export default defineComponent({
  components: {
    StudentWatermark,
    TimeRangeSlider,
    MissingEndBanner,
    ReadingsAfterLastStopBanner,
    UnmatchedReadingsBanner,
  },
  props: {
    drawerWidthPx: {
      type: Number,
      default: 0,
    },
    showDrawer: {
      type: Boolean,
      default: false,
    },
  },
  setup(props) {
    const $q = useQuasar();
    const { t, locale } = useI18n();

    // Référence au canvas HTML qui sera utilisé par PixiJS pour le rendu WebGL
    const canvasRef = ref<HTMLCanvasElement | null>(null);

    const state = reactive({
      zoomLevel: 1,
      categoryDrawErrors: [] as ReadonlyArray<DrawError>,
    });

    // Sélection courante du panneau d'export : contenu × format, indépendants.
    type ExportFormat = GraphExportFormat;
    type ExportContent = 'graph' | 'legend' | 'combined';

    const exportSelection = reactive<{
      content: ExportContent;
      format: ExportFormat;
      transparentBackground: boolean;
      /** Étendue exportée quand une plage de temps visible est active. */
      timeRange: GraphExportTimeRangeMode;
    }>({
      content: 'graph',
      format: 'png',
      transparentBackground: readPngTransparentBackground(),
      timeRange: 'visible',
    });

    watch(() => exportSelection.transparentBackground, persistPngTransparentBackground);

    const exportFormatOptions: Array<{ label: string; value: ExportFormat }> = [
      { label: 'PNG', value: 'png' },
      { label: 'JPEG', value: 'jpeg' },
      { label: 'SVG', value: 'svg' },
    ];

    // Format d'affichage du temps sur l'axe X / le survol du graphe.
    // Persisté par chronique dans observation.meta.timeDisplayFormat (voir
    // spec-pr-format-affichage-temps-graphe.md) : restauré à l'ouverture de
    // la chronique, sauvegardé à chaque changement de sélection.
    const timeDisplayFormat = ref<TimeDisplayFormatEnum>(TimeDisplayFormatEnum.Auto);

    // Étirement indépendant des axes (x = temps, y = catégories), par-dessus
    // le zoom uniforme existant. Persisté par chronique dans
    // observation.meta.graphXStretch/graphYCompact, même pattern que
    // timeDisplayFormat ci-dessus : restauré à l'ouverture, sauvegardé à
    // chaque changement de réglage.
    const axisStretch = reactive({ x: 1, y: 1 });
    const axisLabels = reactive({ xAxisFontSize: 12, yAxisFontSize: 12,
      xAxisLabelOrientation: 45 as XAxisLabelOrientation });
    const axisOrientationOptions = computed(() => [
      { label: t('graphUi.orientationAuto'), value: 'auto' },
      { label: t('graphUi.orientationHorizontal'), value: 0 },
      { label: t('graphUi.orientationRight'), value: 45 },
      { label: t('graphUi.orientationLeft'), value: -45 },
    ]);

    // Options générales de l'axe du temps (mode calendrier), persistées par
    // chronique dans observation.meta.graphAxisUnit / graphAxisOrigin.
    const axisOptions = reactive({
      graphAxisUnit: 'auto' as GraphAxisUnit,
      graphAxisOrigin: null as string | null,
      graphFriezeHeight: DEFAULT_GRAPH_FRIEZE_HEIGHT,
      graphFriezeLabels: 'off' as GraphFriezeLabelMode,
    });
    // Texte du champ masqué JJ/MM/AAAA de l'origine, resynchronisé quand
    // l'origine change ailleurs (bouton « Automatique », autre chronique).
    const axisOriginField = reactive({ text: '', invalid: false });
    watch(() => axisOptions.graphAxisOrigin, (origin) => {
      const parsed = axisOriginFromDisplay(axisOriginField.text);
      if ('origin' in parsed && parsed.origin === origin) return;
      axisOriginField.text = axisOriginToDisplay(origin);
      axisOriginField.invalid = false;
    }, { immediate: true });
    const friezeLabelOptions = computed(() => [
      { label: t('graphUi.friezeLabelsOff'), value: 'off' },
      { label: t('graphUi.friezeLabelsAuto'), value: 'auto' },
      { label: t('graphUi.friezeLabelsInside'), value: 'inside' },
    ]);
    const axisUnitOptions = computed(() => [
      { label: t('graphUi.axisUnitAuto'), value: 'auto' },
      { label: t('graphUi.axisUnitYear'), value: 'year' },
      { label: t('graphUi.axisUnitMonth'), value: 'month' },
      { label: t('graphUi.axisUnitIsoWeek'), value: 'isoWeek' },
      { label: t('graphUi.axisUnitDay'), value: 'day' },
    ]);

    const timeFormatOptions = computed(() => {
      void locale.value;
      return [
        { label: t('graphUi.timeFormatAuto'), value: TimeDisplayFormatEnum.Auto },
        { label: t('graphUi.timeFormatFull'), value: TimeDisplayFormatEnum.Full },
        { label: t('graphUi.timeFormatDateOnly'), value: TimeDisplayFormatEnum.DateOnly },
        { label: t('graphUi.timeFormatHourMinute'), value: TimeDisplayFormatEnum.HourMinute },
        {
          label: t('graphUi.timeFormatHourMinuteSecond'),
          value: TimeDisplayFormatEnum.HourMinuteSecond,
        },
        { label: t('graphUi.timeFormatMinuteSecond'), value: TimeDisplayFormatEnum.MinuteSecond },
        { label: t('graphUi.timeFormatSecond'), value: TimeDisplayFormatEnum.Second },
        {
          label: t('graphUi.timeFormatMinuteSecondMs'),
          value: TimeDisplayFormatEnum.MinuteSecondMs,
        },
      ];
    });

    // Composable pour accéder au nom de l'observation courante (pour le nom du fichier exporté)
    const observation = useObservation();

    // Initialisation du composable graphique qui gère toute la logique PixiJS
    // Le composable reçoit la référence au canvas pour l'initialisation
    const graph = useGraph({
      init: {
        canvasRef,
      },
    });

    // Initialisation du composable de personnalisation du graphe
    const customization = useGraphCustomization();

    // Saisie manuelle : un clic sur le tracé modifie ou ajoute une plage.
    const plotEditing = useGraphPlotEditing(() => graph.sharedState.pixiApp);

    const persistGraphMetaQueue = observationGraphMetaPersistQueue;

    // La plage visible change à chaque geste, voire à chaque touche : son
    // enregistrement attend une pause, pour ne pas inonder le serveur.
    const TIME_RANGE_PERSIST_DELAY_MS = 500;
    let pendingTimeRangePersist: {
      id: string | number;
      patch: Record<string, unknown>;
      timer: ReturnType<typeof setTimeout>;
    } | null = null;
    const flushTimeRangePersist = (): void => {
      const pending = pendingTimeRangePersist;
      if (!pending) return;
      clearTimeout(pending.timer);
      pendingTimeRangePersist = null;
      persistGraphMetaQueue.schedule(pending.id, pending.patch, persistObservationGraphMeta);
    };
    // Page fermée ou rechargée pendant l'attente : la plage part tout de suite.
    if (typeof window !== 'undefined') window.addEventListener('pagehide', flushTimeRangePersist);

    const persistObservationGraphMeta = async (
      observationId: string | number,
      patch: Record<string, unknown>,
    ): Promise<void> => {
      try {
        const updated = await observationService.update(Number(observationId), {
          meta: patch,
        });
        // Une plage plus récente attend encore d'être enregistrée : la réponse
        // du serveur, plus ancienne, ne doit pas la remplacer à l'écran.
        if (persistGraphMetaQueue.hasPending(observationId)
          || (pendingTimeRangePersist !== null && String(pendingTimeRangePersist.id) === String(observationId))) {
          return;
        }
        const next = mergeMetaIfSameObservation(
          observation.sharedState.currentObservation,
          observationId,
          updated?.meta,
        );
        if (next) {
          observation.sharedState.currentObservation = next as typeof observation.sharedState.currentObservation;
        }
      } catch (error) {
        console.error('Failed to persist graph settings to observation meta:', error);
      }
    };

    const methods = {
      zoomIn: () => {
        if (!graph.sharedState.ready || !graph.sharedState.pixiApp) {
          return;
        }
        graph.sharedState.pixiApp.zoomIn();
        // Mettre à jour le zoom level immédiatement après l'action
        state.zoomLevel = graph.sharedState.pixiApp.getZoomLevel();
      },
      zoomOut: () => {
        if (!graph.sharedState.ready || !graph.sharedState.pixiApp) {
          return;
        }
        graph.sharedState.pixiApp.zoomOut();
        // Mettre à jour le zoom level immédiatement après l'action
        state.zoomLevel = graph.sharedState.pixiApp.getZoomLevel();
      },
      resetView: async () => {
        if (!graph.sharedState.ready || !graph.sharedState.pixiApp) {
          return;
        }
        axisStretch.x = 1;
        axisStretch.y = 1;
        graph.setAxisStretch({ x: 1, y: 1 }, { redraw: false });
        graph.clearScheduledRedraw();
        await graph.sharedState.pixiApp.resetView();
        state.zoomLevel = graph.sharedState.pixiApp.getZoomLevel();
        void methods.persistAxisStretch({ x: 1, y: 1 });
      },
      setTimeDisplayFormat: (format: TimeDisplayFormatEnum) => {
        timeDisplayFormat.value = format;
        graph.setTimeDisplayFormat(format);
        void methods.persistTimeDisplayFormat(format);
      },
      // Persiste le format choisi dans observation.meta pour le retenir par
      // chronique (export jchronic + réouverture) — même pattern que
      // persistUiScaleToObservation (buttons-side/Index.vue). Échec non
      // bloquant : l'affichage local a déjà changé quoi qu'il arrive.
      persistTimeDisplayFormat: (format: TimeDisplayFormatEnum) => {
        const current = observation.sharedState.currentObservation;
        if (!current?.id) return;

        observation.sharedState.currentObservation = {
          ...current,
          meta: { ...(current.meta ?? {}), timeDisplayFormat: format },
        } as typeof observation.sharedState.currentObservation;

        persistGraphMetaQueue.schedule(
          current.id,
          { timeDisplayFormat: format },
          persistObservationGraphMeta,
        );
      },
      onAxisStretchXChange: (value: number | null) => {
        if (value === null) return;
        methods.setAxisStretch({ x: value });
      },
      onAxisStretchYChange: (value: number | null) => {
        if (value === null) return;
        methods.setAxisStretch({ y: value });
      },
      resetAxes: () => {
        methods.setAxisStretch({ x: 1, y: 1 });
        methods.setAxisLabels({ xAxisFontSize: 12, yAxisFontSize: 12, xAxisLabelOrientation: 45 });
        if (axisOptions.graphAxisOrigin !== null) methods.setAxisOrigin(null);
        methods.setFriezeHeight(DEFAULT_GRAPH_FRIEZE_HEIGHT);
        methods.setFriezeLabels(DEFAULT_GRAPH_FRIEZE_LABELS);
      },
      setFriezeHeight: (value: number | null) => {
        if (value === null) return;
        const graphFriezeHeight = normalizeGraphFriezeHeight(value);
        if (graphFriezeHeight === axisOptions.graphFriezeHeight) return;
        axisOptions.graphFriezeHeight = graphFriezeHeight;
        methods.applyGraphMetaOptions({ graphFriezeHeight }, { graphFriezeHeight });
      },
      /** Étiquettes des frises : aucune, automatique ou dans le bandeau seulement. */
      setFriezeLabels: (value: unknown) => {
        const graphFriezeLabels = normalizeGraphFriezeLabels(value);
        if (graphFriezeLabels === axisOptions.graphFriezeLabels) return;
        axisOptions.graphFriezeLabels = graphFriezeLabels;
        methods.applyGraphMetaOptions({ graphFriezeLabels }, { graphFriezeLabels });
      },
      /** Applique et persiste des options générales du graphe (observation.meta). */
      applyGraphMetaOptions: (
        options: Partial<IGraphRenderOptions>,
        patch: Record<string, unknown>,
      ) => {
        graph.setGraphOptions(options);
        const current = observation.sharedState.currentObservation;
        if (!current?.id) return;
        observation.sharedState.currentObservation = {
          ...current, meta: { ...(current.meta ?? {}), ...patch },
        } as typeof observation.sharedState.currentObservation;
        persistGraphMetaQueue.schedule(current.id, patch, persistObservationGraphMeta);
      },
      setAxisUnit: (value: unknown) => {
        const graphAxisUnit = normalizeGraphAxisUnit(value);
        if (graphAxisUnit === axisOptions.graphAxisUnit) return;
        axisOptions.graphAxisUnit = graphAxisUnit;
        methods.applyGraphMetaOptions({ graphAxisUnit }, { graphAxisUnit });
      },
      /** Champ date : seule une date complète et valide est appliquée. */
      onAxisOriginInput: (value: string | number | null) => {
        axisOriginField.text = value == null ? '' : String(value);
        const parsed = axisOriginFromDisplay(value);
        axisOriginField.invalid = 'status' in parsed && parsed.status === 'invalid';
        if ('origin' in parsed) methods.setAxisOrigin(parsed.origin);
      },
      setAxisOrigin: (value: string | null) => {
        const graphAxisOrigin = normalizeGraphAxisOrigin(value);
        if (graphAxisOrigin === axisOptions.graphAxisOrigin) return;
        axisOptions.graphAxisOrigin = graphAxisOrigin;
        methods.applyGraphMetaOptions({ graphAxisOrigin }, { graphAxisOrigin });
      },
      setAxisLabels: (next: {
        xAxisFontSize?: number | null; yAxisFontSize?: number | null;
        xAxisLabelOrientation?: XAxisLabelOrientation;
      }) => {
        const normalized = normalizeGraphRenderOptions({ ...axisLabels,
          ...Object.fromEntries(Object.entries(next).filter(([, value]) => value != null)),
        });
        Object.assign(axisLabels, { xAxisFontSize: normalized.xAxisFontSize,
          yAxisFontSize: normalized.yAxisFontSize, xAxisLabelOrientation: normalized.xAxisLabelOrientation });
        graph.setAxisLabelOptions(axisLabels);
        const current = observation.sharedState.currentObservation;
        if (!current?.id) return;
        const patch = { graphXAxisFontSize: axisLabels.xAxisFontSize,
          graphYAxisFontSize: axisLabels.yAxisFontSize,
          graphXAxisLabelOrientation: axisLabels.xAxisLabelOrientation };
        observation.sharedState.currentObservation = {
          ...current, meta: { ...(current.meta ?? {}), ...patch },
        } as typeof observation.sharedState.currentObservation;
        persistGraphMetaQueue.schedule(current.id, patch, persistObservationGraphMeta);
      },
      setAxisStretch: (next: { x?: number; y?: number }) => {
        axisStretch.x = next.x ?? axisStretch.x;
        axisStretch.y = next.y ?? axisStretch.y;
        graph.setAxisStretch(next);
        void methods.persistAxisStretch({ x: axisStretch.x, y: axisStretch.y });
      },
      // Même pattern que persistTimeDisplayFormat ci-dessus : sauvegarde non
      // bloquante dans observation.meta, l'affichage local a déjà changé.
      persistAxisStretch: (next: { x: number; y: number }) => {
        const current = observation.sharedState.currentObservation;
        if (!current?.id) return;

        observation.sharedState.currentObservation = {
          ...current,
          meta: { ...(current.meta ?? {}), graphXStretch: next.x, graphYCompact: next.y },
        } as typeof observation.sharedState.currentObservation;

        persistGraphMetaQueue.schedule(
          current.id,
          { graphXStretch: next.x, graphYCompact: next.y },
          persistObservationGraphMeta,
        );
      },
      // Données communes aux légendes PNG, JPEG et SVG, seules ou combinées.
      buildLegendRows: (): GraphLegendRow[] | null => {
        const protocol = observation.protocol.sharedState.currentProtocol;
        const items = protocol?._items || [];
        if (!protocol || !Array.isArray(items) || items.length === 0) {
          $q.notify({
            type: 'warning',
            message: t('graphUi.noLegendToExport'),
          });
          return null;
        }

        const rows: GraphLegendRow[] = [];
        for (const category of items) {
          if (String(category?.type ?? '').toLowerCase() !== 'category') continue;
          if (!isCategoryVisible(category)) continue;
          const categoryColor = resolveGraphColor(category?.graphPreferences);
          const swatch = getEffectiveDisplayMode(category) === DisplayModeEnum.VerticalLine
            ? 'verticalLine' as const
            : undefined;
          rows.push({
            // Le nom de la catégorie est une donnée utilisateur, pas un texte à
            // traduire : on l'affiche directement plutôt que de passer par la clé
            // i18n legendCategoryPrefix ('{name}'), qui ne s'interpolait jamais et
            // affichait donc littéralement "{name}" dans la légende exportée.
            label: category.name,
            color: categoryColor,
            isCategory: true,
          });
          for (const observable of category.children || []) {
            if (String(observable?.type ?? '').toLowerCase() !== 'observable') continue;
            // L'observable réservé de fin d'état n'est jamais dessiné.
            if (isStateEndObservable(observable)) continue;
            rows.push({
              label: `  ${observable.name}`,
              color: resolveGraphColor(
                getObservableGraphPreferences(observable.id, protocol),
                categoryColor,
              ),
              ...(swatch ? { swatch } : {}),
            });
          }
        }

        if (rows.length === 0) {
          $q.notify({
            type: 'warning',
            message: t('graphUi.noLegendToExport'),
          });
          return null;
        }

        return rows;
      },
      buildLegendCanvas: (transparent = false): HTMLCanvasElement | null => {
        const rows = methods.buildLegendRows();
        if (!rows) return null;
        const canvas = buildGraphLegendCanvas(rows, transparent);
        if (!canvas) $q.notify({ type: 'negative', message: t('graphUi.legendImageFailed') });
        return canvas;
      },
      // Construit un canvas combinant le graphe (à gauche) et la légende (à
      // droite). Le graphe est capturé en PNG (sans pertes) comme source quel
      // que soit le format final, pour éviter d'empiler les artefacts JPEG.
      buildCombinedCanvas: async (transparent = false): Promise<HTMLCanvasElement | null> => {
        if (!graph.sharedState.pixiApp) {
          $q.notify({ type: 'warning', message: t('graphUi.exportNotReady') });
          return null;
        }
        const graphDataUrl = await graph.sharedState.pixiApp.exportAsImage('png', 0.92, {
          transparentBackground: transparent, timeRange: exportSelection.timeRange,
        });
        if (!graphDataUrl) {
          $q.notify({ type: 'warning', message: t('graphUi.exportNotReady') });
          return null;
        }
        const legendCanvas = methods.buildLegendCanvas(transparent);
        if (!legendCanvas) return null;

        const graphImg = await new Promise<HTMLImageElement | null>((resolve) => {
          const img = new Image();
          img.onload = () => resolve(img);
          img.onerror = () => resolve(null);
          img.src = graphDataUrl;
        });
        if (!graphImg) {
          $q.notify({ type: 'negative', message: t('graphUi.legendImageFailed') });
          return null;
        }

        const canvas = combineGraphLegendCanvas(graphImg, legendCanvas, transparent);
        if (!canvas) $q.notify({ type: 'negative', message: t('graphUi.legendImageFailed') });
        return canvas;
      },
      // Export unique piloté par les sélecteurs du panneau : contenu (graphe /
      // légende / combiné) × format (PNG / JPEG / SVG).
      runExport: async () => {
        try {
          await methods.exportSelectedImage();
        } catch (error) {
          console.error('Graph image export failed:', error);
          $q.notify({ type: 'negative', message: t('graphUi.exportSaveFailed') });
        }
      },
      exportSelectedImage: async () => {
        const content = exportSelection.content;
        const format = exportSelection.format;
        const transparent = format === 'png' && exportSelection.transparentBackground;
        if (format === 'svg') {
          let document: SvgDocument | null = null;
          if (content !== 'legend') {
            document = await graph.sharedState.pixiApp?.exportAsSvg({
              timeRange: exportSelection.timeRange,
            }) ?? null;
            if (!document) {
              $q.notify({ type: 'warning', message: t('graphUi.exportNotReady') });
              return;
            }
          }
          if (content !== 'graph') {
            const rows = methods.buildLegendRows();
            if (!rows) return;
            const legend = buildLegendSvg(rows);
            document = document ? combineSvgDocuments(document, legend) : legend;
          }
          if (document) await methods.saveImageFile(document.markup, format, content);
          return;
        }
        const mimeType = format === 'jpeg' ? 'image/jpeg' : 'image/png';

        let dataUrl: string | null = null;
        if (content === 'graph') {
          if (!graph.sharedState.pixiApp) {
            $q.notify({ type: 'warning', message: t('graphUi.exportNotReady') });
            return;
          }
          dataUrl = await graph.sharedState.pixiApp.exportAsImage(format, 0.92, {
            transparentBackground: transparent, timeRange: exportSelection.timeRange,
          });
          if (!dataUrl) {
            $q.notify({ type: 'warning', message: t('graphUi.exportNotReady') });
            return;
          }
        } else if (content === 'legend') {
          const canvas = methods.buildLegendCanvas(transparent);
          if (!canvas) return;
          dataUrl = canvas.toDataURL(mimeType, 0.92);
        } else {
          const canvas = await methods.buildCombinedCanvas(transparent);
          if (!canvas) return;
          dataUrl = canvas.toDataURL(mimeType, 0.92);
        }

        await methods.saveImageFile(dataUrl, format, content);
      },
      saveImageFile: async (dataUrl: string, format: ExportFormat, kind: 'graph' | 'legend' | 'combined') => {
        const observationName =
          observation.sharedState.currentObservation?.name || 'graph';
        const safeName = (observationName.replace(/[<>:"/\\|?*]/g, '-').trim() || 'graph').slice(0, 100);
        const file = graphExportFile(format, dataUrl);
        const ext = file.extension;
        const kindSuffix = kind === 'combined' ? 'graph-legend' : kind;
        const fileName = `${safeName}-${kindSuffix}.${ext}`;

        const electronResult = await methods.saveImageViaElectron(file, fileName, format);
        if (electronResult === 'cancelled') {
          return;
        }
        if (electronResult === 'saved') {
          const whatLabel =
            kind === 'graph' ? t('graphUi.exportContentGraph')
            : kind === 'legend' ? t('graphUi.exportContentLegend')
            : t('graphUi.exportContentCombined');
          $q.notify({
            type: 'positive',
            message: t('graphUi.exportedFormat', { what: whatLabel, format: format.toUpperCase() }),
            timeout: 3000,
          });
          return;
        }

        const link = document.createElement('a');
        link.download = fileName;
        const url = URL.createObjectURL(file.blob);
        link.href = url;
        document.body.appendChild(link);
        try {
          link.click();
        } finally {
          link.remove();
          setTimeout(() => URL.revokeObjectURL(url), 1000);
        }

        const whatLabel =
          kind === 'graph' ? t('graphUi.exportContentGraph')
          : kind === 'legend' ? t('graphUi.exportContentLegend')
          : t('graphUi.exportContentCombined');
        $q.notify({
          type: 'positive',
          message: t('graphUi.exportedFormat', { what: whatLabel, format: format.toUpperCase() }),
          timeout: 3000,
        });
      },
      saveImageViaElectron: async (
        file: ReturnType<typeof graphExportFile>,
        fileName: string,
        format: ExportFormat,
      ): Promise<'saved' | 'cancelled' | 'unavailable'> => {
        if (!window.api?.showSaveDialog || !window.api.writeFile) {
          return 'unavailable';
        }
        const ext = file.extension;
        try {
          const dialogResult = await window.api.showSaveDialog({
            defaultPath: fileName,
            exportContext: 'graph',
            filters: [
              { name: format.toUpperCase(), extensions: [ext] },
              { name: t('dialogs.createObservation.allFiles'), extensions: ['*'] },
            ],
          });
          if (dialogResult.canceled || !dialogResult.filePath) {
            return 'cancelled';
          }
          const writeResult = await window.api.writeFile(
            dialogResult.filePath,
            file.data,
            { encoding: file.encoding },
          );
          if (!writeResult.success) {
            $q.notify({
              type: 'negative',
              message: t('graphUi.exportSaveFailed'),
            });
            return 'cancelled';
          }
          return 'saved';
        } catch (error) {
          console.error('Graph image export failed:', error);
          $q.notify({
            type: 'negative',
            message: t('graphUi.exportSaveFailed'),
          });
          return 'cancelled';
        }
      },
      /** Aperçu pendant le glissement de la réglette : pas de persistance. */
      previewTimeRange: (range: TimeBoundsMs | null) => {
        graph.setTimeRange(range, { preview: true });
      },
      /** Plage validée : appliquée puis persistée dans observation.meta. */
      setTimeRange: (range: TimeBoundsMs | null) => {
        graph.setTimeRange(range);
        // Une nouvelle plage repropose l'export de la plage visible.
        exportSelection.timeRange = 'visible';
        methods.persistTimeRange(range);
      },
      // Même pattern que persistAxisStretch : écriture de meta fusionnée et
      // ordonnée par la file partagée, l'affichage local a déjà changé.
      persistTimeRange: (range: TimeBoundsMs | null) => {
        const current = observation.sharedState.currentObservation;
        if (!current?.id) return;
        const graphTimeRange = serializeGraphTimeRange(
          range ? { start: range.startMs, end: range.endMs } : null,
        );
        observation.sharedState.currentObservation = {
          ...current,
          meta: { ...(current.meta ?? {}), graphTimeRange },
        } as typeof observation.sharedState.currentObservation;
        // La plage d'une autre chronique part tout de suite ; celle-ci remplace la précédente.
        if (pendingTimeRangePersist && String(pendingTimeRangePersist.id) !== String(current.id)) {
          flushTimeRangePersist();
        }
        if (pendingTimeRangePersist) clearTimeout(pendingTimeRangePersist.timer);
        pendingTimeRangePersist = {
          id: current.id,
          patch: { graphTimeRange },
          timer: setTimeout(flushTimeRangePersist, TIME_RANGE_PERSIST_DELAY_MS),
        };
      },
      retryDraw: () => {
        const pixiApp = graph.sharedState.pixiApp;
        if (!pixiApp) return;
        pixiApp.retryDraw();
      },
      syncCategoryDrawErrors: () => {
        const pixiApp = graph.sharedState.pixiApp;
        state.categoryDrawErrors = pixiApp?.lastDrawErrors ?? [];
      },
    };

    const onZoom = (newScale: number) => {
      state.zoomLevel = newScale;
    };

    const onDrawErrors = () => {
      methods.syncCategoryDrawErrors();
    };

    // Watch for zoom changes from mouse wheel or buttons via PixiApp events
    watch(
      () => graph.sharedState.pixiApp,
      (pixiApp, oldPixiApp) => {
        if (oldPixiApp) {
          oldPixiApp.events.off('zoom', onZoom);
          oldPixiApp.events.off('drawErrors', onDrawErrors);
        }
        if (pixiApp) {
          pixiApp.events.on('zoom', onZoom);
          pixiApp.events.on('drawErrors', onDrawErrors);
          state.zoomLevel = pixiApp.getZoomLevel();
          methods.syncCategoryDrawErrors();
        } else {
          state.categoryDrawErrors = [];
        }
      },
      { immediate: true }
    );

    // Cleanup on unmount
    onUnmounted(() => {
      flushTimeRangePersist();
      if (typeof window !== 'undefined') window.removeEventListener('pagehide', flushTimeRangePersist);
      if (graph.sharedState.pixiApp) {
        graph.sharedState.pixiApp.events.off('zoom', onZoom);
        graph.sharedState.pixiApp.events.off('drawErrors', onDrawErrors);
      }
    });

    // Restaure le format d'affichage du temps depuis observation.meta quand
    // une chronique est chargée (persisté par persistTimeDisplayFormat
    // ci-dessus). Contrairement à uiScale, il n'y a pas de préférence
    // appareil de repli : une chronique sans meta.timeDisplayFormat (ou une
    // valeur invalide) retombe explicitement sur Auto plutôt que de garder
    // le format de la chronique précédemment ouverte.
    watch(
      () => observation.sharedState.currentObservation?.meta?.timeDisplayFormat,
      (formatFromMeta) => {
        if (!observation.sharedState.currentObservation) return;
        const isValidFormat =
          typeof formatFromMeta === 'string' &&
          (Object.values(TimeDisplayFormatEnum) as string[]).includes(formatFromMeta);
        const nextFormat = isValidFormat
          ? (formatFromMeta as TimeDisplayFormatEnum)
          : TimeDisplayFormatEnum.Auto;
        timeDisplayFormat.value = nextFormat;
        graph.setTimeDisplayFormat(nextFormat);
      },
      { immediate: true }
    );

    // Restaure l'étirement des axes depuis observation.meta quand une
    // chronique est chargée (persisté par persistAxisStretch ci-dessus).
    // Même politique que timeDisplayFormat : pas de repli sur la chronique
    // précédemment ouverte, une valeur absente ou invalide retombe sur 1×.
    watch(
      () => [
        observation.sharedState.currentObservation?.meta?.graphXStretch,
        observation.sharedState.currentObservation?.meta?.graphYCompact,
      ] as const,
      ([xFromMeta, yFromMeta]) => {
        if (!observation.sharedState.currentObservation) return;
        const nextX = typeof xFromMeta === 'number' && Number.isFinite(xFromMeta) ? xFromMeta : 1;
        const nextY = typeof yFromMeta === 'number' && Number.isFinite(yFromMeta) ? yFromMeta : 1;
        axisStretch.x = nextX;
        axisStretch.y = nextY;
        graph.setAxisStretch({ x: nextX, y: nextY });
      },
      { immediate: true }
    );

    // Restaure la plage de temps visible depuis observation.meta à chaque
    // chronique (persistée par persistTimeRange). L'identifiant fait partie de
    // la source : une chronique sans plage ne garde pas celle de la précédente.
    watch(
      () => [
        observation.sharedState.currentObservation?.id,
        observation.sharedState.currentObservation?.meta?.graphTimeRange,
      ] as const,
      ([id, rangeFromMeta]) => {
        if (id === undefined || id === null) return;
        const range = normalizeGraphTimeRange(rangeFromMeta);
        graph.setTimeRange(range
          ? { startMs: range.start.getTime(), endMs: range.end.getTime() }
          : null);
      },
      { immediate: true }
    );

    watch(
      () => observation.sharedState.currentObservation,
      (current) => {
        if (!current) return;
        const options = graphRenderOptionsFromMeta(current.meta);
        Object.assign(axisLabels, { xAxisFontSize: options.xAxisFontSize,
          yAxisFontSize: options.yAxisFontSize, xAxisLabelOrientation: options.xAxisLabelOrientation });
        graph.setAxisLabelOptions(axisLabels);
        Object.assign(axisOptions, {
          graphAxisUnit: options.graphAxisUnit ?? 'auto',
          graphAxisOrigin: options.graphAxisOrigin ?? null,
          graphFriezeHeight: options.graphFriezeHeight ?? DEFAULT_GRAPH_FRIEZE_HEIGHT,
          graphFriezeLabels: options.graphFriezeLabels ?? 'off',
        });
        graph.setGraphOptions({
          ...axisOptions,
          categoryGroups: options.categoryGroups ?? [],
          drawOpenStates: options.drawOpenStates,
        });
      },
      { immediate: true },
    );

    const graphControlsDisabled = computed(
      () => !graph.sharedState.ready || graph.sharedState.loading,
    );

    // Computed property pour déterminer si le séparateur avant le reset est nécessaire
    const showSeparatorBeforeReset = computed(() => {
      // Le séparateur est nécessaire seulement s'il y a des boutons de zoom avant le reset
      return true; // Toujours vrai car il y a toujours les boutons zoom in/out avant
    });

    const hasReadingsAfterLastStop = computed(() => {
      const readings = observation.readings?.sharedState?.currentReadings ?? [];
      const normalized = readings.map((reading) => ({
        ...reading,
        dateTime:
          reading.dateTime instanceof Date ? reading.dateTime : new Date(reading.dateTime),
      }));
      return detectReadingsAfterLastStop(normalized);
    });

    const hasCategoryDrawErrors = computed(() => state.categoryDrawErrors.length > 0);

    const isTimeRangeActive = computed(() => graph.sharedState.effectiveTimeRange !== null);
    const timeRangeFieldMode = computed<'calendar' | 'chronometer'>(() =>
      observation.sharedState.currentObservation?.mode === ObservationModeEnum.Chronometer
        ? 'chronometer'
        : 'calendar');
    const isCalendarMode = computed(() => timeRangeFieldMode.value === 'calendar');
    const observationTimeZone = computed(() =>
      getObservationTimeZone(observation.sharedState.currentObservation?.meta));

    return {
      graph,
      canvasRef,
      state,
      exportSelection,
      exportFormatOptions,
      timeDisplayFormat,
      timeFormatOptions,
      axisStretch,
      axisLabels,
      axisOrientationOptions,
      axisOriginField,
      axisOptions,
      axisUnitOptions,
      friezeLabelOptions,
      isCalendarMode,
      methods,
      customization,
      plotEditingEnabled: plotEditing.enabled,
      props,
      graphControlsDisabled,
      showSeparatorBeforeReset,
      hasReadingsAfterLastStop,
      hasCategoryDrawErrors,
      isTimeRangeActive,
      timeRangeFieldMode,
      observationTimeZone,
      TimeDisplayFormatEnum,
    };
  },
});
</script>

<style scoped lang="scss">
.graph-shell {
  min-height: 0;
  min-width: 0;
}

.graph-header {
  flex-shrink: 0;
  background-color: rgba(255, 255, 255, 0.95);
  border-bottom: 1px solid rgba(0, 0, 0, 0.1);
}

.graph-plot-hint {
  flex-shrink: 0;
}

.graph-scope-warning {
  flex-shrink: 0;
  background-color: #fff8e1;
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

.zoom-controls {
  background-color: rgba(255, 255, 255, 0.9);
  border-radius: 4px;
  box-shadow: 0 2px 4px rgba(0, 0, 0, 0.1);
  padding: 4px;
  
  :deep(.q-separator--vertical) {
    height: 24px;
    margin: 0 4px;
    align-self: center;
  }
}
</style>
