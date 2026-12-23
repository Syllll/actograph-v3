<template>
  <div
    ref="rootRef"
    class="time-range-slider q-px-md q-py-xs"
    :class="{ 'time-range-slider--narrow': narrow }"
    role="group"
    :aria-label="$t('graphUi.timeRange.groupLabel')"
  >
    <!--
      Réglette de plage de temps visible (zoom temporel par double curseur).
      Ne change pas les données : seule la plage affichée sur l'axe X change.
    -->
    <template v-for="edge in edges" :key="edge">
      <div class="time-range-field-wrapper" :class="`time-range-field-wrapper--${edge}`">
        <!-- Au-dessus du champ : un message ne change pas la hauteur du graphe. -->
        <div
          v-if="errors[edge]"
          class="time-range-field-error"
          role="alert"
          :data-test="`time-range-${edge}-error`"
        >
          {{ errorMessage(edge) }}
        </div>
        <q-input
          :model-value="fields[edge]"
          dense
          outlined
          hide-bottom-space
          no-error-icon
          class="time-range-field"
          :data-test="`time-range-${edge}`"
          :label="$t(edge === 'start' ? 'graphUi.timeRange.from' : 'graphUi.timeRange.to')"
          :aria-label="$t(edge === 'start' ? 'graphUi.timeRange.fromAria' : 'graphUi.timeRange.toAria')"
          :placeholder="placeholder"
          :disable="isDisabled"
          :error="!!errors[edge]"
          @update:model-value="methods.typeField(edge, $event)"
          @blur="methods.commitField(edge)"
          @keyup.enter="methods.commitField(edge)"
          @keyup.esc="methods.cancelField(edge)"
        />
      </div>
      <!-- Entre « Du » et « Au », dans l'ordre de tabulation comme à l'écran. -->
      <div v-if="edge === 'start'" ref="trackRef" class="time-range-track-wrapper">
        <time-range-track
          :model-value="positions"
          :max="resolution"
          :min-gap="minGap"
          :disable="isDisabled"
          :start-label="labels.start"
          :end-label="labels.end"
          :merge-labels="!!mergedBubble"
          :merged-label="mergedBubble?.text ?? ''"
          :start-aria="$t('graphUi.timeRange.fromAria')"
          :end-aria="$t('graphUi.timeRange.toAria')"
          :window-aria="$t('graphUi.timeRange.trackAria')"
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
    </template>
    <div class="time-range-actions">
      <q-btn
        flat
        dense
        round
        color="primary"
        icon="mdi-magnify-minus-outline"
        data-test="time-range-widen"
        :aria-label="$t('graphUi.timeRange.widen')"
        :disable="isDisabled || !isActive"
        @click="methods.widen"
      >
        <q-tooltip>{{ $t('graphUi.timeRange.widen') }}</q-tooltip>
      </q-btn>
      <q-btn
        flat
        dense
        no-caps
        color="primary"
        icon="mdi-arrow-expand-horizontal"
        data-test="time-range-show-all"
        :label="$t('graphUi.timeRange.showAll')"
        :disable="isDisabled || (!isActive && !viewChanged)"
        @click="methods.showAll"
      />
    </div>
  </div>
</template>

<script lang="ts">
import { computed, defineComponent, onBeforeUnmount, onMounted, reactive, ref, watch, type PropType } from 'vue';
import { useI18n } from 'vue-i18n';
import {
  TIME_RANGE_SLIDER_RESOLUTION,
  clampVisibleRange,
  formatRangeBoundary,
  rangeBoundaryPlaceholderKey,
  mergedRangeBubbleLabel,
  needsMillisecondBoundaries,
  nextTrackWindow,
  widenVisibleRange,
  rangeToSliderPositions,
  shouldMergeRangeBubbles,
  sliderPositionsToRange,
  validateRangeBoundary,
  type RangeBoundaryError,
  type SliderPositions,
  type TimeBoundsMs,
  type TimeRangeFieldMode,
} from 'src/utils/graph-time-range';
import TimeRangeTrack from './TimeRangeTrack.vue';

type Edge = 'start' | 'end';

/** Piste la plus courte : au-dessous, un cran vaudrait moins que la précision affichée. */
const MIN_TRACK_MS = 20;
const MIN_TRACK_DATE_ONLY_MS = 10 * 24 * 60 * 60 * 1000;
/** Sous cette largeur de réglette, la piste prend une ligne entière. */
const NARROW_SLIDER_PX = 1100;

