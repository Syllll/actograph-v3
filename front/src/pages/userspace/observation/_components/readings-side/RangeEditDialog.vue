<template>
  <q-dialog ref="dialogRef" class="actograph-dialog" @hide="onDialogHide">
    <q-card class="range-edit-dialog" data-test="range-edit-dialog">
      <q-card-section class="q-pb-none">
        <h5 class="range-edit-dialog__title q-ma-none">
          {{ t(isEdit ? 'rangesUi.editTitle' : 'rangesUi.addTitle') }}
        </h5>
      </q-card-section>

      <q-card-section class="range-edit-dialog__grid">
        <q-select
          v-model="state.categoryId"
          class="range-edit-dialog__span-2"
          :options="categoryOptions"
          option-label="label"
          option-value="value"
          emit-value
          map-options
          outlined
          dense
          hide-bottom-space
          color="accent"
          :label="t('rangesUi.category')"
          data-test="range-category"
          @update:model-value="onCategoryChange"
        >
          <template #option="scope">
            <q-item v-bind="scope.itemProps">
              <q-item-section>
                <q-item-label>{{ scope.opt.label }}</q-item-label>
                <q-item-label v-if="scope.opt.group" caption>{{ scope.opt.group }}</q-item-label>
              </q-item-section>
            </q-item>
          </template>
        </q-select>

        <q-select
          v-model="state.observableName"
          class="range-edit-dialog__span-2"
          :options="observableOptions"
          outlined
          dense
          hide-bottom-space
          color="accent"
          :label="t('rangesUi.observable')"
          :disable="!state.categoryId"
          data-test="range-observable"
        />

        <q-input
          v-model="state.startText"
          :mask="startMask"
          :fill-mask="startFill"
          outlined
          dense
          hide-bottom-space
          color="accent"
          :label="t('rangesUi.start')"
          :error="startError"
          @focus="enter('start')"
          @blur="leave('start')"
          data-test="range-start"
        />
        <q-input
          v-model="state.endText"
          :mask="endMask"
          :fill-mask="endFill"
          outlined
          dense
          hide-bottom-space
          clearable
          color="accent"
          :label="t('rangesUi.endOptional')"
          :error="endError"
          @focus="enter('end')"
          @blur="leave('end')"
          data-test="range-end"
          @clear="state.endText = ''"
        />
        <div class="range-edit-dialog__span-2 text-caption text-grey-7">
          {{ t('rangesUi.endHint') }}
        </div>
      </q-card-section>

      <q-card-section v-if="orderError" class="text-negative q-pt-none" role="alert">
        {{ t('rangesUi.endBeforeStart') }}
      </q-card-section>

      <q-card-actions align="right" class="q-gutter-md q-px-md q-pb-md">
        <q-btn
          v-if="canDelete"
          flat
          no-caps
          rounded
          color="negative"
          :label="t('rangesUi.delete')"
          data-test="range-delete"
          @click="onDeleteClick"
        />
        <q-space />
        <q-btn flat unelevated no-caps rounded :label="t('dialogs.cancel')" @click="onDialogCancel" />
        <q-btn
          unelevated
          no-caps
          rounded
          color="accent"
          text-color="white"
          :label="t('readingsUi.popupValidate')"
          :disable="!isValid"
          data-test="range-save"
          @click="onOkClick"
        />
      </q-card-actions>
    </q-card>
  </q-dialog>
</template>

<script lang="ts">
import { computed, defineComponent, reactive, toRef, type PropType } from 'vue';
import { useI18n } from 'vue-i18n';
import { useDialogPluginComponent } from 'quasar';
import type { RangeTimeKind } from './range-time-text';
import { useRangeTimeFields } from 'src/components/ranges/use-range-time-fields';
import type {
  RangeCategoryOption,
  RangeEditDialogResult,
  RangeEditInitial,
} from './range-edit-types';


