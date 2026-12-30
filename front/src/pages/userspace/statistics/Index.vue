<template>
  <DPage>
    <template #header><chronicle-header /></template>
    <unmatched-readings-banner analysis class="q-ma-sm" />
    <div v-if="!statistics.computedState.canCalculateStatistics.value" class="fit column items-center justify-center">
      <q-icon name="mdi-chart-box" size="64px" color="grey-6" class="q-mb-md" />
      <div class="text-h4 text-grey-7">{{ t('statisticsUi.emptyTitle') }}</div>
      <div class="text-body1 text-grey-6 q-mt-sm">
        {{ t('statisticsUi.emptyHint') }}
      </div>
    </div>

    <!-- Sans relevé Fin, rien ne dit quand la chronique s'arrête : aucun chiffre. -->
    <div v-else-if="endMissing" class="fit column items-center justify-center text-center q-pa-md" role="alert">
      <q-icon name="mdi-flag-checkered" size="64px" color="grey-6" class="q-mb-md" />
      <div class="text-h4 text-grey-7">{{ t('statisticsUi.endRequiredTitle') }}</div>
      <div class="text-body1 text-grey-6 q-mt-sm q-mb-md">{{ t('statisticsUi.endRequiredHint') }}</div>
      <q-btn v-if="canAddEnd" color="accent" text-color="white" unelevated rounded no-caps
        :loading="savingEnd" :label="t('statisticsUi.addEnd')" data-test="add-end" @click="addEnd" />
    </div>

    <div v-else class="statistics-workspace fit column no-wrap relative-position">
      <div class="row items-center justify-between statistics-toolbar">
        <q-tabs
          v-model="state.activeTab"
          dense
          class="text-grey-8"
          active-color="primary"
          indicator-color="primary"
          align="left"
        >
          <q-tab name="general" :label="t('statisticsUi.tabGeneral')" />
          <q-tab name="category" :label="$t('statisticsUi.tabByCategory')" />
          <q-tab name="advanced" :label="t('statisticsUi.tabAdvanced')" />
        </q-tabs>

        <div class="row items-center q-gutter-sm">
          <!-- Réglage de la chronique, proposé seulement si elle contient des pauses. -->
          <q-toggle
            v-if="statistics.computedState.hasPauses.value"
            dense
            color="primary"
            class="q-mr-md"
            :model-value="statistics.computedState.pausesCounted.value"
            :label="t('statisticsUi.pausesToggleLabel')"
            :disable="statistics.sharedState.loading"
            data-test="pauses-counted-toggle"
            @update:model-value="setPausesCounted"
          >
            <q-tooltip max-width="340px" :delay="300">{{ t('statisticsUi.pausesToggleHint') }}</q-tooltip>
          </q-toggle>
          <!-- De même pour le temps entre la fin d'une séance et le début de la suivante. -->
          <q-toggle
            v-if="statistics.computedState.hasSessionGaps.value"
            dense
            color="primary"
            class="q-mr-md"
            :model-value="statistics.computedState.sessionGapsCounted.value"
            :label="t('statisticsUi.sessionGapsToggleLabel')"
            :disable="statistics.sharedState.loading"
            data-test="session-gaps-counted-toggle"
            @update:model-value="setSessionGapsCounted"
          >
            <q-tooltip max-width="340px" :delay="300">{{ t('statisticsUi.sessionGapsToggleHint') }}</q-tooltip>
          </q-toggle>
          <q-btn
          flat
          dense
          no-caps
          color="grey-8"
          icon="mdi-download"
          :label="t('graphUi.exportMenuLabel')"
          :disable="statistics.sharedState.loading"
          class="q-mr-sm statistics-export-btn"
        >
          <q-menu anchor="bottom right" self="top right" :offset="[0, 8]">
            <div class="q-pa-md" style="min-width: 280px">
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
      </div>

      <q-separator />

      <q-banner
        v-if="!hasStarted"
        dense
        rounded
        class="readings-scope-warning q-ma-sm"
      >
        <template #avatar>
          <q-icon name="warning" color="warning" />
        </template>
        {{ t('statisticsUi.missingStartWarning') }}
      </q-banner>

      <readings-after-last-stop-banner
        v-if="hasReadingsAfterLastStop"
        class="readings-scope-warning q-ma-sm"
      />

      <q-banner v-if="hasMissingStop" dense rounded class="readings-scope-warning q-ma-sm" role="alert">
        <template #avatar><q-icon name="warning" color="warning" /></template>
        {{ t('statisticsUi.missingStopWarning') }}
      </q-banner>

      <q-tab-panels v-model="state.activeTab" animated class="col">
        <!-- Vue globale -->
        <q-tab-panel name="general" class="q-pa-md">
          <GeneralStatisticsView />
        </q-tab-panel>

        <!-- Par catégorie -->
        <q-tab-panel name="category" class="q-pa-md">
          <CategoryStatisticsView />
        </q-tab-panel>

        <!-- Statistiques conditionnelles -->
        <q-tab-panel name="advanced" class="q-pa-md">
          <ConditionalStatisticsView />
        </q-tab-panel>
      </q-tab-panels>

      <q-banner
        v-if="isStudentAccess"
        dense
        rounded
        class="student-stats-notice q-ma-sm"
      >
        <template #avatar>
          <q-icon name="mdi-school-outline" color="warning" />
        </template>
        {{ t('licenseUi.studentStatsNotice') }}
      </q-banner>
    </div>
  </DPage>