export default defineComponent({
  name: 'TimeRangeSlider',
  components: { TimeRangeTrack },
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
    /**
     * La vue du graphe a été changée autrement que par la plage (zoom à la
     * molette, déplacement) : « Tout afficher » reste disponible et émet
     * aussi `show-all`, pour que l'hôte recadre la vue.
     */
    viewChanged: {
      type: Boolean,
      default: false,
    },
  },
  emits: {
    /** Pendant le glissement (aperçu). */
    'update:modelValue': (_range: TimeBoundsMs | null) => true,
    /** Plage validée : fin du glissement, saisie, « Tout afficher ». */
    change: (_range: TimeBoundsMs | null) => true,
    /** « Tout afficher » : toute la chronique et la vue d'origine. */
    'show-all': () => true,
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
    // Référence posée dans une boucle : Vue la donne en tableau.
    const trackRef = ref<HTMLElement | HTMLElement[] | null>(null);
    const rootRef = ref<HTMLElement | null>(null);
    /** Réglette étroite : la piste passe sur sa propre ligne. */
    const narrow = ref(false);
    const edges: readonly Edge[] = ['start', 'end'];
    /** Largeur de la piste, relue à chaque déplacement des poignées. */
    const trackWidth = ref(0);
    const fields = reactive({ start: '', end: '' });

    const fieldOptions = computed(() => ({
      mode: props.mode,
      timeZone: props.timeZone,
      dateOnly: props.dateOnly,
      // Plage de moins d'une minute : bornes à la milliseconde, champs et bulles.
      milliseconds: needsMillisecondBoundaries(shownRange.value),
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

    /** Écart minimal entre les poignées : un cran de piste, et jamais moins d'une milliseconde. */
    const minGap = computed(() => {
      const shown = track.value ?? props.dataBounds;
      const span = shown ? shown.endMs - shown.startMs : 0;
      return span > 0 ? Math.max(1, resolution / span) : 1;
    });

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
      const element = Array.isArray(trackRef.value) ? trackRef.value[0] : trackRef.value;
      trackWidth.value = element?.clientWidth ?? 0;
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

    // Un champ en cours de saisie garde son texte. Un champ quitté sur une
    // saisie invalide garde son message jusqu'à ce que la plage change par
    // ailleurs : il reprend alors la valeur affichée.
    const syncFields = () => {
      for (const edge of edges) {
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
      /** Frappe dans un champ : il est en saisie, son texte n'est plus remplacé. */
      typeField: (edge: Edge, value: string | number | null) => {
        fields[edge] = value === null ? '' : String(value);
        editing[edge] = true;
      },
      /**
       * Valide un champ, à la sortie ou sur Entrée. Le champ n'est alors plus
       * en saisie : il reprend le libellé de la plage dès qu'elle est
       * appliquée, et le restera jusqu'à la prochaine frappe.
       */
      commitField: (edge: Edge) => {
        const wasEditing = editing[edge];
        editing[edge] = false;
        // Champ quitté ou validé sans frappe depuis la dernière validation.
        if (!wasEditing && !errors[edge]) return;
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
          return;
        }
        errors[edge] = null;
        const range = clampVisibleRange(result.range, bounds);
        const previous = currentRange.value;
        const same = previous === range || (previous !== null && range !== null
          && previous.startMs === range.startMs && previous.endMs === range.endMs);
        if (same) {
          // Même plage (saisie équivalente ou ramenée dans la chronique) : le texte est remis en forme.
          syncFields();
          return;
        }
        emit('update:modelValue', range);
        emit('change', range);
      },
      cancelField: (edge: Edge) => {
        editing[edge] = false;
        syncFields();
      },
      /** Un cran en arrière : la plage triple autour de son centre, la piste suit. */
      widen: () => {
        dragPositions.value = null;
        const range = widenVisibleRange(currentRange.value, props.dataBounds);
        emit('update:modelValue', range);
        emit('change', range);
      },
      showAll: () => {
        dragPositions.value = null;
        editing.start = false;
        editing.end = false;
        if (isActive.value) {
          emit('update:modelValue', null);
          emit('change', null);
        }
        emit('show-all');
      },
    };

    // La disposition suit la largeur de la réglette elle-même (tiroirs ouverts
    // ou non), pas celle de l'écran.
    let resizeObserver: ResizeObserver | null = null;
    onMounted(() => {
      const root = rootRef.value;
      if (!root || typeof ResizeObserver === 'undefined') return;
      resizeObserver = new ResizeObserver((entries) => {
        const width = entries[0]?.contentRect.width ?? 0;
        if (width > 0) narrow.value = width < NARROW_SLIDER_PX;
      });
      resizeObserver.observe(root);
    });
    onBeforeUnmount(() => resizeObserver?.disconnect());

    return {
      resolution,
      fields,
      errors,
      errorMessage,
      trackRef,
      minGap,
      rootRef,
      narrow,
      edges,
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
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 2px 8px;
  flex-shrink: 0;
  border-top: 1px solid rgba(0, 0, 0, 0.1);
  background-color: rgba(255, 255, 255, 0.95);
}

.time-range-field-wrapper {
  position: relative;
  flex: 0 0 auto;
}

.time-range-field {
  // Assez large pour une borne à la milliseconde : 12/03/2024 14:05:30.250.
  width: 200px;
}

.time-range-field-error {
  position: absolute;
  bottom: 100%;
  left: 0;
  margin-bottom: 2px;
  padding: 2px 8px;
  border-radius: 4px;
  background-color: var(--q-negative);
  color: white;
  font-size: 12px;
  white-space: nowrap;
  z-index: 3;
}

.time-range-field-wrapper--end .time-range-field-error {
  left: auto;
  right: 0;
}

.time-range-track-wrapper {
  position: relative;
  flex: 1 1 240px;
  min-width: 200px;
}

.time-range-actions {
  display: flex;
  align-items: center;
  flex: 0 0 auto;
}

// Réglette étroite : la piste prend toute la largeur sur sa propre ligne, pour
// rester précise ; les champs et les boutons passent dessous.
.time-range-slider--narrow {
  .time-range-track-wrapper {
    order: -1;
    flex-basis: 100%;
  }

  .time-range-field-wrapper {
    flex: 0 1 200px;
    min-width: 0;
  }

  .time-range-field {
    width: 100%;
  }

  .time-range-actions {
    margin-left: auto;
  }
}

.time-range-overview {
  position: absolute;
  left: 10px;
  right: 10px;
  bottom: 0;
  height: 5px;
  border-radius: 3px;
  background-color: rgba(0, 0, 0, 0.12);
  pointer-events: none;
}

.time-range-overview__window {
  position: absolute;
  height: 100%;
  min-width: 6px;
  border-radius: 3px;
  background-color: var(--q-primary);
  transition: left 0.2s ease, width 0.2s ease;
}
</style>
