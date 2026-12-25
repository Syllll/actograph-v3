<template>
  <div class="column q-gutter-md">
    <div v-if="statistics.sharedState.loading" class="row justify-center q-pa-lg">
      <q-spinner color="primary" size="3em" />
    </div>

    <div v-else-if="statistics.sharedState.error" class="text-negative q-pa-md">
      {{ t('statisticsUi.errorPrefix') }} {{ statistics.sharedState.error }}
    </div>

    <div v-else-if="statistics.sharedState.generalStatistics" class="column q-gutter-md">
      <DCard bgColor="background">
        <DCardSection>
          <div class="text-h6 q-mb-md">{{ t('statisticsUi.generalSectionTitle') }}</div>
          
          <q-table
            :rows="tableRows"
            :columns="tableColumns"
            row-key="label"
            flat
            bordered
            :rows-per-page-options="[0]"
            hide-pagination
          />
        </DCardSection>
      </DCard>

      <DCard v-if="statistics.sharedState.generalStatistics.categories.length > 0" bgColor="background">
        <DCardSection>
          <div class="row items-center justify-between q-mb-md">
            <div class="text-h6">
              {{ showGroups ? $t('statisticsUi.generalPerGroupTitle') : $t('statisticsUi.generalPerCategoryTitle') }}
            </div>
            <q-btn-toggle
              v-if="statistics.computedState.hasCategoryGroups.value"
              v-model="statistics.sharedState.generalBreakdown"
              dense
              no-caps
              unelevated
              toggle-color="primary"
              :options="breakdownOptions"
              data-test="statistics-breakdown-toggle"
            />
          </div>

          <q-markup-table v-if="showGroups" flat bordered dense data-test="statistics-group-table">
            <thead>
              <tr>
                <th class="text-left">{{ $t('statisticsUi.colGroup') }}</th>
                <th class="text-right">{{ t('statisticsUi.colCoveredDuration') }}</th>
                <th class="text-right">{{ t('statisticsUi.colCoveredPercentage') }}</th>
                <th class="text-right">{{ t('statisticsUi.colOccurrences') }}</th>
              </tr>
            </thead>
            <tbody>
              <tr
                v-for="row in groupRows"
                :key="row.key"
                :class="row.kind === 'group' ? 'statistics-group-row' : 'statistics-group-detail-row'"
              >
                <td class="text-left" :class="{ 'q-pl-lg': row.kind === 'category' }">{{ row.name }}</td>
                <td class="text-right">{{ row.duration }}</td>
                <td class="text-right">{{ row.percentage }}</td>
                <td class="text-right">{{ row.onCount }}</td>
              </tr>
            </tbody>
          </q-markup-table>

          <q-table
            v-else
            :rows="categoryRows"
            :columns="categoryColumns"
            row-key="categoryId"
            flat
            bordered
            :rows-per-page-options="[0]"
            hide-pagination
          />
        </DCardSection>
      </DCard>
    </div>
  </div>
</template>

<script lang="ts">
import { defineComponent, computed } from 'vue';
import { useI18n } from 'vue-i18n';
import { useStatistics } from 'src/composables/use-statistics';
import { buildGroupStatisticsRows } from 'src/composables/use-statistics/group-statistics.utils';
import {
  buildGeneralMetricRows,
  formatCategorySummaryDuration,
} from 'src/composables/use-statistics/statistics-export.utils';
import { resolveCategoryIsContinuous } from 'src/composables/use-statistics/conditional-observable-options.utils';
import { useObservation } from 'src/composables/use-observation';
import { protocolService } from '@services/observations/protocol.service';
import { DCard, DCardSection } from '@lib-improba/components';

export default defineComponent({
  name: 'GeneralStatisticsView',
  setup() {
    const { t } = useI18n();
    const statistics = useStatistics();
    const observation = useObservation();

    /** Une catégorie ponctuelle n'a pas de durée : « — » plutôt que « 0 j ». */
    const categoryIsContinuous = (categoryId: string): boolean => {
      const protocol = observation.protocol?.sharedState?.currentProtocol;
      return protocol
        ? resolveCategoryIsContinuous(protocolService.parseProtocolItems(protocol), categoryId)
        : true;
    };

    const tableColumns = computed(() => [
      {
        name: 'label',
        label: t('statisticsUi.colMetric'),
        field: 'label',
        align: 'left' as const,
      },
      {
        name: 'value',
        label: t('statisticsUi.colValue'),
        field: 'value',
        align: 'right' as const,
      },
    ]);

    const categoryColumns = computed(() => [
      {
        name: 'categoryName',
        label: t('statisticsUi.colCategory'),
        field: 'categoryName',
        align: 'left' as const,
      },
      {
        name: 'activeObservablesCount',
        label: t('statisticsUi.colActiveObservables'),
        field: 'activeObservablesCount',
        align: 'center' as const,
      },
      {
        name: 'totalDuration',
        label: t('statisticsUi.colTotalDuration'),
        field: 'totalDuration',
        align: 'right' as const,
        format: (val: number, row: { categoryId: string; totalDuration: number }) =>
          formatCategorySummaryDuration(row, statistics.methods.formatDuration, t, categoryIsContinuous),
      },
    ]);

    const tableRows = computed(() => {
      const stats = statistics.sharedState.generalStatistics;
      return stats
        ? buildGeneralMetricRows(
            stats,
            t,
            statistics.methods.formatDuration,
            statistics.computedState.pausesCounted.value,
            statistics.computedState.sessionGapsCounted.value,
          )
        : [];
    });

    const categoryRows = computed(() => {
      const stats = statistics.sharedState.generalStatistics;
      if (!stats) {
        return [];
      }

      return stats.categories.map((cat) => ({
        categoryId: cat.categoryId,
        categoryName: cat.categoryName,
        activeObservablesCount: cat.activeObservablesCount,
        totalDuration: cat.totalDuration,
      }));
    });

    const showGroups = computed(() =>
      statistics.sharedState.generalBreakdown === 'group' &&
      statistics.computedState.hasCategoryGroups.value);

    const breakdownOptions = computed(() => [
      { label: t('statisticsUi.breakdownByCategory'), value: 'category' },
      { label: t('statisticsUi.breakdownByGroup'), value: 'group' },
    ]);

    const groupRows = computed(() => buildGroupStatisticsRows(
      statistics.sharedState.generalStatistics?.groups ?? [],
      {
        formatDuration: statistics.methods.formatDuration,
        ungroupedLabel: t('statisticsUi.ungroupedLabel'),
      },
    ));

    return {
      t,
      statistics,
      showGroups,
      breakdownOptions,
      groupRows,
      tableColumns,
      categoryColumns,
      tableRows,
      categoryRows,
    };
  },
});
</script>

<style scoped lang="scss">
.statistics-group-row td {
  font-weight: 600;
}

.statistics-group-detail-row td {
  color: var(--q-grey-8, #616161);
}
</style>