</template>

<script lang="ts">
import UnmatchedReadingsBanner from 'src/pages/userspace/_components/UnmatchedReadingsBanner.vue';
import { defineComponent, reactive, onMounted, watch, computed } from 'vue';
import { useI18n } from 'vue-i18n';
import { hasReadingsAfterLastStop as detectReadingsAfterLastStop, hasMissingStopReading, ReadingTypeEnum } from '@actograph/core';
import { useStatistics } from 'src/composables/use-statistics';
import { useChronicleEnd } from 'src/composables/use-chronicle-end';
import { useStatisticsExport } from 'src/composables/use-statistics/use-statistics-export';
import { StatisticsExportTab } from 'src/composables/use-statistics/statistics-export.utils';
import { useObservation } from 'src/composables/use-observation';
import { useLicense } from 'src/composables/use-license';
import { emitChartsRefresh } from 'src/composables/use-app-resume';
import { DPage } from '@lib-improba/components';
import GeneralStatisticsView from './_components/GeneralStatisticsView.vue';
import CategoryStatisticsView from './_components/CategoryStatisticsView.vue';
import ConditionalStatisticsView from './_components/ConditionalStatisticsView.vue';
import ReadingsAfterLastStopBanner from 'src/pages/userspace/_components/ReadingsAfterLastStopBanner.vue';
import ChronicleHeader from 'src/components/chronicle-identity/ChronicleHeader.vue';

export default defineComponent({
  name: 'StatisticsPage',
  components: {
    ChronicleHeader,
    UnmatchedReadingsBanner,
    GeneralStatisticsView,
    CategoryStatisticsView,
    ConditionalStatisticsView,
    ReadingsAfterLastStopBanner,
  },
  setup() {
    const { t } = useI18n();
    const statistics = useStatistics();
    const observation = useObservation();
    const { isStudentAccess } = useLicense();
    const { endMissing, savingEnd, canAddEnd, addEnd } = useChronicleEnd();

    const state = reactive({
      activeTab: 'general' as StatisticsExportTab,
    });

    const statisticsExport = useStatisticsExport(() => state.activeTab);
    const { exportSelection, exportFormatOptions, runExport } = statisticsExport;

    const loadGeneralStatisticsIfPossible = async () => {
      if (!statistics.computedState.canCalculateStatistics.value || endMissing.value) return;
      try {
        await statistics.methods.loadGeneralStatistics();
      } catch (error) {
        console.error('Failed to load general statistics:', error);
      }
    };

    onMounted(loadGeneralStatisticsIfPossible);

    // Une clé, pas un tableau : un tableau neuf à chaque lecture déclencherait
    // la remise à zéro à tout changement de la chronique (un réglage enregistré).
    watch(
      () => `${observation.sharedState.currentObservation?.id ?? ''}|${endMissing.value}`,
      () => {
        // La fin a changé : les calculs gardés portent sur l'ancienne durée.
        statistics.sharedState.categoryStatistics = null;
        statistics.sharedState.conditionalStatistics = null;
        void loadGeneralStatisticsIfPossible();
      },
    );

    watch(
      () => state.activeTab,
      (tab) => {
        if (tab === 'category' || tab === 'advanced') {
          emitChartsRefresh();
        }
      },
    );

    const setPausesCounted = async (counted: boolean) => {
      try {
        await statistics.methods.setPausesCounted(counted === true);
      } catch (error) {
        console.error('Failed to reload statistics after the pauses setting changed:', error);
      }
    };

    const setSessionGapsCounted = async (counted: boolean) => {
      try {
        await statistics.methods.setSessionGapsCounted(counted === true);
      } catch (error) {
        console.error('Failed to reload statistics after the session gaps setting changed:', error);
      }
    };

    const hasReadingsAfterLastStop = computed(() =>
      detectReadingsAfterLastStop(observation.readings.sharedState.currentReadings)
    );
    const hasMissingStop = computed(() =>
      hasMissingStopReading(observation.readings.sharedState.currentReadings)
    );

    // La chronique n'a jamais été démarrée (pas de repère START) : les statistiques
    // affichées se basent alors sur l'étendue des relevés bruts et peuvent être
    // trompeuses (durée quasi nulle, catégories vides), d'où cet avertissement explicite.
    const hasStarted = computed(() =>
      (observation.readings.sharedState.currentReadings || []).some(
        (r) => r.type === ReadingTypeEnum.START,
      )
    );

    return {
      t,
      statistics,
      exportSelection,
      exportFormatOptions,
      runExport,
      setPausesCounted,
      setSessionGapsCounted,
      state,
      isStudentAccess,
      hasReadingsAfterLastStop,
      hasStarted,
      hasMissingStop,
      endMissing,
      savingEnd,
      canAddEnd,
      addEnd,
    };
  },
});
</script>

<style scoped lang="scss">
.statistics-toolbar {
  flex-shrink: 0;
}

// Une marge négative (q-gutter) imbriquée décalait les cartes d'un onglet à l'autre.
:deep(.statistics-cards) {
  gap: 16px;
}

.statistics-export-btn {
  background-color: var(--surface);
  border-radius: 4px;
  box-shadow: 0 2px 4px rgba(0, 0, 0, 0.1);
}

.student-stats-notice {
  border: 1px solid var(--line);
  background: var(--tint);
  font-size: 0.85rem;
}
</style>
