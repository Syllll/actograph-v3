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
          :label="vt('rangesUi.category')"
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
          :mask="mask"
          fill-mask="_"
          outlined
          dense
          hide-bottom-space
          color="accent"
          :label="t('rangesUi.start')"
          :error="state.startText !== '' && !start"
          data-test="range-start"
        />
        <q-input
          v-model="state.endText"
          :mask="mask"
          fill-mask="_"
          outlined
          dense
          hide-bottom-space
          clearable
          color="accent"
          :label="t('rangesUi.endOptional')"
          :error="endInvalid"
          data-test="range-end"
          @clear="state.endText = ''"
        />
        <div class="range-edit-dialog__span-2 text-caption text-grey-7">
          {{ t('rangesUi.endHint') }}
        </div>
      </q-card-section>

      <q-card-section v-if="endBeforeStart" class="text-negative q-pt-none" role="alert">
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
import { computed, defineComponent, reactive, type PropType } from 'vue';
import { useI18n } from 'vue-i18n';
import { useChronicleVocabulary } from 'src/composables/use-chronicle-vocabulary';
import { useDialogPluginComponent } from 'quasar';
import type { RangeEdit } from '@actograph/core';
import {
  formatRangeTime,
  RANGE_TIME_MASKS,
  readRangeTimeField,
  type RangeTimeKind,
} from './range-time-text';

/** Catégorie proposée : seules ses observables d'état sont listées. */
export interface RangeCategoryOption {
  categoryId: string;
  categoryName: string;
  group: string | null;
  observableNames: string[];
}

/** Valeurs initiales ; `rangeId` présent : modification d'une plage existante. */
export interface RangeEditInitial {
  rangeId?: string | null;
  categoryId?: string | null;
  observableName?: string | null;
  start?: Date | null;
  end?: Date | null;
}

export type RangeEditDialogResult =
  | { action: 'save'; edit: RangeEdit }
  | { action: 'delete'; rangeId: string };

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
    const { vt } = useChronicleVocabulary();
    const { dialogRef, onDialogHide, onDialogOK, onDialogCancel } = useDialogPluginComponent();
    const timeOptions = computed(() => ({
      kind: props.timeKind,
      timeZone: props.timeZone,
      durationOrigin: props.durationOrigin,
    }));

    const firstCategory = props.categories[0];
    const initialCategory = props.categories.find((c) => c.categoryId === props.initial?.categoryId)
      ?? (props.initial?.categoryId ? undefined : firstCategory);
    const state = reactive({
      categoryId: initialCategory?.categoryId ?? null as string | null,
      observableName: props.initial?.observableName
        ?? initialCategory?.observableNames[0]
        ?? null as string | null,
      startText: formatRangeTime(props.initial?.start ?? null, timeOptions.value),
      endText: formatRangeTime(props.initial?.end ?? null, timeOptions.value),
    });

    const isEdit = computed(() => !!props.initial?.rangeId);
    const canDelete = computed(() => isEdit.value && props.allowDelete);
    const mask = computed(() => RANGE_TIME_MASKS[props.timeKind]);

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

    const isBlank = (text: string) => !text || !/\d/.test(text);
    const start = computed(() => readRangeTimeField(state.startText, props.initial?.start ?? null, timeOptions.value));
    const end = computed(() => isBlank(state.endText)
      ? null
      : readRangeTimeField(state.endText, props.initial?.end ?? null, timeOptions.value));
    const endInvalid = computed(() => !isBlank(state.endText) && !end.value);
    const endBeforeStart = computed(() => !!start.value && !!end.value && end.value.getTime() <= start.value.getTime());

    const isValid = computed(() => !!selectedCategory.value &&
      !!state.observableName && observableOptions.value.includes(state.observableName) &&
      !!start.value && !endInvalid.value && !endBeforeStart.value);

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
      vt,
      t,
      dialogRef,
      onDialogHide,
      onDialogCancel,
      state,
      isEdit,
      canDelete,
      mask,
      categoryOptions,
      observableOptions,
      onCategoryChange,
      start,
      endInvalid,
      endBeforeStart,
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
