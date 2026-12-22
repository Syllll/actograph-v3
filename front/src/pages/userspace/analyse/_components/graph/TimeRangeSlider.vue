<template>
  <div
    class="time-range-slider row items-center no-wrap q-gutter-x-sm q-px-md q-py-xs"
    role="group"
    :aria-label="$t('graphUi.timeRange.groupLabel')"
  >
    <!--
      Réglette de plage de temps visible (zoom temporel par double curseur).
      Ne change pas les données : seule la plage affichée sur l'axe X change.
    -->
    <q-input
      v-model="fields.start"
      dense
      outlined
      hide-bottom-space
      class="time-range-field"
      data-test="time-range-start"
      :label="$t('graphUi.timeRange.from')"
      :aria-label="$t('graphUi.timeRange.fromAria')"
      :placeholder="placeholder"
      :disable="isDisabled"
      :error="!!errors.start"
      :error-message="errorMessage('start')"
      @focus="editing.start = true"
      @blur="methods.commitField('start')"
      @keyup.enter="methods.commitField('start')"
      @keyup.esc="methods.cancelField('start')"
    />
    <div
      ref="trackRef"
      class="col time-range-track-wrapper"
      @mouseenter="hovering = true"
      @mouseleave="hovering = false"
    >
      <!-- Poignées proches : une seule bulle « début – fin » au lieu de deux
           bulles qui se chevauchent. -->
      <div
        v-if="mergedBubble && (hovering || dragging)"
        class="time-range-merged-bubble"
        data-test="time-range-merged-bubble"
        :style="{ left: `${mergedBubble.leftPercent}%` }"
      >
        {{ mergedBubble.text }}
      </div>
      <q-range
        class="time-range-track"
        data-test="time-range-track"
        :model-value="positions"
        :min="0"
        :max="resolution"
        :step="1"
        drag-range
        :label="!mergedBubble"
        :left-label-value="labels.start"
        :right-label-value="labels.end"
        :disable="isDisabled"
        :aria-label="$t('graphUi.timeRange.trackAria')"
        @update:model-value="methods.onSlide"
        @change="methods.onSlideEnd"
      />
      <!-- Piste resserrée : place de la portion affichée dans toute la chronique. -->
      <div
        v-if="overview"
        class="time-range-overview"
        data-test="time-range-overview"
        aria-hidden="true"
      >
        <div class="time-range-overview__window" :style="overview" />
      </div>
    </div>
    <q-input
      v-model="fields.end"
      dense
      outlined
      hide-bottom-space
      class="time-range-field"
      data-test="time-range-end"
      :label="$t('graphUi.timeRange.to')"
      :aria-label="$t('graphUi.timeRange.toAria')"
      :placeholder="placeholder"
      :disable="isDisabled"
      :error="!!errors.end"
      :error-message="errorMessage('end')"
      @focus="editing.end = true"
      @blur="methods.commitField('end')"
      @keyup.enter="methods.commitField('end')"
      @keyup.esc="methods.cancelField('end')"
    />
    <q-btn
      flat
      dense
      no-caps
      color="primary"
      icon="mdi-arrow-expand-horizontal"
      data-test="time-range-show-all"
      :label="$t('graphUi.timeRange.showAll')"
      :disable="isDisabled || !isActive"
      @click="methods.showAll"
    />
  </div>
</template>

<script lang="ts">
import { computed, defineComponent, reactive, ref, watch, type PropType } from 'vue';
import { useI18n } from 'vue-i18n';
import {
  TIME_RANGE_SLIDER_RESOLUTION,
  clampVisibleRange,
  formatRangeBoundary,
  rangeBoundaryPlaceholderKey,
  mergedRangeBubbleLabel,
  nextTrackWindow,
  rangeToSliderPositions,
  shouldMergeRangeBubbles,
  sliderPositionsToRange,
  validateRangeBoundary,
  type RangeBoundaryError,
  type SliderPositions,
  type TimeBoundsMs,
  type TimeRangeFieldMode,
} from 'src/utils/graph-time-range';

type Edge = 'start' | 'end';

/** Piste la plus courte : au-dessous, un cran vaudrait moins que la précision affichée. */
const MIN_TRACK_MS = 1000;
const MIN_TRACK_DATE_ONLY_MS = 10 * 24 * 60 * 60 * 1000;

