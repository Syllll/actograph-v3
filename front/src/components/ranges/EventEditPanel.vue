<template>
  <div
    class="event-edit-panel q-pa-md"
    role="dialog"
    :aria-label="t(editing ? 'eventPanel.editTitle' : 'eventPanel.title')"
    :style="position"
    data-test="event-edit-panel"
    @keydown.esc.stop.prevent="$emit('cancel')"
    @keydown.enter.prevent="onSave"
  >
    <div class="row items-baseline no-wrap q-mb-sm">
      <div class="text-subtitle2 col">{{ t(editing ? 'eventPanel.editTitle' : 'eventPanel.title') }}</div>
      <div class="text-caption text-grey-7 ellipsis">{{ line?.categoryName }}</div>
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
      data-test="event-panel-label"
    />
    <div v-if="suggestions.length > 0" class="row q-gutter-xs q-mt-xs" data-test="event-panel-suggestions">
      <q-chip
        v-for="name in suggestions"
        :key="name"
        dense
        clickable
        outline
        color="accent"
        @click="state.label = name"
      >{{ name }}</q-chip>
    </div>
    <q-input
      v-model="times.fields.startText"
      class="q-mt-sm"
      :mask="times.startMask.value"
      :fill-mask="times.startFill.value"
      outlined
      dense
      hide-bottom-space
      color="accent"
      :label="t('eventPanel.date')"
      :error="times.startError.value"
      data-test="event-panel-date"
      @focus="times.enter('start')"
      @blur="times.leave('start')"
    />
    <div v-if="line?.acrossGraph" class="event-edit-panel__hint row no-wrap q-mt-sm" data-test="event-panel-hint">
      <q-icon :name="EVENT_LINE_ICON" size="18px" class="q-mr-xs" />
      <span>{{ t('eventPanel.acrossGraph') }}</span>
    </div>
    <div class="row items-center q-mt-sm q-gutter-xs">
      <q-btn
        v-if="editing"
        flat
        dense
        no-caps
        color="negative"
        :label="t('rangesUi.delete')"
        :disable="busy"
        data-test="event-panel-delete"
        @click="$emit('delete')"
      />
      <q-space />
      <q-btn flat dense no-caps :label="t('dialogs.cancel')" data-test="event-panel-cancel" @click="$emit('cancel')" />
      <q-btn
        unelevated
        dense
        no-caps
        color="accent"
        text-color="white"
        class="q-px-sm"
        :label="t('readingsUi.popupValidate')"
        :disable="!isValid || busy"
        :loading="busy"
        data-test="event-panel-save"
        @click="onSave"
      />
    </div>
  </div>
</template>

<script lang="ts">
import { computed, defineComponent, nextTick, onMounted, reactive, ref, watch, type PropType } from 'vue';
import { useI18n } from 'vue-i18n';
import type { EventLine, NewEvent } from 'src/composables/use-event-editing';
import type { RangeEditAnchor } from 'src/composables/use-range-editing';
import type { RangeTimeKind } from 'src/pages/userspace/observation/_components/readings-side/range-time-text';
import { anchoredPosition, fittedWidth } from 'src/utils/anchored-position';
import { EVENT_LINE_ICON } from './event-line-icon';
import { useRangeTimeFields } from './use-range-time-fields';

const PANEL_WIDTH = 300;
const PANEL_HEIGHT_ESTIMATE = 275;

/**
 * Petit panneau d'un événement (intitulé et date), posé près du geste qui
 * l'a ouvert : ajout, ou correction et suppression (`editing`). Un intitulé
 * d'une autre ligne (`takenNames`, casse ignorée) est refusé sur place. Ne
 * lit ni n'écrit aucun état : émet `submit` avec l'événement voulu,
 * `delete` ou `cancel`, et `date-change` à chaque date lisible ; l'hôte le ferme après l'écriture (`busy` entre-temps).
 */
export default defineComponent({
  name: 'EventEditPanel',
  props: {
    line: { type: Object as PropType<EventLine | null>, default: null },
    anchor: { type: Object as PropType<RangeEditAnchor | null>, default: null },
    initialDate: { type: Date as PropType<Date | null>, default: null },
    /** Intitulé de l'événement corrigé. */
    initialName: { type: String, default: '' },
    /** Correction d'un événement posé : « Supprimer » proposé. */
    editing: { type: Boolean, default: false },
    /** Intitulés des autres lignes, refusés ici. */
    takenNames: { type: Array as PropType<string[]>, default: () => [] },
    /** Écriture en cours. */
    busy: { type: Boolean, default: false },
    timeKind: { type: String as PropType<RangeTimeKind>, default: 'calendar' },
    timeZone: { type: String, required: true },
    durationOrigin: { type: Date as PropType<Date | null>, default: null },
  },
  emits: ['submit', 'cancel', 'delete', 'date-change'],
  setup(props, { emit }) {
    const { t } = useI18n();
    const labelInput = ref<{ focus: () => void } | null>(null);
    const state = reactive({ label: props.initialName });
    const times = useRangeTimeFields({
      get timeKind() { return props.timeKind; },
      get timeZone() { return props.timeZone; },
      get durationOrigin() { return props.durationOrigin; },
      get initial() { return { start: props.initialDate }; },
    });

    watch(times.start, (date) => emit('date-change', date), { immediate: true });

    const fold = (text: string) => text.trim().toLocaleLowerCase();
    const suggestions = computed(() => {
      const query = fold(state.label);
      return (props.line?.observableNames ?? [])
        .filter((name) => fold(name) !== query && (!query || fold(name).includes(query)))
        .slice(0, 8);
    });
    /** Intitulé de la ligne désigné par la saisie, casse ignorée ; sinon la saisie. */
    const resolvedName = computed(() => (props.line?.observableNames ?? [])
      .find((name) => fold(name) === fold(state.label)) ?? state.label.trim());
    const labelError = computed<string | null>(() => {
      const query = fold(state.label);
      if (!query || (props.line?.observableNames ?? []).some((name) => fold(name) === query)) return null;
      return props.takenNames.some((name) => fold(name) === query) ? t('rangePanel.labelTaken') : null;
    });
    const isValid = computed(() => !!props.line && state.label.trim() !== '' && !labelError.value && !!times.start.value);

    const position = computed(() => {
      const viewport = { width: window.innerWidth, height: window.innerHeight };
      const width = fittedWidth(PANEL_WIDTH, viewport);
      const { left, top } = anchoredPosition(
        props.anchor && { x: props.anchor.clientX, y: props.anchor.clientY },
        { width, height: PANEL_HEIGHT_ESTIMATE },
        viewport,
      );
      return { width: `${width}px`, left: `${left}px`, top: `${top}px` };
    });

    const onSave = () => {
      if (!isValid.value || !props.line || !times.start.value) return;
      if (props.busy) return;
      const event: NewEvent = { categoryId: props.line.categoryId, name: resolvedName.value, date: times.start.value };
      emit('submit', event);
    };

    onMounted(() => {
      void nextTick(() => labelInput.value?.focus());
    });

    return { t, EVENT_LINE_ICON, labelInput, state, times, suggestions, labelError, isValid, position, onSave };
  },
});
</script>

<style scoped lang="scss">
.event-edit-panel {
  position: fixed;
  z-index: 3000;
  background: var(--surface);
  border-radius: 8px;
  box-shadow: 0 6px 24px rgba(0, 0, 0, 0.18);
  border: 1px solid var(--line);
}

.event-edit-panel__hint {
  font-size: 0.8rem;
  line-height: 1.35;
  color: var(--text-muted);
}
</style>
