<template>
  <div class="column q-gutter-md">
    <DCard bgColor="background">
      <DCardSection>
        <div class="text-h6 q-mb-xs">{{ t('statisticsUi.conditionalTitle') }}</div>
        <p class="text-body2 text-grey-7 q-mb-md">{{ t('statisticsUi.conditionalExample') }}</p>
        <div class="column q-gutter-md">
          <div class="column q-gutter-sm">
            <div class="text-subtitle2">{{ t('statisticsUi.step1Title') }}</div>
            <q-select
              v-model="state.targetCategoryId"
              :options="categoryOptions"
              option-label="label"
              option-value="value"
              emit-value
              map-options
              outlined
              dense
              :placeholder="t('statisticsUi.selectCategoryPlaceholder')"
              style="flex: 1;"
            />
          </div>

          <div v-if="state.targetCategoryId" class="column q-gutter-sm">
            <div class="text-subtitle2">{{ t('statisticsUi.step2Title') }}</div>
            <div class="text-body2 text-grey-7 q-mb-sm">
              {{ t('statisticsUi.step2Hint') }}
            </div>

            <div
              v-if="state.conditions.length > 1"
              class="row items-center q-gutter-sm"
            >
              <div class="text-body2">{{ t('statisticsUi.conditionOperatorLabel') }}</div>
              <q-select
                v-model="state.conditionOperator"
                :options="operatorOptions"
                option-label="label"
                option-value="value"
                emit-value
                map-options
                outlined
                dense
                style="min-width: 120px;"
              />
            </div>
            
            <div
              v-for="(condition, condIndex) in state.conditions"
              :key="condIndex"
              class="row items-center q-gutter-sm"
            >
              <q-select
                v-model="condition.observableName"
                :options="observableOptions"
                option-label="label"
                option-value="value"
                emit-value
                map-options
                outlined
                dense
                :placeholder="t('statisticsUi.observablePlaceholder')"
                style="flex: 1;"
              />
              <div class="text-body2">{{ t('statisticsUi.conditionIs') }}</div>
              <q-select
                v-model="condition.state"
                :options="stateOptions"
                option-label="label"
                option-value="value"
                emit-value
                map-options
                outlined
                dense
                style="min-width: 120px;"
              />
              <q-btn
                flat
                round
                dense
                icon="delete"
                color="negative"
                @click="methods.removeCondition(condIndex)"
                v-if="state.conditions.length > 0"
              />
            </div>

            <q-btn
              flat
              dense
              icon="add"
              :label="t('statisticsUi.addCondition')"
              @click="methods.addCondition"
              color="primary"
            />
          </div>

          <div class="row items-center justify-end q-mt-md">
            <q-btn
              color="primary"
              :label="t('statisticsUi.calculate')"
              @click="methods.calculateConditionalStatistics"
              :disable="!methods.canCalculate"
              :loading="statistics.sharedState.loading"
            />
          </div>
        </div>
      </DCardSection>
    </DCard>

    <div v-if="statistics.sharedState.loading" class="row justify-center q-pa-lg">
      <q-spinner color="primary" size="3em" />
    </div>

    <div v-else-if="statistics.sharedState.conditionalStatistics" class="column statistics-cards">
      <q-banner
        v-if="hasNoMatchingConditions"
        dense
        rounded
        class="readings-scope-warning"
      >
        <template #avatar>
          <q-icon name="warning" color="warning" />
        </template>
        {{ t('statisticsUi.conditionalNoMatchWarning') }}
      </q-banner>

      <DCard bgColor="background">
        <DCardSection>
          <div class="text-h6 q-mb-md">
            {{ t('statisticsUi.resultsForCategory') }}
            {{ statistics.sharedState.conditionalStatistics.targetCategory.categoryName }}
          </div>
          <div v-if="resultConditions.length > 0" class="text-body2 q-mb-md">
            <div>{{ filteredResultsIntroText }}</div>
            <div class="text-h6 text-primary">
              {{ filteredResultsValueText }}
            </div>
          </div>

          <div v-if="isContinuousCategory" class="q-mb-lg">
            <div class="text-subtitle2 q-mb-sm">
              {{ pieShareTitleText }}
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
            <div class="text-subtitle2 q-mb-sm">{{ barChartTitleText }}</div>
            <AmChartsBarChart
              :data="barChartData"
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
import { defineComponent, onMounted, reactive, computed, watch } from 'vue';
import { useI18n } from 'vue-i18n';
import { useStatistics } from 'src/composables/use-statistics';
import { useObservation } from 'src/composables/use-observation';
import { DCard, DCardSection } from '@lib-improba/components';
import {
  ConditionOperatorEnum,
  ObservableStateEnum,
  IConditionGroup,
  IObservableCondition,
} from '@services/observations/statistics.interface';
import {
  protocolService,
} from '@services/observations/protocol.service';
import {
  resolveCategoryGraphColor,
  resolveObservableChartColor,
} from '@services/observations/protocol-graph-preferences.utils';
import {
  buildCategoryPieChartColors,
  buildCategoryPieChartData,
  calculateUnaccountedPieDuration,
  filterAndSortPieChartObservables,
} from 'src/composables/use-statistics/category-pie-chart.utils';
import AmChartsPieChart from './AmChartsPieChart.vue';
import AmChartsBarChart from './AmChartsBarChart.vue';
import {
  buildConditionalObservableOptions,
  resolveCategoryIsContinuous,
} from 'src/composables/use-statistics/conditional-observable-options.utils';
import { describeConditions, sumTargetCategoryOccurrences } from 'src/composables/use-statistics/conditional-statistics.utils';