export default defineComponent({
  name: 'TimeRangeSlider',
  props: {
    /** Bornes de données de la chronique ; null tant que le graphe n'est pas prêt. */
    dataBounds: {
      type: Object as PropType<TimeBoundsMs | null>,
      default: null,
    },
    /** Plage visible ; null = toute la chronique. */
    modelValue: {
      type: Object as PropType<TimeBoundsMs | null>,
      default: null,
    },
    mode: {
      type: String as PropType<TimeRangeFieldMode>,
      default: 'calendar',
    },
    timeZone: {
      type: String,
      default: undefined,
    },
    dateOnly: {
      type: Boolean,
      default: false,
    },
    disable: {
      type: Boolean,
      default: false,
    },
  },
  emits: {
    /** Pendant le glissement (aperçu). */
    'update:modelValue': (_range: TimeBoundsMs | null) => true,
    /** Plage validée : fin du glissement, saisie, « Tout afficher ». */
    change: (_range: TimeBoundsMs | null) => true,
  },
  setup(props, { emit }) {
    const { t } = useI18n();
    const resolution = TIME_RANGE_SLIDER_RESOLUTION;
    /** Positions locales pendant un glissement ; null hors glissement. */
    const dragPositions = ref<SliderPositions | null>(null);
    /** Portion de la chronique couverte par la piste ; null = toute la chronique. */
    const track = ref<TimeBoundsMs | null>(null);
    const editing = reactive({ start: false, end: false });
    const errors = reactive<Record<Edge, RangeBoundaryError | null>>({ start: null, end: null });
    const trackRef = ref<HTMLElement | null>(null);
    const hovering = ref(false);
    /** Largeur de la piste, relue à chaque déplacement des poignées. */
    const trackWidth = ref(0);
    const fields = reactive({ start: '', end: '' });

    const fieldOptions = computed(() => ({
      mode: props.mode,
      timeZone: props.timeZone,
      dateOnly: props.dateOnly,
    }));

    const isDisabled = computed(
      () => props.disable || !props.dataBounds || !(props.dataBounds.endMs > props.dataBounds.startMs),
    );

    const currentRange = computed<TimeBoundsMs | null>(() =>
      dragPositions.value
        ? sliderPositionsToRange(dragPositions.value, props.dataBounds, track.value)
        : clampVisibleRange(props.modelValue, props.dataBounds),
    );

    const isActive = computed(() => currentRange.value !== null);

    const shownRange = computed<TimeBoundsMs | null>(
      () => currentRange.value ?? props.dataBounds ?? null,
    );

    const positions = computed<SliderPositions>(
      () => dragPositions.value ?? rangeToSliderPositions(props.modelValue, props.dataBounds, track.value),
    );

    // La piste ne se recale qu'une fois la poignée relâchée.
    watch(
      [() => props.modelValue, () => props.dataBounds, () => props.dateOnly, () => dragPositions.value === null],
      () => {
        if (dragPositions.value) return;
        const next = nextTrackWindow(track.value, props.modelValue, props.dataBounds,
          props.dateOnly ? MIN_TRACK_DATE_ONLY_MS : MIN_TRACK_MS);
        if (next?.startMs !== track.value?.startMs || next?.endMs !== track.value?.endMs) track.value = next;
      },
      { immediate: true },
    );

    /** Style du repère de la piste dans toute la chronique. */
    const overview = computed(() => {
      const data = props.dataBounds;
      if (!track.value || !data) return null;
      const span = data.endMs - data.startMs;
      return {
        left: `${((track.value.startMs - data.startMs) / span) * 100}%`,
        width: `${((track.value.endMs - track.value.startMs) / span) * 100}%`,
      };
    });

    const labels = computed(() => ({
      start: shownRange.value ? formatRangeBoundary(shownRange.value.startMs, fieldOptions.value) : '',
      end: shownRange.value ? formatRangeBoundary(shownRange.value.endMs, fieldOptions.value) : '',
    }));

    const placeholder = computed(() =>
      t(`graphUi.timeRange.placeholder.${rangeBoundaryPlaceholderKey(fieldOptions.value)}`));

    watch(positions, () => {
      trackWidth.value = trackRef.value?.clientWidth ?? 0;
    }, { immediate: true, flush: 'post' });

    const mergedBubble = computed(() => {
      if (!shouldMergeRangeBubbles({
        positions: positions.value,
        trackWidthPx: trackWidth.value,
        startLabel: labels.value.start,
        endLabel: labels.value.end,
      })) return null;
      return {
        text: mergedRangeBubbleLabel(labels.value.start, labels.value.end),
        leftPercent: ((positions.value.min + positions.value.max) / 2 / resolution) * 100,
      };
    });

    /** Message court sous un champ invalide : format attendu ou hors de la chronique. */
    const errorMessage = (edge: Edge): string => {
      const error = errors[edge];
      if (!error) return '';
      if (error === 'format') return t('graphUi.timeRange.errorFormat', { format: placeholder.value });
      if (error === 'outside') return t('graphUi.timeRange.errorOutside');
      return t(edge === 'start' ? 'graphUi.timeRange.errorStartAfterEnd' : 'graphUi.timeRange.errorEndBeforeStart');
    };

    const syncFields = () => {
      for (const edge of ['start', 'end'] as const) {
        if (!editing[edge]) {
          fields[edge] = labels.value[edge];
          errors[edge] = null;
        }
      }
    };
    watch(labels, syncFields, { immediate: true });

    const methods = {
      onSlide: (value: { min: number | null; max: number | null } | null) => {
        if (!value || value.min === null || value.max === null) return;
        dragPositions.value = { min: value.min, max: value.max };
        emit('update:modelValue', sliderPositionsToRange(dragPositions.value, props.dataBounds, track.value));
      },
      onSlideEnd: (value: { min: number | null; max: number | null } | null) => {
        const final = value && value.min !== null && value.max !== null
          ? { min: value.min, max: value.max }
          : dragPositions.value;
        dragPositions.value = null;
        if (!final) return;
        const range = sliderPositionsToRange(final, props.dataBounds, track.value);
        emit('update:modelValue', range);
        emit('change', range);
      },
      commitField: (edge: Edge) => {
        editing[edge] = false;
        if (fields[edge] === labels.value[edge]) {
          syncFields();
          return;
        }
        const bounds = props.dataBounds;
        const shown = shownRange.value;
        if (!bounds || !shown) {
          syncFields();
          return;
        }
        const result = validateRangeBoundary(fields[edge], edge, shown, bounds, fieldOptions.value);
        if ('error' in result) {
          errors[edge] = result.error;
          editing[edge] = true;
          return;
        }
        errors[edge] = null;
        const range = clampVisibleRange(result.range, bounds);
        const previous = currentRange.value;
        const same = previous === range || (previous !== null && range !== null
          && previous.startMs === range.startMs && previous.endMs === range.endMs);
        syncFields();
        if (same) return;
        emit('update:modelValue', range);
        emit('change', range);
      },
      cancelField: (edge: Edge) => {
        editing[edge] = false;
        syncFields();
      },
      showAll: () => {
        dragPositions.value = null;
        editing.start = false;
        editing.end = false;
        emit('update:modelValue', null);
        emit('change', null);
      },
    };

    return {
      resolution,
      fields,
      errors,
      errorMessage,
      trackRef,
      hovering,
      dragging: computed(() => dragPositions.value !== null),
      mergedBubble,
      editing,
      positions,
      overview,
      labels,
      placeholder,
      isActive,
      isDisabled,
      methods,
    };
  },
});
</script>

<style scoped lang="scss">
.time-range-slider {
  flex-shrink: 0;
  border-top: 1px solid rgba(0, 0, 0, 0.1);
  background-color: rgba(255, 255, 255, 0.95);
}

.time-range-field {
  width: 190px;
  flex-shrink: 0;
}

.time-range-track-wrapper {
  position: relative;
  min-width: 120px;
}

.time-range-overview {
  position: absolute;
  left: 0;
  right: 0;
  bottom: 0;
  height: 3px;
  border-radius: 2px;
  background-color: rgba(0, 0, 0, 0.12);
  pointer-events: none;
}

.time-range-overview__window {
  position: absolute;
  height: 100%;
  min-width: 4px;
  border-radius: 2px;
  background-color: var(--q-primary);
}

.time-range-merged-bubble {
  position: absolute;
  bottom: 100%;
  transform: translateX(-50%);
  margin-bottom: 2px;
  padding: 2px 8px;
  border-radius: 4px;
  background-color: var(--q-primary);
  color: white;
  font-size: 12px;
  white-space: nowrap;
  pointer-events: none;
  z-index: 1;
}
</style>
