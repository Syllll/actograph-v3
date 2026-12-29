<template>
  <!-- Outils et historique à gauche, vue et sortie à droite : une seule rangée. -->
  <div class="graph-header graph-bar row items-center no-wrap">
    <q-resize-observer @resize="onResize" />
    <graph-tools-bar :density="density" />
    <q-space />
    <div v-if="density !== 'small'" class="row items-center no-wrap">
      <q-btn
        v-for="action in zoomActions"
        :key="action.icon"
        flat
        dense
        class="graph-bar-btn"
        :icon="action.icon"
        :aria-label="action.label"
        :disable="action.disabled"
        @click="action.run"
      >
        <q-tooltip>{{ action.label }}</q-tooltip>
      </q-btn>
      <q-separator vertical class="graph-bar-separator" />
    </div>

    <graph-display-menu :density="density">
      <template #start>
        <template v-if="density === 'small'">
          <h3>{{ $t('graphTools.display.zoom') }}</h3>
          <div class="row items-center no-wrap">
            <q-btn
              v-for="action in zoomActions"
              :key="action.icon"
              flat
              dense
              class="graph-bar-btn"
              :icon="action.icon"
              :aria-label="action.label"
              :disable="action.disabled"
              @click="action.run"
            >
              <q-tooltip>{{ action.label }}</q-tooltip>
            </q-btn>
          </div>
        </template>
        <div class="graph-display-menu__value q-mt-sm">
          <span>{{ timeSlider.label }}</span><span>{{ timeSlider.value }} {{ timeSlider.unit }}</span>
        </div>
        <q-slider
          dense
          color="primary"
          :aria-label="timeSlider.label"
          :model-value="timeSlider.value"
          :min="timeSlider.min"
          :max="timeSlider.max"
          :step="timeSlider.step"
          @update:model-value="timeSlider.update"
        />
        <div class="graph-display-menu__value">
          <span>{{ $t('graphUi.friezeHeight') }}</span><span>{{ axisOptions.graphFriezeHeight }} px</span>
        </div>
        <q-slider
          dense
          color="primary"
          data-test="graph-frieze-height"
          :aria-label="$t('graphUi.friezeHeight')"
          :model-value="axisOptions.graphFriezeHeight"
          :min="12"
          :max="80"
          :step="2"
          @update:model-value="methods.setFriezeHeight"
        />
        <q-select
          class="q-mt-sm" dense outlined emit-value map-options options-dense
          data-test="graph-frieze-labels"
          :model-value="axisOptions.graphFriezeLabels"
          :options="friezeLabelOptions"
          :label="$t('graphUi.friezeLabels')"
          @update:model-value="methods.setFriezeLabels"
        />
        <q-select
          dense
          outlined
          emit-value
          map-options
          options-dense
          :model-value="timeDisplayFormat"
          :options="timeFormatOptions"
          :label="$t('graphUi.timeFormatLabel')"
          @update:model-value="methods.setTimeDisplayFormat"
        />
        <q-expansion-item
          class="graph-display-menu__fine"
          :label="$t('graphTools.display.fine')"
          :caption="$t(isCalendarMode ? 'graphTools.display.fineHint' : 'graphTools.display.fineHintText')"
          data-testid="graph-display-fine"
        >
          <div class="q-pt-sm">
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
              @update:model-value="methods.setAxisUnit"
            />
            <template v-if="isCalendarMode">
              <div class="text-caption q-mt-sm">{{ $t('graphUi.axisOriginLabel') }}</div>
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
            <template v-for="slider in fineSliders" :key="slider.label">
              <div class="graph-display-menu__value"><span>{{ slider.label }}</span><span>{{ slider.value }} {{ slider.unit }}</span></div>
              <q-slider
                dense
                color="primary"
                :aria-label="slider.label"
                :model-value="slider.value"
                :min="slider.min"
                :max="slider.max"
                :step="slider.step"
                @update:model-value="slider.update"
              />
            </template>
            <q-select
              class="q-mt-sm" dense outlined emit-value map-options options-dense
              :model-value="axisLabels.xAxisLabelOrientation" :options="axisOrientationOptions"
              :label="$t('graphUi.xAxisOrientation')"
              @update:model-value="methods.setAxisLabels({ xAxisLabelOrientation: $event })"
            />
            <q-btn
              flat
              dense
              no-caps
              color="primary"
              :label="$t('graphUi.axesReset')"
              class="full-width q-mt-md"
              @click="methods.resetAxes"
            />
          </div>
        </q-expansion-item>
      </template>
    </graph-display-menu>

    <q-btn
      flat
      dense
      no-caps
      no-wrap
      class="graph-bar-btn"
      icon="mdi-download"
      :label="density === 'small' ? undefined : $t('graphUi.exportMenuLabel')"
      :aria-label="$t('graphUi.exportMenuLabel')"
      data-testid="graph-export-menu"
    >
      <q-tooltip v-if="density === 'small'">{{ $t('graphUi.exportMenuLabel') }}</q-tooltip>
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
            v-if="exportSelection.content !== 'legend' && hasAnnotations"
            v-model="exportWithAnnotations"
            :label="$t('graphAnnotations.includeInExport')"
            data-testid="export-with-annotations"
            dense class="full-width q-mb-md"
          />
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
</template>

