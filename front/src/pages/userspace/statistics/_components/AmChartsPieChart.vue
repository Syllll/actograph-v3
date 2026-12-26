<template>
  <div class="relative-position" :style="{ width: '100%', height: height + 'px' }">
    <div ref="chartContainer" class="fit chart-sheet"></div>
    <div v-if="!hasData" class="absolute-center text-body2 chart-no-data" data-test="chart-no-data">
      {{ t('statisticsUi.chartNoData') }}
    </div>
    <q-btn
      v-else
      flat
      round
      dense
      color="grey-8"
      icon="mdi-download"
      class="absolute chart-export-btn"
    >
      <q-tooltip>{{ t('graphUi.exportMenuLabel') }}</q-tooltip>
      <q-menu anchor="bottom right" self="top right" :offset="[0, 8]">
        <div class="q-pa-md" style="min-width: 220px">
          <div class="text-weight-medium q-mb-sm">{{ t('graphUi.exportSectionFormat') }}</div>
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
          <q-btn
            color="primary"
            no-caps
            unelevated
            icon="mdi-download"
            :label="t('graphUi.exportAction')"
            class="full-width"
            v-close-popup
            @click="runExport"
          />
        </div>
      </q-menu>
    </q-btn>
  </div>
</template>

<script lang="ts">
import { computed, defineComponent, ref, onMounted, onUnmounted, watch, PropType } from 'vue';
import { useI18n } from 'vue-i18n';
import { useAppResume, onChartsRefresh } from 'src/composables/use-app-resume';
import { useChartImageExport } from 'src/composables/use-chart-image-export';
import { isElementVisible } from 'src/utils/dom.utils';
import * as am5 from '@amcharts/amcharts5';
import * as am5percent from '@amcharts/amcharts5/percent';
import * as am5exporting from '@amcharts/amcharts5/plugins/exporting';
import am5themes_Animated from '@amcharts/amcharts5/themes/Animated';

export default defineComponent({
  name: 'AmChartsPieChart',
  props: {
    data: {
      type: Array as PropType<Array<{ label: string; value: number; durationLabel: string }>>,
      required: true,
    },
    colors: {
      type: Array as PropType<string[]>,
      required: true,
    },
    height: {
      type: Number,
      default: 400,
    },
  },
  setup(props) {
    /** Sans aucune durée, une part unique afficherait « 100 % » : le diagramme le dit en clair. */
    const hasData = computed(() => (props.data ?? []).some((slice) => slice.value > 0));

    const { t, locale } = useI18n();
    const chartContainer = ref<HTMLElement | null>(null);
    let root: am5.Root | null = null;
    let chart: am5percent.PieChart | null = null;
    let exporting: am5exporting.Exporting | null = null;

    const disposeChart = () => {
      root?.dispose();
      root = null;
      chart = null;
      exporting = null;
    };

    const createChart = () => {
      if (!chartContainer.value) {
        return;
      }

      // Dispose existing chart if any
      disposeChart();
      if (!hasData.value) {
        return;
      }

      // Create root element
      root = am5.Root.new(chartContainer.value);

      // Set theme
      root.setThemes([am5themes_Animated.new(root)]);

      // Create chart
      chart = root.container.children.push(
        am5percent.PieChart.new(root, {
          layout: root.verticalLayout,
        })
      );

      // Create series
      const series = chart.series.push(
        am5percent.PieSeries.new(root, {
          valueField: 'value',
          categoryField: 'label',
        })
      );

      // Configure colors
      const colorSet = am5.ColorSet.new(root, {
        colors: props.colors.map((color) => am5.color(color)),
      });
      series.set('colors', colorSet);

      // Set data
      series.data.setAll(props.data);

      // Add labels
      series.labels.template.setAll({
        text: '{category}: {valuePercentTotal.formatNumber(\'#.0\')}%',
        fontSize: 12,
      });

      // Match legend value format to slice label format (1 decimal)
      series.set('legendValueText', '{valuePercentTotal.formatNumber(\'#.0\')}%');

      // Add tooltip
      series.slices.template.setAll({
        tooltipText: '{category}: {valuePercentTotal.formatNumber(\'#.0\')}% ({durationLabel})',
        stroke: am5.color('#fff'),
        strokeWidth: 2,
      });

      // Add legend
      const legend = chart.children.push(
        am5.Legend.new(root, {
          centerX: am5.percent(50),
          x: am5.percent(50),
          marginTop: 15,
          marginBottom: 15,
        })
      );

      legend.data.setAll(series.dataItems);

      exporting = am5exporting.Exporting.new(root, {
        filePrefix: 'graphique-statistiques',
      });
    };

    const updateChart = () => {
      if (!chart || !root || !hasData.value) {
        createChart();
        return;
      }

      const series = chart.series.getIndex(0) as am5percent.PieSeries | undefined;
      if (series) {
        series.data.setAll(props.data);

        // Update legend
        const legend = chart.children.getIndex(0) as am5.Legend | undefined;
        if (legend) {
          legend.data.setAll(series.dataItems);
        }
      }
    };

    const refreshChartIfVisible = () => {
      if (!isElementVisible(chartContainer.value)) {
        return;
      }
      createChart();
    };

    const { exportSelection, exportFormatOptions, runExport } = useChartImageExport(
      () => exporting,
    );

    let unsubscribeChartsRefresh: (() => void) | null = null;

    onMounted(() => {
      createChart();
      unsubscribeChartsRefresh = onChartsRefresh(refreshChartIfVisible);
    });

    useAppResume(refreshChartIfVisible);

    onUnmounted(() => {
      unsubscribeChartsRefresh?.();
      disposeChart();
    });

    watch(
      () => props.data,
      () => {
        updateChart();
      },
      { deep: true }
    );

    watch(
      () => props.colors,
      () => {
        if (chart && root) {
          const series = chart.series.getIndex(0) as am5percent.PieSeries | undefined;
          if (series && props.colors.length > 0) {
            const colorSet = am5.ColorSet.new(root, {
              colors: props.colors.map((color) => am5.color(color)),
            });
            series.set('colors', colorSet);
          }
        }
      },
      { deep: true }
    );

    watch(locale, () => {
      updateChart();
    });

    return {
      t,
      hasData,
      chartContainer,
      exportSelection,
      exportFormatOptions,
      runExport,
    };
  },
});
</script>

<style scoped lang="scss">
// Comme le graphe et comme l'image exportée : une feuille blanche, dans les deux thèmes.
.body--dark .chart-sheet {
  border-radius: 4px;
  background: #fff;
}

.chart-no-data {
  color: #586474;
}

// Posé sur la feuille blanche, dans les deux thèmes.
.body--dark .chart-sheet + .q-btn {
  color: #586474 !important;
}

.chart-export-btn {
  top: 0;
  right: 0;
  z-index: 5;
}
</style>

