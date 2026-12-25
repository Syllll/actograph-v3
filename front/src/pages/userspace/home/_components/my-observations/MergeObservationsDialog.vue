<template>
  <q-dialog ref="dialogRef" class="actograph-dialog" @hide="handleDialogHide">
    <DDialogCard
      :title="$t('dialogs.mergeObservation.title')"
      size="md"
      :cancelLabel="$t('dialogs.cancel')"
      :submitLabel="$t('dialogs.mergeObservation.submit')"
      :cancelDisable="state.merging"
      :submitDisable="!methods.isValid || state.merging"
      :submitLoading="state.merging"
      @cancel="onCancelClick"
      @submit="onOKClick"
    >
      <div class="column q-gutter-md">
        <q-select
          v-model="state.sourceObservationId1"
          :options="observationOptions"
          option-label="label"
          option-value="value"
          emit-value
          map-options
          outlined
          dense
          :placeholder="$t('dialogs.mergeObservation.firstPlaceholder')"
          :loading="state.observationsLoading"
          :disable="state.observationsLoading || state.merging"
          :rules="[validateFirstObservationId]"
        />
        <q-select
          v-model="state.sourceObservationId2"
          :options="observationOptions"
          option-label="label"
          option-value="value"
          emit-value
          map-options
          outlined
          dense
          :placeholder="$t('dialogs.mergeObservation.secondPlaceholder')"
          :loading="state.observationsLoading"
          :disable="state.observationsLoading || state.merging"
          :rules="[validateSecondObservationId]"
          :error="duplicateSelection"
          :error-message="duplicateSelection ? $t('dialogs.mergeObservation.pickTwoDifferent') : undefined"
        />
        <div class="text-caption text-grey-7">{{ $t('dialogs.mergeObservation.sessionsHint') }}</div>
        <q-input
          v-model="state.name"
          :placeholder="$t('dialogs.mergeObservation.mergedNamePlaceholder')"
          outlined
          dense
          :disable="state.merging"
          :rules="[validateName]"
        />
        <q-input
          v-model="state.description"
          :placeholder="$t('dialogs.mergeObservation.descriptionPlaceholder')"
          outlined
          dense
          :disable="state.merging"
          type="textarea"
          :rows="4"
        />
        <div v-if="state.mergeError !== null" class="text-negative" role="alert">
          <div class="text-weight-medium">{{ $t('dialogs.mergeObservation.mergeError') }}</div>
          <div v-if="state.mergeError">{{ state.mergeError }}</div>
        </div>
      </div>
    </DDialogCard>
  </q-dialog>
</template>

<script lang="ts">
import { defineComponent, reactive, nextTick, ref, onMounted, onUnmounted, computed, watch } from 'vue';
import { useI18n } from 'vue-i18n';
import { useDialogPluginComponent, useQuasar } from 'quasar';
import { DDialogCard } from '@lib-improba/components';
import { observationService } from '@services/observations/index.service';

interface MergeErrorResponse {
  code?: string;
  observableName?: string;
  chronicleName?: string;
  categoryNames?: string[];
  message?: string | string[];
}