<script lang="ts">
import { computed, defineComponent, type PropType } from 'vue';
import { useI18n } from 'vue-i18n';
import GraphDisplayMenu from 'src/components/graph-tools/GraphDisplayMenu.vue';
import GraphToolsBar from 'src/components/graph-tools/GraphToolsBar.vue';
import { useBarDensity } from 'src/composables/graph-tools/use-bar-density';
import type { GraphSettings } from './use-graph-settings';

/** Largeurs de la barre, en px : icônes et libellés, puis libellés seuls. */
const LARGE_FROM = 920;
const MEDIUM_FROM = 765;

/**
 * Barre du graphe d'analyse, sur une rangée : outils et historique
 * (`GraphToolsBar`), zoom, « Affichage » (tous les réglages de lecture),
 * export. Pilote les réglages reçus (`useGraphSettings`).
 */
export default defineComponent({
  name: 'GraphToolbar',
  components: { GraphDisplayMenu, GraphToolsBar },
  props: {
    settings: { type: Object as PropType<GraphSettings>, required: true },
  },
  setup(props) {
    const { t } = useI18n();
    const { graphControlsDisabled, state, methods, axisStretch, shownStretchX, axisLabels } = props.settings;
    const zoomActions = computed(() => [
      { icon: 'mdi-minus', label: t('graphUi.tooltipZoomOut'), run: methods.zoomOut,
        disabled: graphControlsDisabled.value || state.zoomLevel <= 0.1 },
      { icon: 'mdi-plus', label: t('graphUi.tooltipZoomIn'), run: methods.zoomIn,
        disabled: graphControlsDisabled.value || state.zoomLevel >= 5 },
      { icon: 'mdi-fit-to-screen-outline', label: t('graphUi.tooltipResetView'), run: methods.resetView,
        disabled: graphControlsDisabled.value },
    ]);
    /** Réglage courant ; les autres sont dans « Réglages fins ». */
    const timeSlider = computed(() => (
      { label: t('graphUi.axisScaleXLabel'), value: shownStretchX.value, unit: '×', min: 0.5, max: 3, step: 0.25,
        update: methods.onAxisStretchXChange }
    ));
    const fineSliders = computed(() => [
      { label: t('graphUi.axisScaleYLabel'), value: axisStretch.y, unit: '×', min: 0.4, max: 1, step: 0.1,
        update: methods.onAxisStretchYChange },
      { label: t('graphUi.xAxisFontSize'), value: axisLabels.xAxisFontSize, unit: 'px', min: 10, max: 24, step: 1,
        update: (value: number | null) => methods.setAxisLabels({ xAxisFontSize: value }) },
      { label: t('graphUi.yAxisFontSize'), value: axisLabels.yAxisFontSize, unit: 'px', min: 10, max: 24, step: 1,
        update: (value: number | null) => methods.setAxisLabels({ yAxisFontSize: value }) },
    ]);
    return {
      ...props.settings,
      ...useBarDensity(LARGE_FROM, MEDIUM_FROM),
      zoomActions,
      timeSlider,
      fineSliders,
    };
  },
});
</script>