function formatOccurrenceCount(
  t: (key: string, values?: Record<string, unknown>) => string,
  n: number,
) {
  return n === 1
    ? t('statisticsUi.occurrenceCountOne', { count: n })
    : t('statisticsUi.occurrenceCountOther', { count: n });
}

export default defineComponent({
  name: 'ConditionalStatisticsView',
  components: {
    AmChartsPieChart,
    AmChartsBarChart,
  },
  setup() {
    const { t } = useI18n();
    const statistics = useStatistics();
    const observation = useObservation();

    const state = reactive({
      targetCategoryId: null as string | null,
      conditions: [] as IObservableCondition[],
      conditionOperator: ConditionOperatorEnum.AND as ConditionOperatorEnum,
    });

    const operatorOptions = computed(() => [
      { label: t('statisticsUi.operatorAnd'), value: ConditionOperatorEnum.AND },
      { label: t('statisticsUi.operatorOr'), value: ConditionOperatorEnum.OR },
    ]);

    const stateOptions = computed(() => [
      { label: t('statisticsUi.stateOn'), value: ObservableStateEnum.ON },
      { label: t('statisticsUi.stateOff'), value: ObservableStateEnum.OFF },
    ]);

    const observableOptions = computed(() => {
      if (!observation.protocol || !observation.protocol.sharedState) {
        return [];
      }
      const protocol = observation.protocol.sharedState.currentProtocol;
      if (!protocol || !protocol._items) {
        return [];
      }

      return buildConditionalObservableOptions(
        protocol._items,
        state.targetCategoryId,
      );
    });

    watch(
      () => [
        state.targetCategoryId,
        observableOptions.value.map((option) => option.value).join('\0'),
      ],
      () => {
        const validNames = new Set(
          observableOptions.value.map((option) => option.value),
        );
        for (const condition of state.conditions) {
          if (
            condition.observableName &&
            !validNames.has(condition.observableName)
          ) {
            condition.observableName = '';
          }
        }
      },
    );

    const categoryOptions = computed(() => {
      if (!observation.protocol || !observation.protocol.sharedState) {
        return [];
      }
      const protocol = observation.protocol.sharedState.currentProtocol;
      if (!protocol || !protocol._items) {
        return [];
      }

      return protocol._items
        .filter((item: any) => item.type === 'category')
        .map((item: any) => ({
          label: item.name,
          value: item.id,
        }));
    });

    // Le résultat affiché se décrit par sa propre demande : le formulaire a pu
    // changer depuis le calcul.
    const resultGroups = computed(() =>
      statistics.sharedState.conditionalStatistics?.conditions ?? []);
    const resultConditions = computed(() =>
      resultGroups.value.flatMap(({ observables }) => observables));
    const resultCategoryId = computed(() =>
      statistics.sharedState.conditionalStatistics?.targetCategory?.categoryId ?? '');

    const isContinuousCategory = computed(() => {
      if (!resultCategoryId.value || !observation.protocol?.sharedState?.currentProtocol) {
        return true;
      }

      const protocol = observation.protocol.sharedState.currentProtocol;
      const items = protocolService.parseProtocolItems(protocol);
      return resolveCategoryIsContinuous(items, resultCategoryId.value);
    });

    const hasNoMatchingConditions = computed(() => {
      if (resultConditions.value.length === 0) {
        return false;
      }

      // Conditions are always drawn from continuous categories, so filteredDuration
      // reflects whether any matching time window exists. Pauses exclues, une
      // condition valide seulement pendant une pause a une durée nulle, mais ses
      // occurrences comptent : le résultat n'est pas vide.
      const result = statistics.sharedState.conditionalStatistics;
      return (result?.filteredDuration || 0) === 0 &&
        !result?.targetCategory?.observables?.some((obs) => obs.onCount > 0);
    });

    const methods = {
      addCondition: () => {
        state.conditions.push({
          observableName: '',
          state: ObservableStateEnum.ON,
        });
      },

      removeCondition: (index: number) => {
        state.conditions.splice(index, 1);
      },

      get canCalculate(): boolean {
        if (!state.targetCategoryId) {
          return false;
        }

        for (const condition of state.conditions) {
          if (!condition.observableName) {
            return false;
          }
        }

        return true;
      },

      calculateConditionalStatistics: async () => {
        if (!methods.canCalculate || !state.targetCategoryId) {
          return;
        }

        try {
          const conditionGroups: IConditionGroup[] = state.conditions.length > 0
            ? [
                {
                  observables: state.conditions.map((condition) => ({ ...condition })),
                  operator: state.conditionOperator,
                },
              ]
            : [];

          await statistics.methods.loadConditionalStatistics({
            conditionGroups,
            groupOperator: ConditionOperatorEnum.AND,
            targetCategoryId: state.targetCategoryId,
          });
        } catch (error) {
          console.error('Failed to calculate conditional statistics:', error);
        }
      },
    };

    /**
     * Retour sur l'onglet : les relevés ou le protocole ont pu changer. La
     * dernière demande revient dans le formulaire et se recalcule ; si elle ne
     * tient plus (catégorie ou observable supprimé), son résultat disparaît.
     */
    const restoreLastRequest = async () => {
      const request = statistics.sharedState.lastConditionalRequest;
      statistics.sharedState.conditionalStatistics = null;
      if (!request) return;
      const [group] = request.conditionGroups;
      state.targetCategoryId = request.targetCategoryId;
      const names = new Set(observableOptions.value.map(({ value }) => value));
      const conditions = group?.observables ?? [];
      if (
        !categoryOptions.value.some(({ value }: { value: string }) => value === request.targetCategoryId) ||
        !conditions.every(({ observableName }) => names.has(observableName))
      ) {
        state.targetCategoryId = null;
        statistics.sharedState.lastConditionalRequest = null;
        return;
      }
      state.conditions = conditions.map((condition) => ({ ...condition }));
      state.conditionOperator = group?.operator ?? ConditionOperatorEnum.AND;
      await methods.calculateConditionalStatistics();
    };

    onMounted(restoreLastRequest);

    const conditionNames = computed(() =>
      resultConditions.value.map((condition) => condition.observableName).filter(Boolean),
    );

    // Un diagramme d'occurrences compte des évènements, il n'a pas de durée :
    // l'intro doit donc annoncer un nombre d'occurrences (pas "Durée totale ...")
    // quand la catégorie cible est ponctuelle, comme pour le titre du camembert.
    const filteredResultsIntroText = computed(() => {
      const keyPrefix = isContinuousCategory.value ? 'filteredDurationIntro' : 'filteredOccurrenceIntro';
      const names = conditionNames.value;

      if (names.length === 0) {
        return t(`statisticsUi.${keyPrefix}`);
      }

      if (names.length === 1) {
        return t(`statisticsUi.${keyPrefix}Single`, { condition: names[0] });
      }

      return t(`statisticsUi.${keyPrefix}Multiple`, { conditions: names.join(', ') });
    });

    const totalOccurrenceCount = computed(() =>
      sumTargetCategoryOccurrences(
        statistics.sharedState.conditionalStatistics?.targetCategory?.observables,
      ),
    );

    const filteredResultsValueText = computed(() => {
      if (isContinuousCategory.value) {
        return statistics.methods.formatDuration(
          statistics.sharedState.conditionalStatistics?.filteredDuration || 0,
        );
      }
      return formatOccurrenceCount(t, totalOccurrenceCount.value);
    });

    const pieShareTitleText = computed(() => {
      const stats = statistics.sharedState.conditionalStatistics;
      const categoryName = stats?.targetCategory?.categoryName || '';
      const conditionSummary = describeConditions(resultGroups.value, t);

      return conditionSummary
        ? t('statisticsUi.pieShareTitle', {
            conditions: conditionSummary,
            category: categoryName,
          })
        : t('statisticsUi.pieShareTitleNoObservable', { category: categoryName });
    });

    // L'histogramme compte des évènements (occurrences), pas des durées :
    // il garde ce sens quel que soit le type de la catégorie cible. La
    // répartition en durée reste du ressort du camembert (catégories continues).
    const barChartTitleText = computed(() => t('statisticsUi.categoryOccurrencesChartTitle'));

    const unaccountedPieDuration = computed(() => {
      const stats = statistics.sharedState.conditionalStatistics;
      return stats?.targetCategory ? calculateUnaccountedPieDuration(stats.targetCategory) : 0;
    });

    const pieChartData = computed(() => {
      const stats = statistics.sharedState.conditionalStatistics;
      if (!stats || !stats.targetCategory || !stats.targetCategory.observables) {
        return [];
      }

      return buildCategoryPieChartData(stats.targetCategory, {
        unaccountedSegmentLabel: t('statisticsUi.unaccountedSegmentLabel'),
        formatDuration: statistics.methods.formatDuration,
      });
    });

    const pieChartColors = computed(() => {
      const stats = statistics.sharedState.conditionalStatistics;
      const protocol = observation.protocol?.sharedState?.currentProtocol;
      const categoryId = resultCategoryId.value;
      const observables = filterAndSortPieChartObservables(
        stats?.targetCategory?.observables || [],
      );
      const resolvedColors = observables.map((obs) =>
        resolveObservableChartColor(obs.observableId, categoryId, protocol),
      );

      return buildCategoryPieChartColors(resolvedColors, unaccountedPieDuration.value > 0);
    });

    /** Sous le camembert : ce que deviennent les pauses et le temps entre les séances de la fenêtre filtrée. */
    const setAsideTimeCaptions = computed(() =>
      statistics.methods.describeSetAsideTime(statistics.sharedState.conditionalStatistics?.targetCategory));

    // Une seule liste triée sert de source à la fois pour les barres et
    // leurs couleurs, afin qu'elles restent alignées après le tri.
    const barChartRows = computed(() => {
      const stats = statistics.sharedState.conditionalStatistics;
      if (!stats || !stats.targetCategory || !stats.targetCategory.observables) {
        return [];
      }

      const protocol = observation.protocol?.sharedState?.currentProtocol;
      const categoryId = resultCategoryId.value;

      return stats.targetCategory.observables
        .map((obs, index) => ({ obs, index }))
        .filter(({ obs }) => obs.onCount > 0)
        .map(({ obs, index }) => ({
          label: obs.observableName,
          value: obs.onCount || 0,
          formattedValue: formatOccurrenceCount(t, obs.onCount || 0),
          color: resolveObservableChartColor(obs.observableId, categoryId, protocol),
          index,
        }))
        .sort((a, b) => (b.value !== a.value ? b.value - a.value : b.index - a.index));
    });

    const barChartData = computed(() =>
      barChartRows.value.map(({ label, value, formattedValue, color }) => ({
        label,
        value,
        formattedValue,
        color,
      })),
    );

    const barChartColors = computed(() => {
      return resolveCategoryGraphColor(
        resultCategoryId.value,
        observation.protocol?.sharedState?.currentProtocol,
      );
    });

    return {
      t,
      statistics,
      observation,
      state,
      operatorOptions,
      stateOptions,
      observableOptions,
      categoryOptions,
      methods,
      filteredResultsIntroText,
      filteredResultsValueText,
      pieShareTitleText,
      barChartTitleText,
      pieChartData,
      pieChartColors,
      setAsideTimeCaptions,
      barChartData,
      barChartColors,
      isContinuousCategory,
      resultConditions,
      hasNoMatchingConditions,
    };
  },
});
</script>

<style scoped lang="scss">
.readings-scope-warning {
  border: 1px solid var(--line);
  background: var(--tint);
}
</style>
