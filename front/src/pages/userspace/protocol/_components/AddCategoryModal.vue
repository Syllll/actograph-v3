<template>
  <DDialog
    :model-value="modelValue"
    @update:model-value="$emit('update:modelValue', $event)"
    :title="vt('protocolUi.addCategory')"
  >
    <div>
      <div v-if="state.error" class="text-negative q-mb-md">
        {{ state.error }}
      </div>

      <q-form @submit.prevent="addCategory" class="q-gutter-md">
        <q-input
          v-model="state.form.name"
          :label="vt('protocolUi.fieldCategoryName')"
          :rules="[(val: string) => !!val || t('protocolUi.formNameRequired')]"
          outlined
          dense
        />

        <q-input
          v-model.number="state.form.order"
          :label="t('protocolUi.fieldDisplayOrder')"
          type="number"
          min="0"
          :rules="[
            (val: number) => val !== null && val !== undefined || t('protocolUi.formOrderRequired'),
            (val: number) => val >= 0 || t('protocolUi.formOrderNonNegative')
          ]"
          outlined
          dense
        />

        <q-input
          v-model="state.form.description"
          :label="t('protocolUi.fieldDescriptionOptional')"
          type="textarea"
          outlined
          dense
        />

        <q-select
          v-model="state.form.action"
          :options="actionOptions"
          :label="t('protocolUi.fieldActionType')"
          outlined
          dense
          emit-value
          map-options
        />

        <!-- Enveloppe flex (sans fusion des marges) : la gouttière du formulaire
             ne doit pas décaler ni coller celle des options -->
        <div class="column">
          <CategoryOptionsFields
            v-model:group="state.form.group"
            v-model:explicit-end="state.form.explicitEnd"
            :action="state.form.action"
            :group-names="groupNames"
          />
        </div>
      </q-form>
    </div>
    <template #actions>
      <DCancelBtn
        @click="$emit('update:modelValue', false)"
        :label="t('dialogs.cancel')"
      />
      <DSubmitBtn
        @click="addCategory"
        :label="t('components.DModal.add')"
      />
    </template>
  </DDialog>
</template>

<script lang="ts">
import { defineComponent, reactive, watch, computed } from 'vue';
import { useQuasar } from 'quasar';
import {
  ProtocolItemTypeEnum,
  ProtocolItemActionEnum,
} from '@services/observations/protocol.service';
import { useObservation } from 'src/composables/use-observation';
import { useI18n } from 'vue-i18n';
import { useChronicleVocabulary } from 'src/composables/use-chronicle-vocabulary';
import { listCategoryGroupNames } from 'src/utils/protocol-groups';
import CategoryOptionsFields from './CategoryOptionsFields.vue';
import { useCategoryGroups } from '../_composables/use-category-groups';

import {
  DDialog,
  DCancelBtn,
  DSubmitBtn,
} from '@lib-improba/components';

export default defineComponent({
  name: 'AddCategoryModal',
  components: {
    DDialog,
    DCancelBtn,
    DSubmitBtn,
    CategoryOptionsFields,
  },

  props: {
    modelValue: {
      type: Boolean,
      required: true,
    },
    defaultOrder: {
      type: Number,
      default: 0,
    },
  },

  emits: ['update:modelValue', 'category-added'],

  setup(props, { emit }) {
    const $q = useQuasar();
    const { t } = useI18n();
    const { vt } = useChronicleVocabulary();
    const observation = useObservation();
    const protocol = observation.protocol;
    const categoryGroups = useCategoryGroups();

    const actionOptions = computed(() => [
      { label: t('protocolUi.actionTypeContinuous'), value: ProtocolItemActionEnum.Continuous },
      { label: t('protocolUi.actionTypeDiscrete'), value: ProtocolItemActionEnum.Discrete },
    ]);

    const state = reactive({
      loading: false,
      error: '',
      form: {
        name: '',
        description: '',
        order: props.defaultOrder,
        action: ProtocolItemActionEnum.Continuous,
        group: null as string | null,
        explicitEnd: false,
      },
    });

    const groupNames = computed(() =>
      listCategoryGroupNames(
        observation.sharedState.currentObservation?.meta?.categoryGroups,
        observation.protocol.sharedState.currentProtocol?._items
      )
    );

    // Une catégorie discrète ne peut pas avoir de fin explicite
    watch(
      () => state.form.action,
      (action) => {
        if (action === ProtocolItemActionEnum.Discrete) {
          state.form.explicitEnd = false;
        }
      }
    );

    watch(
      () => props.modelValue,
      (isOpen) => {
        if (isOpen) {
          state.error = '';
          state.form = {
            name: '',
            description: '',
            order: props.defaultOrder,
            action: ProtocolItemActionEnum.Continuous,
            group: null,
            explicitEnd: false,
          };
        }
      }
    );

    const addCategory = async () => {
      if (!state.form.name) {
        state.error = vt('protocolUi.errCategoryNameRequired');
        return;
      }

      if (!observation.protocol.sharedState.currentProtocol?.id) {
        state.error = t('protocolUi.errCannotAddCategoryNoProtocolId');
        return;
      }

      if (
        !protocol ||
        !protocol.methods ||
        typeof protocol.methods.addCategory !== 'function'
      ) {
        state.error = t('protocolUi.serviceUnavailable');
        console.error('Protocol service is not properly initialized');
        return;
      }

      try {
        state.loading = true;
        state.error = '';

        // Options génériques : rien n'est envoyé quand elles restent désactivées
        const meta: Record<string, unknown> = {};
        if (state.form.group) {
          meta.group = state.form.group;
        }
        if (
          state.form.explicitEnd &&
          state.form.action === ProtocolItemActionEnum.Continuous
        ) {
          meta.explicitEnd = true;
        }

        await protocol.methods.addCategory({
          protocolId: observation.protocol.sharedState.currentProtocol.id,
          name: state.form.name,
          description: state.form.description || undefined,
          order: state.form.order,
          action: state.form.action,
          type: ProtocolItemTypeEnum.Category,
          ...(Object.keys(meta).length > 0 ? { meta } : {}),
        });

        // Un nouveau groupe est ajouté à la fin de la liste des groupes
        void categoryGroups.syncCategoryGroupsWithProtocol();

        $q.notify({
          type: 'positive',
          message: vt('protocolUi.categoryAdded'),
        });

        emit('category-added');
        emit('update:modelValue', false);
      } catch (error) {
        console.error('Failed to add category:', error);
        state.error = vt('protocolUi.errAddCategoryFailed');
      } finally {
        state.loading = false;
      }
    };

    return {
      vt,
      t,
      state,
      addCategory,
      actionOptions,
      groupNames,
    };
  },
});
</script>
