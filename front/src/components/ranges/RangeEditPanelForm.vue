<template>
  <div class="range-edit-panel-form" data-test="range-panel-form" @keydown.enter.prevent="onEnter">
    <div class="row items-baseline no-wrap q-mb-sm">
      <div class="text-subtitle2 col">
        {{ t(isEdit ? 'rangesUi.editTitle' : 'rangesUi.addTitle') }}
      </div>
      <div class="text-caption text-grey-7 ellipsis" data-test="range-panel-category">{{ category?.categoryName }}</div>
    </div>

    <q-input
      ref="labelInput"
      v-model="state.label"
      outlined
      dense
      hide-bottom-space
      color="accent"
      :label="t('rangePanel.label')"
      data-test="range-panel-label"
    >
      <template #append>
        <q-btn
          v-if="state.label"
          flat
          dense
          round
          size="sm"
          :style="{ color: colorPreview }"
          icon="mdi-circle"
          :aria-label="t('rangePanel.color')"
          data-test="range-panel-color"
        >
          <q-popup-proxy>
            <q-color
              v-model="state.color"
              no-header-tabs
              default-view="palette"
              data-test="range-panel-color-picker"
            />
          </q-popup-proxy>
        </q-btn>
      </template>
    </q-input>
    <div v-if="suggestions.length > 0" class="row q-gutter-xs q-mt-xs" data-test="range-panel-suggestions">
      <q-chip
        v-for="name in suggestions"
        :key="name"
        dense
        clickable
        :outline="name !== trimmedLabel"
        color="accent"
        :text-color="name === trimmedLabel ? 'white' : 'accent'"
        @click="pick(name)"
      >{{ name }}</q-chip>
    </div>
    <div v-if="isNewLabel" class="text-caption text-grey-7 q-mt-xs" data-test="range-panel-new-label">
      {{ t('rangePanel.newLabel') }}
    </div>

    <div class="range-edit-panel-form__times q-mt-sm">
      <q-input
        v-model="times.fields.startText"
        :mask="times.mask.value"
        fill-mask="_"
        outlined
        dense
        hide-bottom-space
        color="accent"
        :label="t('rangesUi.start')"
        :error="times.startInvalid.value"
        data-test="range-panel-start"
      />
      <q-input
        v-model="times.fields.endText"
        :mask="times.mask.value"
        fill-mask="_"
        outlined
        dense
        hide-bottom-space
        clearable
        color="accent"
        :label="t('rangePanel.end')"
        :error="times.endInvalid.value"
        data-test="range-panel-end"
        @clear="times.fields.endText = ''"
      />
    </div>
    <div class="text-caption text-grey-7 q-mt-xs">{{ t('rangePanel.endHint') }}</div>
    <div v-if="times.endBeforeStart.value" class="text-caption text-negative" role="alert">
      {{ t('rangesUi.endBeforeStart') }}
    </div>

    <div class="row items-center q-mt-sm no-wrap">
      <q-btn
        v-if="isEdit"
        flat
        dense
        no-caps
        color="negative"
        :label="t('rangesUi.delete')"
        data-test="range-panel-delete"
        @click="onDelete"
      />
      <q-space />
      <q-btn flat dense no-caps :label="t('dialogs.cancel')" data-test="range-panel-cancel" @click="$emit('cancel')" />
      <q-btn
        unelevated
        dense
        no-caps
        color="accent"
        text-color="white"
        class="q-px-sm q-ml-xs"
        :label="t('readingsUi.popupValidate')"
        :disable="!isValid"
        data-test="range-panel-save"
        @click="onSave"
      />
    </div>
  </div>
</template>

<script lang="ts">
import { computed, defineComponent, nextTick, onMounted, reactive, ref, type PropType } from 'vue';
import { useI18n } from 'vue-i18n';
import type { RangeEditorRequest } from 'src/composables/use-range-editing';
import { useRangeTimeFields } from './use-range-time-fields';
import type { RangePanelEditAnswer } from './use-range-edit-panel';

