<template>
  <div class="column q-gutter-md">
    <DCard bgColor="background">
      <DCardSection>
        <div class="text-h6 q-mb-md">{{ $t('statisticsUi.categoryPickerTitle') }}</div>
        <q-select
          v-model="state.selectedCategoryId"
          :options="categoryOptions"
          option-label="label"
          option-value="value"
          emit-value
          map-options
          outlined
          dense
          :placeholder="$t('statisticsUi.selectCategoryPlaceholder')"
          @update:model-value="methods.loadCategoryStatistics"
        />
      </DCardSection>
    </DCard>

    <div v-if="statistics.sharedState.loading" class="row justify-center q-pa-lg">
      <q-spinner color="primary" size="3em" />
    </div>

    <div v-else-if="statistics.sharedState.categoryStatistics" class="column statistics-cards">
      <DCard bgColor="background">
        <DCardSection>
          <div class="text-h6 q-mb-md">
            {{ t('statisticsUi.categoryStatsHeading', {
              name: statistics.sharedState.categoryStatistics.categoryName,
            }) }}
          </div>

          <div v-if="isContinuousCategory" class="q-mb-lg">
            <div class="text-subtitle2 q-mb-sm">
              {{ $t('statisticsUi.categoryOnTimePieTitle') }}
            </div>
            <AmChartsPieChart
              :data="pieChartData"
              :colors="pieChartColors"
              :height="400"
            />
            <div
              v-for="caption in setAsideTimeCaptions"
              :key="caption"
              class="text-caption text-grey-7 q-mt-xs"
              data-test="set-aside-time-caption"
            >
              {{ caption }}
            </div>
          </div>

          <div>
            <div class="text-subtitle2 q-mb-sm">{{ t('statisticsUi.categoryOccurrencesChartTitle') }}</div>
            <AmChartsBarChart
              :data="occurrencesBarChartData"
              :colors="barChartColors"
              :height="400"
              :integer-axis="true"
            />
          </div>
        </DCardSection>
      </DCard>
    </div>
  </div>
</template>

<script lang="ts">
import { defineComponent, reactive, computed, watch } from 'vue';
import { useI18n } from 'vue-i18n';
import { useStatistics } from 'src/composables/use-statistics';
import { useObservation } from 'src/composables/use-observation';
import { DCard, DCardSection } from '@lib-improba/components';
import {
  ProtocolItemActionEnum,
  protocolService,
} from '@services/observations/protocol.service';
import {
  buildCategoryPieChartColors,
  buildCategoryPieChartData,
  calculateUnaccountedPieDuration,
  filterAndSortPieChartObservables,
} from 'src/composables/use-statistics/category-pie-chart.utils';
import {
  resolveCategoryGraphColor,
  resolveObservableChartColor,
} from '@services/observations/protocol-graph-preferences.utils';
import AmChartsPieChart from './AmChartsPieChart.vue';
import AmChartsBarChart from './AmChartsBarChart.vue';

function formatOccurrenceCount(t: (key: string, values?: Record<string, unknown>) => string, n: number) {
  return n === 1
    ? t('statisticsUi.occurrenceCountOne', { count: n })
    : t('statisticsUi.occurrenceCountOther', { count: n });
}

