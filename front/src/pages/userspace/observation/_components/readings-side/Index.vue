<template>
  <div class="readings-side-container">
    <div ref="contentRef" class="readings-side-content q-pa-sm column">
      <!-- Saisie manuelle : bascule entre relevés bruts et plages (début, fin, durée). -->
      <div v-if="isManualEntry" class="col-auto row items-center q-mb-xs">
        <q-btn-toggle
          :model-value="readingsView"
          dense
          no-caps
          unelevated
          toggle-color="accent"
          :options="readingsViewOptions"
          data-test="readings-view-toggle"
          @update:model-value="setReadingsView"
        />
      </div>

      <template v-if="showRanges">
        <div class="col table-wrapper">
          <state-ranges-table
            :categories="rangeEditing.stateRanges.value.categories"
            :time-kind="rangeEditing.timeKind.value"
            :time-zone="rangeEditing.timeZone.value"
            :duration-origin="rangeEditing.durationOrigin.value"
            :format-duration="formatRangeDuration"
            @add="rangeEditing.openEditor()"
            @edit="rangeEditing.editRange"
            @delete="(range) => rangeEditing.submitDelete(range.id)"
          />
        </div>
      </template>

      <template v-else>
      <!-- Search and observation actions stay outside the table. -->
      <readings-toolbar
        class="col-auto"
        v-model:search="search"
        :match-count="filteredReadings.length"
        :prepare="() => readingsTableRef?.prepareForAdd() ?? false"
        :can-activate-chronometer-mode="canActivateChronometerMode"
        @add-comment="handleAddComment"
        @activate-chronometer-mode="handleActivateChronometerMode"
        @auto-correct-readings="handleAutoCorrectReadings"
        @replace-all="handleReplaceAll"
      />

      <unmatched-readings-banner class="q-mb-sm" @show="search = ''; showUnmatched = true" />
      <q-btn v-if="showUnmatched" flat dense no-caps :label="$t('exchange.clearFilter')" @click="showUnmatched = false" />
      <div class="col table-wrapper">
        <readings-table
          ref="readingsTableRef"
          :readings="filteredReadings"
          :can-clear-all="hasReadings"
          @add-reading="handleAddReading"
          @remove-reading="handleRemoveReading"
          @clear-all="handleClearAllWithConfirm"
          @invalid-timestamps="hasInvalidTimestamps = $event"
        />
      </div>
      </template>

      <readings-after-last-stop-banner
        v-if="hasReadingsAfterLastStop"
        class="readings-scope-warning q-mt-sm"
      />
    </div>
  </div>
</template>

<script lang="ts">
import { defineComponent, ref, computed, onMounted, onBeforeUnmount, nextTick, watch } from 'vue';
import { IReading, ReadingTypeEnum, ObservationModeEnum } from '@services/observations/interface';
import ReadingsToolbar from './ReadingsToolbar.vue';
import UnmatchedReadingsBanner from 'src/pages/userspace/_components/UnmatchedReadingsBanner.vue';
import { unmatchedReadings, ambiguousReadings } from 'src/utils/unmatched-readings';
import { useRoute } from 'vue-router';
import ReadingsTable from './ReadingsTable.vue';
import ReadingsAfterLastStopBanner from 'src/pages/userspace/_components/ReadingsAfterLastStopBanner.vue';
import { useObservation } from 'src/composables/use-observation';
import { useQuasar } from 'quasar';
import { useI18n } from 'vue-i18n';
import { hasReadingsAfterLastStop as detectReadingsAfterLastStop } from '@actograph/core';
import { Dialog } from 'quasar';
import AutoCorrectReadingsDialog from './AutoCorrectReadingsDialog.vue';
import EditReadingDialog, { type EditReadingPayload } from './EditReadingDialog.vue';
import AddCommentDialog from './AddCommentDialog.vue';
import ReadingsConfirmDialog from './ReadingsConfirmDialog.vue';
import StateRangesTable from './StateRangesTable.vue';
import { useRangeEditing } from 'src/composables/use-range-editing';
import { normalizeReadingsView, TimeDisplayFormatEnum, scopeReadingsForStatistics, type ReadingsView, type IReading as ICoreReading } from '@actograph/core';
import { observationService } from '@services/observations/index.service';
import { mergeMetaIfSameObservation, observationGraphMetaPersistQueue } from 'src/utils/observation-meta-update';
import { createRangeDurationFormatter } from 'src/composables/use-statistics/statistics-duration.utils';

