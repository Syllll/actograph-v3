<template>
  <div
    class="range-edit-panel-form"
    data-test="range-panel-form"
    @keydown.enter.prevent="onEnter"
    @keydown.delete="onDeleteKey"
  >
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
      :error="!!labelError"
      :error-message="labelError ?? undefined"
      data-test="range-panel-label"
    >
      <template #append>
        <q-btn
          v-if="state.label"
          flat
          dense
          round
          size="sm"
          tabindex="-1"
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
        outline
        color="accent"
        text-color="accent"
        @click="pick(name)"
      >{{ name }}</q-chip>
    </div>

    <div class="range-edit-panel-form__times q-mt-sm">
      <q-input
        v-model="times.fields.startText"
        :mask="times.startMask.value"
        :fill-mask="times.startFill.value"
        outlined
        dense
        hide-bottom-space
        color="accent"
        :label="t('rangesUi.start')"
        :error="times.startError.value"
        data-test="range-panel-start"
        @focus="times.enter('start')"
        @blur="times.leave('start')"
      />
      <q-input
        v-model="times.fields.endText"
        :mask="times.endMask.value"
        :fill-mask="times.endFill.value"
        outlined
        dense
        hide-bottom-space
        clearable
        color="accent"
        :label="t('rangePanel.end')"
        :placeholder="endPlaceholder"
        stack-label
        :error="times.endError.value"
        data-test="range-panel-end"
        @focus="times.enter('end')"
        @blur="times.leave('end')"
        @clear="times.fields.endText = ''"
      />
    </div>
    <div v-if="times.orderError.value" class="text-caption text-negative" role="alert">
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
import { computed, defineComponent, nextTick, onMounted, reactive, ref, watch, type PropType } from 'vue';
import { useI18n } from 'vue-i18n';
import type { RangeEditorRequest } from 'src/composables/use-range-editing';
import { formatRangeTime } from 'src/pages/userspace/observation/_components/readings-side/range-time-text';
import { useRangeTimeFields } from './use-range-time-fields';
import type { RangePanelEditAnswer } from './use-range-edit-panel';

/** Suggestions affichées au plus. */
const MAX_SUGGESTIONS = 8;
/** Un jour (ms) : en dates seules, la veille du début suivant. */
const DAY_MS = 86_400_000;

/**
 * Étape d'édition du panneau de plage : intitulé libre avec suggestions des
 * intitulés portés par les plages de la ligne, début, fin facultative,
 * couleur. Un intitulé de la ligne est retrouvé sans tenir compte de la
 * casse ; un intitulé d'une autre ligne est refusé sur place (un nom est
 * unique dans le protocole). Ne lit ni n'écrit aucun état : émet `answer`
 * avec la plage voulue (et la couleur choisie) ou la demande de suppression,
 * et `dirty` quand un champ a été modifié.
 */
