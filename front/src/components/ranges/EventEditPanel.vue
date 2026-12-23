<template>
  <div
    class="event-edit-panel q-pa-md"
    role="dialog"
    :aria-label="t('eventPanel.title')"
    :style="position"
    data-test="event-edit-panel"
    @keydown.esc.stop.prevent="$emit('cancel')"
    @keydown.enter.prevent="onSave"
  >
    <div class="row items-baseline no-wrap q-mb-sm">
      <div class="text-subtitle2 col">{{ t('eventPanel.title') }}</div>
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
      :mask="times.mask.value"
      fill-mask="_"
      outlined
      dense
      hide-bottom-space
      color="accent"
      :label="t('eventPanel.date')"
      :error="times.startInvalid.value"
      data-test="event-panel-date"
    />
    <div class="row justify-end q-mt-sm q-gutter-xs">
      <q-btn flat dense no-caps :label="t('dialogs.cancel')" data-test="event-panel-cancel" @click="$emit('cancel')" />
      <q-btn
        unelevated
        dense
        no-caps
        color="accent"
        text-color="white"
        class="q-px-sm"
        :label="t('readingsUi.popupValidate')"
        :disable="!isValid"
        data-test="event-panel-save"
        @click="onSave"
      />
    </div>
  </div>
</template>

<script lang="ts">
import { computed, defineComponent, nextTick, onMounted, reactive, ref, type PropType } from 'vue';
import { useI18n } from 'vue-i18n';
import type { EventLine, NewEvent } from 'src/composables/use-event-editing';
import type { RangeEditAnchor } from 'src/composables/use-range-editing';
import type { RangeTimeKind } from 'src/pages/userspace/observation/_components/readings-side/range-time-text';
import { useRangeTimeFields } from './use-range-time-fields';

const PANEL_WIDTH = 300;
const MARGIN = 8;
const PANEL_HEIGHT_ESTIMATE = 230;

/**
 * Petit panneau d'ajout d'un événement (intitulé et date), posé près du
 * bouton qui l'a ouvert. Ne lit ni n'écrit aucun état : émet `submit` avec
 * l'événement voulu, ou `cancel`.
 */
export default defineComponent({
  name: 'EventEditPanel',
  props: {
    line: { type: Object as PropType<EventLine | null>, default: null },
    anchor: { type: Object as PropType<RangeEditAnchor | null>, default: null },
    initialDate: { type: Date as PropType<Date | null>, default: null },
    timeKind: { type: String as PropType<RangeTimeKind>, default: 'calendar' },
    timeZone: { type: String, required: true },
    durationOrigin: { type: Date as PropType<Date | null>, default: null },
  },
  emits: ['submit', 'cancel'],
  setup(props, { emit }) {
    const { t } = useI18n();
    const labelInput = ref<{ focus: () => void } | null>(null);
    const state = reactive({ label: '' });
    const times = useRangeTimeFields({
      get timeKind() { return props.timeKind; },
      get timeZone() { return props.timeZone; },
      get durationOrigin() { return props.durationOrigin; },
      get initial() { return { start: props.initialDate }; },
    });

    const suggestions = computed(() => {
      const query = state.label.trim().toLocaleLowerCase();
      return (props.line?.observableNames ?? [])
        .filter((name) => !query || name.toLocaleLowerCase().includes(query))
        .slice(0, 8);
    });
    const isValid = computed(() => !!props.line && state.label.trim() !== '' && !!times.start.value);

    const position = computed(() => {
      const width = Math.min(PANEL_WIDTH, window.innerWidth - 2 * MARGIN);
      const x = props.anchor ? props.anchor.clientX : (window.innerWidth - width) / 2;
      const y = props.anchor ? props.anchor.clientY + MARGIN : window.innerHeight / 3;
      const top = y + PANEL_HEIGHT_ESTIMATE > window.innerHeight - MARGIN && props.anchor
        ? props.anchor.clientY - MARGIN - PANEL_HEIGHT_ESTIMATE
        : y;
      return {
        width: `${width}px`,
        left: `${Math.round(Math.max(MARGIN, Math.min(x, window.innerWidth - width - MARGIN)))}px`,
        top: `${Math.round(Math.max(MARGIN, top))}px`,
      };
    });

    const onSave = () => {
      if (!isValid.value || !props.line || !times.start.value) return;
      const event: NewEvent = { categoryId: props.line.categoryId, name: state.label.trim(), date: times.start.value };
      emit('submit', event);
    };

    onMounted(() => {
      void nextTick(() => labelInput.value?.focus());
    });

    return { t, labelInput, state, times, suggestions, isValid, position, onSave };
  },
});
</script>

<style scoped lang="scss">
.event-edit-panel {
  position: fixed;
  z-index: 3000;
  background: #fff;
  border-radius: 8px;
  box-shadow: 0 6px 24px rgba(0, 0, 0, 0.18);
  border: 1px solid rgba(0, 0, 0, 0.08);
}
</style>