/**
 * Éditeur d'une plage (catégorie, observable existant, début, fin facultative).
 * Ne lit ni n'écrit aucun état : il renvoie la plage voulue par `ok`, et
 * l'appelant la planifie (`planRangeEdit`) et gère les conflits.
 * Utilisable avec `Dialog.create` ou dans un gabarit.
 */
export default defineComponent({
  name: 'RangeEditDialog',
  props: {
    categories: { type: Array as PropType<RangeCategoryOption[]>, required: true },
    initial: { type: Object as PropType<RangeEditInitial | null>, default: null },
    timeKind: { type: String as PropType<RangeTimeKind>, default: 'calendar' },
    timeZone: { type: String, required: true },
    durationOrigin: { type: Date as PropType<Date | null>, default: null },
    /** Propose « Supprimer » en modification (vrai par défaut). */
    allowDelete: { type: Boolean, default: true },
  },
  emits: [...useDialogPluginComponent.emits],
  setup(props) {
    const { t } = useI18n();
    const { dialogRef, onDialogHide, onDialogOK, onDialogCancel } = useDialogPluginComponent();
    const firstCategory = props.categories[0];
    const initialCategory = props.categories.find((c) => c.categoryId === props.initial?.categoryId)
      ?? (props.initial?.categoryId ? undefined : firstCategory);
    const times = useRangeTimeFields(props);
    const state = reactive({
      categoryId: initialCategory?.categoryId ?? null as string | null,
      observableName: props.initial?.observableName
        ?? initialCategory?.observableNames[0]
        ?? null as string | null,
      startText: toRef(times.fields, 'startText'),
      endText: toRef(times.fields, 'endText'),
    });

    const isEdit = computed(() => !!props.initial?.rangeId);
    const canDelete = computed(() => isEdit.value && props.allowDelete);
    const { startMask, endMask, startFill, endFill, start, end, startError, endError, orderError, timesValid, enter, leave } = times;

    const categoryOptions = computed(() => props.categories.map((category) => ({
      label: category.categoryName,
      value: category.categoryId,
      group: category.group,
    })));
    const selectedCategory = computed(() =>
      props.categories.find((category) => category.categoryId === state.categoryId) ?? null);
    const observableOptions = computed(() => selectedCategory.value?.observableNames ?? []);

    const onCategoryChange = () => {
      if (!observableOptions.value.includes(state.observableName ?? '')) {
        state.observableName = observableOptions.value[0] ?? null;
      }
    };

    const isValid = computed(() => !!selectedCategory.value &&
      !!state.observableName && observableOptions.value.includes(state.observableName) &&
      timesValid.value);

    const onOkClick = () => {
      if (!isValid.value || !start.value || !state.categoryId || !state.observableName) return;
      const result: RangeEditDialogResult = {
        action: 'save',
        edit: {
          rangeId: props.initial?.rangeId ?? null,
          categoryId: state.categoryId,
          observableName: state.observableName,
          start: start.value,
          end: end.value,
        },
      };
      onDialogOK(result);
    };

    const onDeleteClick = () => {
      if (!props.initial?.rangeId) return;
      const result: RangeEditDialogResult = { action: 'delete', rangeId: props.initial.rangeId };
      onDialogOK(result);
    };

    return {
      t,
      dialogRef,
      onDialogHide,
      onDialogCancel,
      state,
      isEdit,
      canDelete,
      startMask,
      endMask,
      startFill,
      endFill,
      categoryOptions,
      observableOptions,
      onCategoryChange,
      startError,
      endError,
      orderError,
      enter,
      leave,
      isValid,
      onOkClick,
      onDeleteClick,
    };
  },
});
</script>

<style scoped lang="scss">
.range-edit-dialog {
  width: min(480px, 92vw);
}

.range-edit-dialog__title {
  font-size: 1.15rem;
  font-weight: 500;
}

.range-edit-dialog__grid {
  display: grid;
  grid-template-columns: 1fr 1fr;
  gap: 12px;
}

.range-edit-dialog__span-2 {
  grid-column: span 2;
}
</style>