export default defineComponent({
  name: 'RangeEditPanelForm',
  props: {
    request: { type: Object as PropType<RangeEditorRequest>, required: true },
    /** Couleur actuelle d'un intitulé de la catégorie (`null` s'il n'en a pas). */
    colorOf: { type: Function as PropType<(categoryId: string, name: string) => string | null>, required: true },
  },
  /** `answer` : par un clic ; `key-answer` : par le clavier (Entrée, Suppr). */
  emits: ['answer', 'key-answer', 'cancel', 'dirty'],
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

    const fold = (text: string) => text.trim().toLocaleLowerCase();
    const trimmedLabel = computed(() => state.label.trim());
    const names = computed(() => category.value?.observableNames ?? []);
    /** Intitulé de la ligne désigné par la saisie, casse ignorée ; sinon la saisie. */
    const resolvedLabel = computed(() =>
      names.value.find((name) => fold(name) === fold(trimmedLabel.value)) ?? trimmedLabel.value);
    /** Intitulés portés par au moins une plage de la ligne (tous, sans la liste des plages). */
    const usedNames = computed(() => {
      const ranges = category.value?.ranges;
      if (!ranges) return names.value;
      const used = new Set(ranges.map((range) => range.observableName));
      return names.value.filter((name) => used.has(name));
    });
    const suggestions = computed(() => {
      const query = fold(trimmedLabel.value);
      return usedNames.value
        .filter((name) => fold(name) !== query && (!query || fold(name).includes(query)))
        .slice(0, MAX_SUGGESTIONS);
    });
    /** Intitulé déjà pris dans une autre ligne. */
    const labelError = computed<string | null>(() => {
      const query = fold(trimmedLabel.value);
      if (!query || names.value.some((name) => fold(name) === query)) return null;
      const taken = (props.request.protocolObservableNames ?? []).some((name) => fold(name) === query);
      return taken ? t('rangePanel.labelTaken') : null;
    });
    const colorPreview = computed(() => {
      if (state.color) return state.color;
      return category.value ? props.colorOf(category.value.categoryId, resolvedLabel.value) ?? 'currentColor' : 'currentColor';
    });

    /** Fin vide : jusqu'au début de la plage suivante de la ligne, sinon en cours. */
    const endPlaceholder = computed(() => {
      const startMs = times.start.value?.getTime();
      const next = startMs === undefined ? null : (category.value?.ranges ?? [])
        .filter((range) => range.rangeId !== initial?.rangeId && range.start.getTime() > startMs)
        .reduce<Date | null>((best, range) => (!best || range.start < best ? range.start : best), null);
      if (!next) return t('rangePanel.endOpen');
      const options = { kind: props.request.timeKind, timeZone: props.request.timeZone, durationOrigin: props.request.durationOrigin };
      // Dates seules : la plage s'arrête la veille du début suivant.
      const shown = props.request.timeKind === 'date' ? new Date(next.getTime() - DAY_MS) : next;
      return t('rangePanel.endUntil', { date: formatRangeTime(shown, options) });
    });

    const isValid = computed(() => !!category.value && trimmedLabel.value !== '' && !labelError.value
      && times.timesValid.value);

    const initialFields = { label: state.label, color: state.color, start: times.fields.startText, end: times.fields.endText };
    const dirty = computed(() => state.label !== initialFields.label || state.color !== initialFields.color
      || times.fields.startText !== initialFields.start || times.fields.endText !== initialFields.end);
    watch(dirty, (value) => emit('dirty', value), { immediate: true });

    const pick = (name: string) => {
      state.label = name;
      if (category.value) state.color = props.colorOf(category.value.categoryId, name) ?? '';
    };

    const onSave = (event?: Event, viaKeyboard = false) => {
      if (!isValid.value || !category.value || !times.start.value) return;
      const currentColor = props.colorOf(category.value.categoryId, resolvedLabel.value);
      const answer: RangePanelEditAnswer = {
        action: 'save',
        edit: {
          rangeId: initial?.rangeId ?? null,
          categoryId: category.value.categoryId,
          observableName: resolvedLabel.value,
          start: times.start.value,
          end: times.end.value,
        },
        color: state.color && state.color !== currentColor ? state.color : null,
      };
      emit(viaKeyboard ? 'key-answer' : 'answer', answer);
    };

    const onDelete = (event?: Event, viaKeyboard = false) => {
      if (!initial?.rangeId) return;
      const answer: RangePanelEditAnswer = { action: 'delete', rangeId: initial.rangeId };
      emit(viaKeyboard ? 'key-answer' : 'answer', answer);
    };

    const onEnter = () => {
      if (isValid.value) onSave(undefined, true);
    };

    /** Suppr hors d'un champ de saisie, sur une plage existante : « Supprimer ». */
    const onDeleteKey = (event: KeyboardEvent) => {
      if (event.key !== 'Delete' || !initial?.rangeId) return;
      const target = event.target as HTMLElement | null;
      if (target && (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA' || target.isContentEditable)) return;
      event.preventDefault();
      onDelete(undefined, true);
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
      suggestions,
      labelError,
      endPlaceholder,
      colorPreview,
      isValid,
      isEdit: !!initial?.rangeId,
      pick,
      onSave,
      onDelete,
      onEnter,
      onDeleteKey,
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