/** Suggestions affichées au plus. */
const MAX_SUGGESTIONS = 8;

/**
 * Étape d'édition du panneau de plage : intitulé libre avec suggestions des
 * intitulés de la ligne, début, fin facultative, couleur. Ne lit ni n'écrit
 * aucun état : émet `answer` avec la plage voulue (et la couleur choisie) ou
 * la demande de suppression.
 */
export default defineComponent({
  name: 'RangeEditPanelForm',
  props: {
    request: { type: Object as PropType<RangeEditorRequest>, required: true },
    /** Couleur actuelle d'un intitulé de la catégorie (`null` s'il n'en a pas). */
    colorOf: { type: Function as PropType<(categoryId: string, name: string) => string | null>, required: true },
  },
  emits: ['answer', 'cancel'],
  setup(props, { emit }) {
    const { t } = useI18n();
    const labelInput = ref<{ focus: () => void } | null>(null);
    const initial = props.request.initial;
    const category = computed(() =>
      props.request.categories.find((entry) => entry.categoryId === initial?.categoryId)
      ?? props.request.categories[0] ?? null);
    const times = useRangeTimeFields({
      get timeKind() { return props.request.timeKind; },
      get timeZone() { return props.request.timeZone; },
      get durationOrigin() { return props.request.durationOrigin; },
      get initial() { return initial; },
    });
    const initialColor = category.value && initial?.observableName
      ? props.colorOf(category.value.categoryId, initial.observableName)
      : null;
    const state = reactive({
      label: initial?.observableName ?? '',
      color: initialColor ?? '',
    });

    const trimmedLabel = computed(() => state.label.trim());
    const names = computed(() => category.value?.observableNames ?? []);
    const isNewLabel = computed(() => trimmedLabel.value !== '' && !names.value.includes(trimmedLabel.value));
    const suggestions = computed(() => {
      const query = trimmedLabel.value.toLocaleLowerCase();
      const matching = names.value.filter((name) => !query || name.toLocaleLowerCase().includes(query));
      return (matching.length > 0 ? matching : names.value).slice(0, MAX_SUGGESTIONS);
    });
    const colorPreview = computed(() => {
      if (state.color) return state.color;
      return category.value ? props.colorOf(category.value.categoryId, trimmedLabel.value) ?? 'currentColor' : 'currentColor';
    });

    const isValid = computed(() => !!category.value && trimmedLabel.value !== '' && times.timesValid.value);

    const pick = (name: string) => {
      state.label = name;
      if (category.value) state.color = props.colorOf(category.value.categoryId, name) ?? '';
    };

    const onSave = () => {
      if (!isValid.value || !category.value || !times.start.value) return;
      const currentColor = props.colorOf(category.value.categoryId, trimmedLabel.value);
      const answer: RangePanelEditAnswer = {
        action: 'save',
        edit: {
          rangeId: initial?.rangeId ?? null,
          categoryId: category.value.categoryId,
          observableName: trimmedLabel.value,
          start: times.start.value,
          end: times.end.value,
        },
        color: state.color && state.color !== currentColor ? state.color : null,
      };
      emit('answer', answer);
    };

    const onDelete = () => {
      if (!initial?.rangeId) return;
      const answer: RangePanelEditAnswer = { action: 'delete', rangeId: initial.rangeId };
      emit('answer', answer);
    };

    const onEnter = () => {
      if (isValid.value) onSave();
    };

    onMounted(() => {
      void nextTick(() => labelInput.value?.focus());
    });

    return {
      t,
      labelInput,
      category,
      times,
      state,
      trimmedLabel,
      isNewLabel,
      suggestions,
      colorPreview,
      isValid,
      isEdit: !!initial?.rangeId,
      pick,
      onSave,
      onDelete,
      onEnter,
    };
  },
});
</script>

<style scoped lang="scss">
.range-edit-panel-form__times {
  display: grid;
  grid-template-columns: 1fr 1fr;
  gap: 8px;
}
</style>