export default defineComponent({
  name: 'ReadingsSideIndex',
  
  components: {
    ReadingsToolbar,
    UnmatchedReadingsBanner,
    ReadingsTable,
    ReadingsAfterLastStopBanner,
    AutoCorrectReadingsDialog,
    StateRangesTable,
  },

  emits: ['content-width'],

  setup(_, { emit }) {
    const $q = useQuasar();
    const { t } = useI18n();
    const observation = useObservation();
    // Use the readings composable to access shared state and methods
    const { sharedState, methods } = observation.readings;

    // Local state for this component
    const search = ref('');
    const route = useRoute();
    const showUnmatched = ref(route.query.unmatched === '1');
    watch(() => route.query.unmatched, (value) => { if (value === '1') showUnmatched.value = true; });
    const readingsTableRef = ref<InstanceType<typeof ReadingsTable> | null>(null);
    const hasInvalidTimestamps = ref(false);
    const contentRef = ref<HTMLElement | null>(null);
    let contentResizeObserver: ResizeObserver | null = null;

    // Check if chronometer mode can be activated
    // Conditions:
    // 1. Observation mode is not Calendar (must be null or Chronometer)
    // 2. Observation has not been started (no reading of type START)
    const canActivateChronometerMode = computed(() => {
      const currentMode = observation.sharedState.currentObservation?.mode;
      const hasStartReading = sharedState.currentReadings.some(
        (reading: IReading) => reading.type === ReadingTypeEnum.START
      );
      
      // Can activate if:
      // - Mode is not Calendar (null or Chronometer)
      // - No START reading exists (observation not started)
      return currentMode !== ObservationModeEnum.Calendar && !hasStartReading;
    });

    // Filtered readings based on search query
    // This computed property filters the current readings by name, id, or description
    const filteredReadings = computed(() => {
      let result = [...sharedState.currentReadings];

      if (showUnmatched.value) {
        const items = observation.protocol.sharedState.currentProtocol?._items;
        const anomalies = new Set([...unmatchedReadings(result, items), ...ambiguousReadings(result, items)]);
        result = result.filter((row) => anomalies.has(row));
      }

      // Apply search filter if search query exists
      if (search.value) {
        const searchLower = search.value.toLowerCase();
        result = result.filter(
          (reading) =>
            reading.name?.toLowerCase().includes(searchLower) ||
            reading.id?.toString().toLowerCase().includes(searchLower) ||
            reading.description?.toLowerCase().includes(searchLower)
        );
      }

      return result;
    });

    const handleAddReading = async (source?: IReading) => {
      if (!readingsTableRef.value?.prepareForAdd()) {
        $q.notify({ type: 'negative', message: t('readingsUi.addInvalidTimestamp') });
        return;
      }
      let added: IReading;
      try {
        added = methods.addManualReading(source);
      } catch (error) {
        if (!(error instanceof RangeError)) throw error;
        $q.notify({ type: 'warning', message: t('readingsUi.addSourceUnavailable') });
        return;
      }
      if (!added) return;
      await nextTick();
      if (!filteredReadings.value.some((row) => row === added || (row.tempId && row.tempId === added.tempId) || (row.id != null && row.id === added.id))) {
        $q.notify({
          type: 'info',
          message: t('readingsUi.addHiddenByFilter'),
          timeout: 0,
          actions: [{ label: t('readingsUi.clearFilter'), color: 'white', handler: () => {
            search.value = '';
            void nextTick(() => readingsTableRef.value?.focusReading(added));
          } }],
        });
        return;
      }
      await readingsTableRef.value?.focusReading(added);
    };

    // Handler for adding a comment (Bug 2.7 - Bouton Commentaire BULLE)
    // Opens a prompt dialog, then creates a reading with name '# ' + commentText
    // Uses current observation timestamp (currentDate + elapsedTime)
    const handleAddComment = () => {
      if (!observation.sharedState.currentObservation) {
        $q.notify({
          type: 'negative',
          message: t('chronicleActions.saveAsNoChronicle'),
        });
        return;
      }

      Dialog.create({
        component: AddCommentDialog,
      }).onOk((commentText: string) => {
        const trimmed = String(commentText).trim();
        if (!trimmed) return;

        methods.addReading({
          name: '# ' + trimmed,
          type: ReadingTypeEnum.DATA,
          currentDate: observation.sharedState.currentDate || new Date(),
          elapsedTime: observation.sharedState.elapsedTime ?? 0,
        });
      });
    };

    const handleRemoveAllReadings = () => {
      methods.removeAllReadings();
    };

    const handleClearAllWithConfirm = () => {
      Dialog.create({
        component: ReadingsConfirmDialog,
        componentProps: {
          title: t('readingsUi.clearAllTitle'),
          message: t('readingsUi.clearAllMessage'),
          okLabel: t('readingsUi.clearAllOk'),
          destructive: true,
        },
      }).onOk(() => {
        handleRemoveAllReadings();
      });
    };

    const handleRemoveReading = (readingToRemove: IReading) => {
      if (!readingToRemove) return;

      Dialog.create({
        component: ReadingsConfirmDialog,
        componentProps: {
          title: t('readingsUi.deleteReadingTitle'),
          message: t('readingsUi.deleteReadingMessage'),
          okLabel: t('readingsUi.deleteReadingOk'),
          destructive: true,
        },
      }).onOk(() => {
        methods.removeReading(readingToRemove);
      });
    };
    
    // Handler for auto-correcting readings
    const handleAutoCorrectReadings = async () => {
      if (hasInvalidTimestamps.value) {
        $q.notify({ type: 'negative', message: t('readingsUi.autoCorrectInvalidTimestamps') });
        return;
      }
      readingsTableRef.value?.resetChronologicalSort();
      // Analyser les relevés et obtenir les actions proposées
      const result = methods.autoCorrectReadings(false);
      if (result.invalidReadings.length > 0) {
        $q.notify({ type: 'negative', message: t('readingsUi.autoCorrectInvalidTimestamps') });
        return;
      }
      
      if (result.actions.length === 0) {
        $q.notify({
          type: 'positive',
          message: t('readingsUi.autoCorrectNone'),
          caption: t('readingsUi.autoCorrectNoneCaption'),
        });
        return;
      }

      const applyCorrections = (stopDateTime?: Date) => {
        let applied;
        try {
          applied = methods.autoCorrectReadings(true, stopDateTime);
        } catch (error) {
          if (!(error instanceof RangeError)) throw error;
          $q.notify({ type: 'negative', message: t('readingsUi.endMustFollowReadings') });
          return;
        }
        if (applied.invalidReadings.length > 0) {
          $q.notify({ type: 'negative', message: t('readingsUi.autoCorrectInvalidTimestamps') });
          return;
        }
        $q.notify({
          type: 'positive',
          message: t('readingsUi.autoCorrectApplied'),
          caption: t('readingsUi.autoCorrectAppliedCaption', { count: result.actions.length }),
        });
      };

      // A generated STOP has a technical default, not the observed end time.
      const endAction = result.actions.find((action) =>
        action.reason === 'add_missing_stop' || action.reason === 'reposition_stop_after_last'
      );
      Dialog.create({
        component: AutoCorrectReadingsDialog,
        componentProps: {
          actions: result.actions,
          requiresEndTime: !!endAction,
        },
      }).onOk(() => {
        if (!endAction) { applyCorrections(); return; }
        const generatedReadings = result.actions.flatMap((action) => action.newReading ? [action.newReading] : []);
        const lastTime = Math.max(...[...sharedState.currentReadings, ...generatedReadings]
          .filter((reading) => reading.type !== ReadingTypeEnum.STOP)
          .map((reading) => new Date(reading.dateTime!).getTime()));
        Dialog.create({
          component: EditReadingDialog,
          componentProps: {
            reading: {
              name: t('readings.defaultChronicleEnd'),
              type: ReadingTypeEnum.STOP,
              dateTime: new Date(lastTime + 1),
            },
            minDateTime: new Date(lastTime),
          },
        }).onOk((payload: EditReadingPayload) => applyCorrections(payload.dateTime));
      });
    };

    // Handler for replace all filtered readings (search is a filter, not a selection).
    const handleReplaceAll = async ({ search: searchTerm, replace: replaceValue }: { search: string; replace: string }) => {
      const searchLower = searchTerm.toLowerCase();
      const matchCount = filteredReadings.value.filter((reading) =>
        reading.name?.toLowerCase().includes(searchLower)
      ).length;

      const confirmed = await new Promise<boolean>((resolve) => {
        Dialog.create({
          component: ReadingsConfirmDialog,
          componentProps: {
            title: t('readingsUi.replaceAllTitle'),
            message: t('readingsUi.replaceAllMessage', {
              search: searchTerm,
              replace: replaceValue,
              count: matchCount,
            }),
            okLabel: t('readingsUi.replaceAllOk'),
            destructive: false,
          },
        })
          .onOk(() => resolve(true))
          .onCancel(() => resolve(false))
          .onDismiss(() => resolve(false));
      });

      if (!confirmed) return;

      const escapedSearch = searchTerm.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
      const regex = new RegExp(escapedSearch, 'gi');
      // Snapshot identities first: updateReading replaces objects and re-sorts.
      const replacements = filteredReadings.value
        .filter((reading) => reading.name?.toLowerCase().includes(searchLower))
        .map((reading) => ({
          identity: { id: reading.id, tempId: reading.tempId },
          name: (reading.name ?? '').replace(regex, replaceValue),
        }));

      for (const replacement of replacements) {
        methods.updateReading(replacement.identity, { name: replacement.name });
      }
      await methods.synchronizeReadings();
    };

    // Handler for activating chronometer mode
    const handleActivateChronometerMode = async () => {
      // Double check conditions
      if (!canActivateChronometerMode.value) {
        $q.notify({
          type: 'negative',
          message: t('observation.chronometerBlocked'),
          caption: t('observation.chronometerBlockedCaption'),
        });
        return;
      }
      
      // Confirm action
      const confirmed = await new Promise<boolean>((resolve) => {
        Dialog.create({
          component: ReadingsConfirmDialog,
          componentProps: {
            title: t('observation.activateChronometerTitle'),
            message: t('observation.activateChronometerMessage'),
            okLabel: t('observation.activateChronometerOk'),
            destructive: false,
          },
        })
          .onOk(() => resolve(true))
          .onCancel(() => resolve(false))
          .onDismiss(() => resolve(false));
      });

      if (!confirmed) return;
      
      // Update observation mode
      const observationId = observation.sharedState.currentObservation?.id;
      if (!observationId) {
        $q.notify({
          type: 'negative',
          message: t('observation.errorShort'),
          caption: t('observation.observationNotFoundCaption'),
        });
        return;
      }
      
      try {
        await observation.methods.updateObservation(observationId, {
          mode: ObservationModeEnum.Chronometer,
        });
        
        $q.notify({
          type: 'positive',
          message: t('observation.chronometerActivated'),
          caption: t('observation.chronometerActivatedCaption'),
        });
      } catch (error: any) {
        $q.notify({
          type: 'negative',
          message: t('observation.chronometerActivateError'),
          caption: error.message || t('observation.unknownErrorCaption'),
        });
      }
    };

    const hasReadingsAfterLastStop = computed(() =>
      detectReadingsAfterLastStop(sharedState.currentReadings)
    );

    const hasReadings = computed(() => sharedState.currentReadings.length > 0);

    // --- Vue Plages (saisie manuelle) -------------------------------------
    const rangeEditing = useRangeEditing();
    const isManualEntry = computed(() =>
      observation.sharedState.currentObservation?.meta?.entryMode === 'manual');
    const readingsView = computed<ReadingsView>(() =>
      normalizeReadingsView(observation.sharedState.currentObservation?.meta?.readingsView));
    const showRanges = computed(() => isManualEntry.value && readingsView.value === 'ranges');
    const readingsViewOptions = computed(() => [
      { label: t('rangesUi.viewReadings'), value: 'readings' },
      { label: t('rangesUi.viewRanges'), value: 'ranges' },
    ]);

    /** Choix mémorisé par chronique (`observation.meta.readingsView`). */
    const setReadingsView = (value: unknown) => {
      const next = normalizeReadingsView(value);
      const current = observation.sharedState.currentObservation;
      if (!current?.id || next === readingsView.value) return;
      observation.sharedState.currentObservation = {
        ...current, meta: { ...(current.meta ?? {}), readingsView: next },
      } as typeof observation.sharedState.currentObservation;
      void observationGraphMetaPersistQueue.schedule(current.id, { readingsView: next }, async (id, patch) => {
        try {
          const updated = await observationService.update(Number(id), { meta: patch });
          if (observationGraphMetaPersistQueue.hasPending(id)) return;
          const merged = mergeMetaIfSameObservation(observation.sharedState.currentObservation, id, updated?.meta);
          if (merged) observation.sharedState.currentObservation = merged as typeof observation.sharedState.currentObservation;
        } catch (error) {
          console.error('Failed to persist readings view:', error);
        }
      });
    };

    /** Durées des plages : différence civile (années, mois, jours) dans le fuseau de la chronique. */
    const formatRangeDuration = computed(() => {
      const { observationStart, observationEnd } =
        scopeReadingsForStatistics(sharedState.currentReadings as unknown as ICoreReading[]);
      const span = observationStart && observationEnd ? observationEnd.getTime() - observationStart.getTime() : 0;
      return createRangeDurationFormatter({
        observedDurationMs: span,
        units: {
          year: t('statisticsUi.durationUnitYear'),
          years: t('statisticsUi.durationUnitYears'),
          month: t('statisticsUi.durationUnitMonth'),
          day: t('statisticsUi.durationUnitDay'),
          lessThanOneDay: t('statisticsUi.durationLessThanOneDay'),
        },
        shortUnits: {
          day: t('statisticsUi.durationUnitDay'),
          hour: t('statisticsUi.durationUnitHour'),
          minute: t('statisticsUi.durationUnitMinute'),
          second: t('statisticsUi.durationUnitSecond'),
        },
        dateOnly: observation.sharedState.currentObservation?.meta?.timeDisplayFormat === TimeDisplayFormatEnum.DateOnly,
        calendar: rangeEditing.timeKind.value !== 'duration',
        timeZone: rangeEditing.timeZone.value,
      });
    });

    let lastEmittedContentWidth = 0;
    let measureRafId = 0;

    const measureContentWidth = () => {
      const root = contentRef.value;
      if (!root) return;
      const table = root.querySelector('table.q-table');
      if (!(table instanceof HTMLElement)) return;
      const tableWidth = Math.max(table.scrollWidth, table.offsetWidth);
      if (tableWidth < 80) return;
      const styles = window.getComputedStyle(root);
      const padding =
        (Number.parseFloat(styles.paddingLeft) || 0)
        + (Number.parseFloat(styles.paddingRight) || 0);
      const nextWidth = Math.ceil(tableWidth + padding);
      if (nextWidth === lastEmittedContentWidth) return;
      lastEmittedContentWidth = nextWidth;
      emit('content-width', nextWidth);
    };

    const scheduleMeasureContentWidth = () => {
      if (measureRafId) return;
      measureRafId = window.requestAnimationFrame(() => {
        measureRafId = 0;
        measureContentWidth();
      });
    };

    watch(filteredReadings, () => {
      void nextTick(scheduleMeasureContentWidth);
    });

    onMounted(() => {
      void nextTick(() => {
        measureContentWidth();
        const table = contentRef.value?.querySelector('table.q-table');
        if (table && typeof ResizeObserver !== 'undefined') {
          contentResizeObserver = new ResizeObserver(() => {
            scheduleMeasureContentWidth();
          });
          contentResizeObserver.observe(table);
        }
      });
    });

    onBeforeUnmount(() => {
      if (measureRafId) {
        window.cancelAnimationFrame(measureRafId);
        measureRafId = 0;
      }
      if (contentResizeObserver) {
        contentResizeObserver.disconnect();
        contentResizeObserver = null;
      }
      if (!observation.sharedState.currentObservation?.id) {
        return;
      }
      void methods.synchronizeReadings();
    });

    return {
      rangeEditing,
      isManualEntry,
      readingsView,
      showRanges,
      readingsViewOptions,
      setReadingsView,
      formatRangeDuration,
      readingsTableRef,
      hasInvalidTimestamps,
      t,
      search,
      showUnmatched,
      contentRef,
      filteredReadings,
      canActivateChronometerMode,
      hasReadingsAfterLastStop,
      hasReadings,
      handleAddReading,
      handleAddComment,
      handleRemoveReading,
      handleClearAllWithConfirm,
      handleReplaceAll,
      handleActivateChronometerMode,
      handleAutoCorrectReadings,
    };
  },
});
</script>

<style scoped>
.readings-side-container {
  position: relative;
  width: 100%;
  height: 100%;
}

.readings-side-content {
  position: absolute;
  inset: 0;
  display: flex;
  flex-direction: column;
  overflow: hidden;
}

.table-wrapper {
  flex: 1 1 0;
  min-height: 0;
  overflow: auto;
  position: relative;
}
</style>
