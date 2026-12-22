<template>
  <DDialog
    :model-value="modelValue"
    @update:model-value="$emit('update:modelValue', $event)"
    :title="vt('protocolUi.modalEditCategoryTitle')"
  >
    <div>
      <div v-if="state.error" class="text-negative q-mb-md">
        {{ state.error }}
      </div>

      <q-form @submit.prevent="editCategory" class="q-gutter-md">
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
            :disable="state.loading"
          />
          <div
            v-if="lingeringEnd"
            class="text-caption text-grey-7 q-mt-xs"
            data-testid="lingering-state-end-hint"
          >
            {{ t('protocolUi.stateEnd.lingeringHint', lingeringEnd) }}
          </div>
        </div>
      </q-form>
    </div>
    <template #actions>
      <DCancelBtn
        @click="$emit('update:modelValue', false)"
        :label="t('dialogs.cancel')"
      />
      <DSubmitBtn
        @click="editCategory"
        :label="t('components.DModal.save')"
        :disable="state.loading"
        :loading="state.loading"
      />
    </template>
  </DDialog>
</template>

<script lang="ts">
import { defineComponent, reactive, watch, PropType, computed } from 'vue';
import { useQuasar } from 'quasar';
import {
  ProtocolItem,
  ProtocolItemTypeEnum,
  ProtocolItemActionEnum,
  EditItemDto,
} from '@services/observations/protocol.service';
import { useObservation } from 'src/composables/use-observation';
import { useI18n } from 'vue-i18n';
import { useChronicleVocabulary } from 'src/composables/use-chronicle-vocabulary';
import {
  getCategoryGroup,
  getStateEndObservable,
  hasExplicitStateEnd,
} from '@actograph/core';
import {
  categoryEditRenamesReadings,
  countStateEndReadings,
  explicitEndMetaChange,
  listCategoryGroupNames,
} from 'src/utils/protocol-groups';
import { waitForPendingReadingSynchronization } from 'src/composables/use-observation/use-readings';
import CategoryOptionsFields from './CategoryOptionsFields.vue';
import { useCategoryGroups } from '../_composables/use-category-groups';

import {
  DDialog,
  DCancelBtn,
  DSubmitBtn,
} from '@lib-improba/components';

