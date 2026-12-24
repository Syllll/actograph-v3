<template>
  <!-- Header avec contrôles de zoom -->
  <div class="graph-header row items-center justify-end q-pa-sm">
    <graph-tools-bar class="graph-header__tools" />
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
  </div>
</template>

<script lang="ts">
import { defineComponent, type PropType } from 'vue';
import GraphToolsBar from 'src/components/graph-tools/GraphToolsBar.vue';
import type { GraphSettings } from './use-graph-settings';

/**
 * Barre d'outils du graphe d'analyse : outils (`GraphToolsBar`), zoom, format
 * du temps, unité de l'axe, menu Axes, export. Pilote les réglages reçus (`useGraphSettings`).
 */
export default defineComponent({
  name: 'GraphToolbar',
  components: { GraphToolsBar },
  props: {
    settings: { type: Object as PropType<GraphSettings>, required: true },
  },
  setup(props) {
    // Mêmes noms que les réglages : le gabarit est celui d'avant l'extraction.
    return { ...props.settings };
  },
});
</script>

<style scoped lang="scss">
.graph-header {
  flex-shrink: 0;
  gap: 8px;
  background-color: rgba(255, 255, 255, 0.95);
  border-bottom: 1px solid rgba(0, 0, 0, 0.1);
}

.graph-header__tools {
  margin-right: auto;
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