export default defineComponent({
  name: 'CategoryStatisticsView',
  components: {
    AmChartsPieChart,
    AmChartsBarChart,
  },
  setup() {
    const { t } = useI18n();
    const statistics = useStatistics();
    const observation = useObservation();

    const state = reactive({
      selectedCategoryId: null as string | null,
    });

    const categoryOptions = computed(() => {
      if (!observation.protocol || !observation.protocol.sharedState) {
        return [];
      }
      const protocol = observation.protocol.sharedState.currentProtocol;
      if (!protocol || !protocol._items) {
        return [];
      }

      return protocol._items
        .filter(
          (item: { type?: string; id?: string }) =>
            item.type === 'category' && typeof item.id === 'string',
        )
        .map((item: { name?: string; id: string }) => ({
          label: item.name ?? '',
          value: item.id,
        }));
    });

    const methods = {
      loadCategoryStatistics: async () => {
        if (state.selectedCategoryId) {
          try {
            await statistics.methods.loadCategoryStatistics(
              state.selectedCategoryId,
            );
          } catch (error) {
            console.error('Failed to load category statistics:', error);
          }
        }
      },
    };

    // Une première catégorie est toujours montrée. D'une chronique à l'autre, cette vue
    // peut rester en place, et le protocole arrive avant la chronique elle-même.
    watch(
      [categoryOptions, () => observation.sharedState.currentObservation?.id] as const,
      ([options, observationId], [, previousId]) => {
        if (!observationId) return;
        const known = options.some(({ value }) => value === state.selectedCategoryId);
        if (known && observationId === previousId) return;
        if (!known) state.selectedCategoryId = options[0]?.value ?? null;
        void methods.loadCategoryStatistics();
      },
      { immediate: true },
    );

    // Shared by pieChartData (to decide whether to push the segment) and
    // pieChartColors (to decide whether to append its color), so the two
    // arrays can't drift out of sync by recomputing this independently.
    const unaccountedPieDuration = computed(() => {
      const stats = statistics.sharedState.categoryStatistics;
      return stats ? calculateUnaccountedPieDuration(stats) : 0;
    });

    const pieChartData = computed(() => {
      const stats = statistics.sharedState.categoryStatistics;
      if (!stats) {
        return [];
      }

      return buildCategoryPieChartData(stats, {
        unaccountedSegmentLabel: t('statisticsUi.unaccountedSegmentLabel'),
        formatDuration: statistics.methods.formatDuration,
      });
    });

    const pieChartColors = computed(() => {
      const stats = statistics.sharedState.categoryStatistics;
      const protocol = observation.protocol?.sharedState?.currentProtocol;
      const categoryId = state.selectedCategoryId;
      const observables = filterAndSortPieChartObservables(stats?.observables || []);
      const resolvedColors = observables.map((obs) =>
        resolveObservableChartColor(obs.observableId, categoryId ?? '', protocol),
      );

      return buildCategoryPieChartColors(resolvedColors, unaccountedPieDuration.value > 0);
    });

    /** Sous le camembert : ce que deviennent les pauses et le temps entre les séances, avec leur durée. */
    const setAsideTimeCaptions = computed(() =>
      statistics.methods.describeSetAsideTime(statistics.sharedState.categoryStatistics));

    const isContinuousCategory = computed(() => {
      if (!state.selectedCategoryId || !observation.protocol?.sharedState?.currentProtocol) {
        return true;
      }

      const protocol = observation.protocol.sharedState.currentProtocol;
      const items = protocolService.parseProtocolItems(protocol);

      const findCategory = (nodes: unknown[]): unknown => {
        for (const item of nodes) {
          const node = item as { type?: string; id?: string; children?: unknown[] };
          if (node.type === 'category' && node.id === state.selectedCategoryId) {
            return item;
          }
          if (node.children) {
            const found = findCategory(node.children);
            if (found) return found;
          }
        }
        return null;
      };

      const category = findCategory(items) as { action?: string } | null;
      if (!category) {
        return true;
      }

      return !category.action || category.action === ProtocolItemActionEnum.Continuous;
    });

    // Une seule liste triée sert de source à la fois pour les barres et
    // leurs couleurs, afin qu'elles restent alignées après le tri.
    const occurrencesBarChartRows = computed(() => {
      const stats = statistics.sharedState.categoryStatistics;
      if (!stats || !stats.observables || stats.observables.length === 0) {
        return [];
      }

      const protocol = observation.protocol?.sharedState?.currentProtocol;
      const categoryId = state.selectedCategoryId ?? '';

      return stats.observables
        .map((obs, index) => ({ obs, index }))
        .filter(({ obs }) => obs.onCount > 0)
        .map(({ obs, index }) => {
          const c = obs.onCount || 0;
          return {
            label: obs.observableName,
            value: c,
            formattedValue: formatOccurrenceCount(t, c),
            color: resolveObservableChartColor(obs.observableId, categoryId, protocol),
            index,
          };
        })
        .sort((a, b) => (b.value !== a.value ? b.value - a.value : b.index - a.index));
    });

    const occurrencesBarChartData = computed(() =>
      occurrencesBarChartRows.value.map(({ label, value, formattedValue, color }) => ({
        label,
        value,
        formattedValue,
        color,
      })),
    );

    // Fallback fill for AmChartsBarChart when a row has no resolved color.
    const barChartColors = computed(() => {
      return resolveCategoryGraphColor(
        state.selectedCategoryId,
        observation.protocol?.sharedState?.currentProtocol,
      );
    });

    return {
      t,
      statistics,
      observation,
      state,
      categoryOptions,
      methods,
      pieChartData,
      pieChartColors,
      setAsideTimeCaptions,
      occurrencesBarChartData,
      barChartColors,
      isContinuousCategory,
    };
  },
});
</script>