export default defineComponent({
  name: 'EditCategoryModal',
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
    category: {
      type: Object as PropType<ProtocolItem | null>,
      default: null,
    },
    categoryIndex: {
      type: Number,
      default: 0,
    },
  },

  emits: ['update:modelValue', 'category-updated'],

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
      initialOrder: 0,
      form: {
        id: '',
        name: '',
        description: '',
        order: 0,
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

    // Passer la catégorie en discrète décoche la fin explicite
    watch(
      () => state.form.action,
      (action) => {
        if (action === ProtocolItemActionEnum.Discrete) {
          state.form.explicitEnd = false;
        }
      }
    );

    /** Demande confirmation avant de retirer le bouton « Fin » (relevés conservés). */
    const confirmDisableStateEnd = (count: number): Promise<boolean> =>
      new Promise((resolve) => {
        $q.dialog({
          title: t('protocolUi.stateEnd.disableTitle'),
          message: t('protocolUi.stateEnd.disableConfirm', { count }),
          cancel: true,
          persistent: true,
        })
          .onOk(() => resolve(true))
          .onCancel(() => resolve(false))
          .onDismiss(() => resolve(false));
      });

    watch(
      () => props.category,
      (category) => {
        if (category) {
          state.initialOrder = props.categoryIndex;
          state.form = {
            id: category.id,
            name: category.name,
            description: category.description || '',
            order: props.categoryIndex,
            action: category.action || ProtocolItemActionEnum.Continuous,
            group: getCategoryGroup(category),
            explicitEnd: hasExplicitStateEnd(category),
          };
        }
      },
      { immediate: true }
    );

    watch(
      () => props.modelValue,
      (isOpen) => {
        if (isOpen) {
          state.error = '';
        }
      }
    );

    const editCategory = async () => {
      if (!state.form.name) {
        state.error = vt('protocolUi.errCategoryNameRequired');
        return;
      }

      if (!observation.protocol.sharedState.currentProtocol?.id) {
        state.error = t('protocolUi.errCannotEditCategoryNoProtocolId');
        return;
      }

      if (!state.form.id) {
        state.error = t('protocolUi.errCannotEditCategoryNoCategoryId');
        return;
      }

      if (
        !protocol ||
        !protocol.methods ||
        typeof protocol.methods.editProtocolItem !== 'function'
      ) {
        state.error = t('protocolUi.serviceUnavailable');
        console.error('Protocol service is not properly initialized');
        return;
      }

      const category = props.category;
      const endObservable = getStateEndObservable(category);
      const isContinuous = state.form.action !== ProtocolItemActionEnum.Discrete;
      const wasExplicitEnd = hasExplicitStateEnd(category);
      const nextExplicitEnd = isContinuous && state.form.explicitEnd;

      // Désactivation alors que des relevés de fin existent : ils sont toujours
      // conservés, mais l'utilisateur doit le confirmer. Annuler ne change rien.
      if (wasExplicitEnd && !nextExplicitEnd && endObservable) {
        const count = countStateEndReadings(
          observation.readings.sharedState.currentReadings,
          endObservable.name
        );
        if (count > 0 && !(await confirmDisableStateEnd(count))) {
          state.form.explicitEnd = true;
          if (!isContinuous) {
            state.form.action = category?.action || ProtocolItemActionEnum.Continuous;
          }
          return;
        }
      }

      // `meta` n'est envoyé que s'il change, fusionné avec l'existant
      // (position, taille…) ; les options restées désactivées n'y sont pas ajoutées.
      const metaChanges: Record<string, unknown> = {};
      if (state.form.group !== getCategoryGroup(category)) {
        metaChanges.group = state.form.group;
      }
      const explicitEndChange = explicitEndMetaChange(wasExplicitEnd, nextExplicitEnd, !!endObservable);
      if (explicitEndChange !== undefined) {
        metaChanges.explicitEnd = explicitEndChange;
      }

      try {
        state.loading = true;
        state.error = '';

        const editPayload: EditItemDto = {
          id: state.form.id,
          protocolId: observation.protocol.sharedState.currentProtocol.id,
          name: state.form.name,
          description: state.form.description || undefined,
          action: state.form.action,
          type: ProtocolItemTypeEnum.Category,
        };
        // Only send order when explicitly changed to avoid unintended reordering
        if (state.form.order !== state.initialOrder) {
          editPayload.order = state.form.order;
        }
        if (Object.keys(metaChanges).length > 0) {
          editPayload.meta = { ...(category?.meta || {}), ...metaChanges };
        }
        // Le renommage renomme aussi les relevés de fin côté API : les
        // écritures locales en attente d'abord, comme pour le modèle.
        if (categoryEditRenamesReadings(category, state.form.name)) {
          await waitForPendingReadingSynchronization();
        }
        await protocol.methods.editProtocolItem(editPayload);

        // L'API a renommé l'observable de fin et ses relevés avec la catégorie :
        // on reflète le renommage dans les relevés chargés.
        if (endObservable && category && state.form.name !== category.name) {
          const items = (protocol.sharedState.currentProtocol?._items ??
            []) as ProtocolItem[];
          const reloaded = items.find((item) => item.id === category.id);
          const renamedEnd = getStateEndObservable(reloaded);
          if (renamedEnd && renamedEnd.name !== endObservable.name) {
            observation.readings.methods.applyServerReadingsRename(
              endObservable.name,
              renamedEnd.name
            );
          }
        }

        void categoryGroups.syncCategoryGroupsWithProtocol();

        $q.notify({
          type: 'positive',
          message: vt('protocolUi.categoryEdited'),
        });

        emit('category-updated');
        emit('update:modelValue', false);
      } catch (error: unknown) {
        console.error('Failed to edit category:', error);
        const err = error as { response?: { data?: { message?: string | string[] } }; message?: string };
        const apiMessage = err?.response?.data?.message;
        const message = Array.isArray(apiMessage)
          ? apiMessage.join('. ')
          : apiMessage || err?.message || t('protocolUi.errEditCategoryFailed');
        state.error = message;
      } finally {
        state.loading = false;
      }
    };

    /** Observable de fin conservé sans fin explicite (il a encore des relevés). */
    const lingeringEnd = computed(() => {
      const endObservable = getStateEndObservable(props.category);
      if (!endObservable || state.form.explicitEnd) return null;
      return {
        name: endObservable.name,
        count: countStateEndReadings(observation.readings.sharedState.currentReadings, endObservable.name),
      };
    });

    return {
      vt,
      lingeringEnd,
      t,
      state,
      editCategory,
      actionOptions,
      groupNames,
    };
  },
});
</script>
