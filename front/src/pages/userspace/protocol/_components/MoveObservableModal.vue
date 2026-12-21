<template>
  <DDialog
    :model-value="modelValue"
    @update:model-value="$emit('update:modelValue', $event)"
    :title="vt('protocolUi.moveObservableTitle')"
  >
    <div>
      <div v-if="state.error" class="text-negative q-mb-md">
        {{ state.error }}
      </div>

      <q-form @submit.prevent="moveObservable" class="q-gutter-md">
        <p v-if="categoryOptions.length === 0" class="text-body2">
          {{ $t('protocolUi.noOtherCategoryForMove') }}
        </p>
        <q-select
          v-else
          v-model="state.selectedCategoryId"
          :options="categoryOptions"
          :label="vt('protocolUi.targetCategoryLabel')"
          outlined
          dense
          emit-value
          map-options
          :rules="[(val: string) => !!val || vt('protocolUi.selectTargetCategory')]"
        />
      </q-form>
    </div>
    <template #actions>
      <DCancelBtn
        @click="$emit('update:modelValue', false)"
        :label="$t('dialogs.cancel')"
      />
      <DSubmitBtn
        @click="moveObservable"
        :label="$t('protocolUi.moveSubmit')"
        :disable="state.loading || !state.selectedCategoryId || categoryOptions.length === 0"
        :loading="state.loading"
      />
    </template>
  </DDialog>
</template>

<script lang="ts">
import { defineComponent, reactive, watch, computed, PropType } from 'vue';
import { useQuasar } from 'quasar';
import { useI18n } from 'vue-i18n';
import { useChronicleVocabulary } from 'src/composables/use-chronicle-vocabulary';
import {
  ProtocolItem,
  ProtocolItemTypeEnum,
} from '@services/observations/protocol.service';
import { moveObservableToCategory } from '@services/observations/protocol.service';
import { useObservation } from 'src/composables/use-observation';
import { isStateEndObservable } from '@actograph/core';

import {
  DDialog,
  DCancelBtn,
  DSubmitBtn,
} from '@lib-improba/components';

export default defineComponent({
  name: 'MoveObservableModal',
  components: {
    DDialog,
    DCancelBtn,
    DSubmitBtn,
  },

  props: {
    modelValue: {
      type: Boolean,
      required: true,
    },
    observable: {
      type: Object as PropType<ProtocolItem | null>,
      default: null,
    },
    sourceCategoryId: {
      type: String,
      default: '',
    },
    categories: {
      type: Array as PropType<ProtocolItem[]>,
      default: () => [],
    },
  },

  emits: ['update:modelValue', 'observable-moved'],

  setup(props, { emit }) {
    const $q = useQuasar();
    const { t } = useI18n();
    const { vt } = useChronicleVocabulary();
    const observation = useObservation();
    const protocol = observation.protocol;

    const categoryOptions = computed(() => {
      return props.categories
        .filter(
          (c) =>
            c.type === ProtocolItemTypeEnum.Category &&
            c.id !== props.sourceCategoryId
        )
        .map((c) => ({ label: c.name, value: c.id }));
    });

    const state = reactive({
      loading: false,
      error: '',
      selectedCategoryId: null as string | null,
    });

    watch(
      () => props.modelValue,
      (isOpen) => {
        if (isOpen) {
          state.error = '';
          state.selectedCategoryId = null;
        }
      }
    );

    const moveObservable = async () => {
      if (!state.selectedCategoryId) {
        state.error = t('protocolUi.moveSelectError');
        return;
      }

      // L'observable de fin ne se déplace qu'avec sa catégorie
      if (!props.observable?.id || isStateEndObservable(props.observable)) {
        state.error = t('protocolUi.invalidObservable');
        return;
      }

      if (!observation.protocol.sharedState.currentProtocol?.id) {
        state.error = t('protocolUi.moveMissingProtocolId');
        return;
      }

      if (!protocol || !protocol.methods) {
        state.error = t('protocolUi.serviceUnavailable');
        return;
      }

      const currentObservation = observation.sharedState.currentObservation;
      if (!currentObservation) {
        state.error = t('protocolUi.moveNoObservation');
        return;
      }

      const protocolId = observation.protocol.sharedState.currentProtocol.id;

      try {
        state.loading = true;
        state.error = '';

        await moveObservableToCategory({
          observable: props.observable,
          targetCategoryId: state.selectedCategoryId,
          protocolId,
          categories: props.categories,
        });

        await protocol.methods.loadProtocol(currentObservation);

        $q.notify({
          type: 'positive',
          message: t('protocolUi.moveObservableSuccess'),
        });

        emit('observable-moved', state.selectedCategoryId);
        emit('update:modelValue', false);
      } catch (error) {
        console.error('Failed to move observable:', error);
        state.error = t('protocolUi.moveObservableFailedModal');
      } finally {
        state.loading = false;
      }
    };

    return {
      vt,
      state,
      moveObservable,
      categoryOptions,
    };
  },
});
</script>