export default defineComponent({
  name: 'MergeObservationsDialog',
  emits: [...useDialogPluginComponent.emits],
  components: { DDialogCard },
  setup() {
    const $q = useQuasar();
    const { t } = useI18n();
    const { dialogRef, onDialogHide, onDialogOK, onDialogCancel } =
      useDialogPluginComponent();

    const isMounted = ref(true);

    onMounted(async () => {
      isMounted.value = true;
      state.observationsLoading = true;
      try {
        const observations = await observationService.findAllForCurrentUser();
        state.observations = observations.map((obs) => ({
          id: obs.id,
          name: obs.name || t('chronicle.fallbackName', { id: obs.id }),
        }));
      } catch (error) {
        console.error('Failed to load observations for merge dialog:', error);
        $q.notify({
          type: 'negative',
          message: t('dialogs.mergeObservation.loadError'),
          caption: error instanceof Error ? error.message : t('common.unknownError'),
        });
      } finally {
        state.observationsLoading = false;
      }
    });

    onUnmounted(() => {
      isMounted.value = false;
    });

    const state = reactive({
      sourceObservationId1: null as number | null,
      sourceObservationId2: null as number | null,
      name: '',
      description: '',
      observations: [] as { id: number; name: string }[],
      observationsLoading: false,
      merging: false,
      mergeError: null as string | null,
    });

    watch(
      () => [state.sourceObservationId1, state.sourceObservationId2],
      () => {
        state.mergeError = null;
      },
    );

    const observationOptions = computed(() =>
      state.observations.map((obs) => ({
        label: obs.name,
        value: obs.id,
      }))
    );

    const validateFirstObservationId = (val: number | null): boolean | string =>
      Number.isInteger(val) || t('dialogs.mergeObservation.firstRequired');

    const validateSecondObservationId = (val: number | null): boolean | string =>
      Number.isInteger(val) || t('dialogs.mergeObservation.secondRequired');

    const duplicateSelection = computed(
      () => state.sourceObservationId1 !== null && state.sourceObservationId1 === state.sourceObservationId2,
    );

    const validateName = (val: string | null | undefined): boolean | string =>
      Boolean(val && val.trim().length > 0) || t('dialogs.mergeObservation.nameRequired');

    const getMergeErrorDetail = (error: unknown): string => {
      // Sur le web, l'erreur ne garde que `response` (voir `use-auth/web.ts`) :
      // ce n'est plus une erreur Axios.
      const { data, status } = (error as { response?: { status?: number; data?: MergeErrorResponse } } | null)?.response ?? {};
      if (!status || status < 400 || status >= 500) return '';

      if (
        data?.code === 'MERGE_OBSERVABLE_CONFLICT' &&
        typeof data.observableName === 'string' &&
        Array.isArray(data.categoryNames) &&
        data.categoryNames.length > 0 &&
        data.categoryNames.every((name) => typeof name === 'string')
      ) {
        return t('dialogs.mergeObservation.observableConflict', {
          observable: data.observableName,
          categories: data.categoryNames.join(', '),
        });
      }

      if (data?.code === 'MERGE_TIME_BASIS_MISMATCH') {
        return t('dialogs.mergeObservation.timeBasisMismatch');
      }
      if (data?.code === 'MERGE_MISSING_END' && typeof data.chronicleName === 'string') {
        return t('dialogs.mergeObservation.missingEnd', { name: data.chronicleName });
      }

      const message = data?.message;
      if (typeof message === 'string') return message.trim();
      return Array.isArray(message)
        ? message.filter((part) => typeof part === 'string' && part.trim()).join(' ')
        : '';
    };

    const handleDialogHide = async () => {
      if (!isMounted.value) return;
      try {
        await nextTick();
        if (!isMounted.value) return;
        if (onDialogHide) onDialogHide();
      } catch (error) {
        console.debug('Dialog hide error (ignored):', error);
      }
    };

    const methods = {
      get isValid(): boolean {
        return (
          !!state.name &&
          state.name.trim().length > 0 &&
          Number.isInteger(state.sourceObservationId1) &&
          Number.isInteger(state.sourceObservationId2) &&
          !duplicateSelection.value
        );
      },

      onOKClick: async () => {
        if (!methods.isValid || state.merging) return;

        state.merging = true;
        state.mergeError = null;
        try {
          const mergedObservation = await observationService.merge({
            sourceObservationId1: state.sourceObservationId1!,
            sourceObservationId2: state.sourceObservationId2!,
            name: state.name.trim(),
            description: state.description.trim() || undefined,
          });
          onDialogOK(mergedObservation);
        } catch (error) {
          console.error('MergeObservationsDialog: merge failed', error);
          state.mergeError = getMergeErrorDetail(error);
        } finally {
          state.merging = false;
        }
      },
    };

    return {
      dialogRef,
      state,
      observationOptions,
      duplicateSelection,
      methods,
      handleDialogHide,
      onOKClick: methods.onOKClick,
      onCancelClick: onDialogCancel,
      validateFirstObservationId,
      validateSecondObservationId,
      validateName,
    };
  },
});
</script>
