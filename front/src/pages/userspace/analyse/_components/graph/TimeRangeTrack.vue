<template>
  <div
    ref="rootRef"
    class="time-range-track"
    :class="{ 'time-range-track--active': active, 'time-range-track--disabled': disable }"
    data-test="time-range-track"
    @pointerdown.capture="closeMenusOnPress"
    @pointerdown="methods.onPointerDown"
    @pointermove="methods.onPointerMove"
    @pointerup="methods.onPointerEnd"
    @pointercancel="methods.onPointerCancel"
    @lostpointercapture="methods.onPointerEnd"
    @mouseenter="hovering = true"
    @mouseleave="hovering = false"
  >
    <!--
      Piste à double poignée de la réglette de zoom. Ce qui est saisi (poignée
      de début, poignée de fin ou fenêtre) est décidé à l'appui et ne change
      plus pendant le geste. La poignée suit le pointeur sans attendre le graphe.
    -->
    <div class="time-range-track__rail" />
    <template v-for="thumb in thumbs" :key="thumb.grab">
      <div
        class="time-range-track__thumb"
        :class="{ 'time-range-track__thumb--held': held === thumb.grab }"
        :data-test="`time-range-thumb-${thumb.grab}`"
        :data-grab="thumb.grab"
        role="slider"
        aria-orientation="horizontal"
        :tabindex="disable ? -1 : 0"
        :aria-label="thumb.aria"
        :aria-valuemin="0"
        :aria-valuemax="100"
        :aria-valuenow="Math.round(thumb.percent)"
        :aria-valuetext="thumb.label"
        :aria-disabled="disable"
        :style="{ left: `${thumb.percent}%` }"
        @keydown="methods.onKeydown(thumb.grab, $event)"
        @keyup="methods.onKeyup"
        @focus="methods.onFocus"
        @blur="methods.onBlur"
      />
      <!-- Entre les deux poignées, dans l'ordre de tabulation comme à l'écran. -->
      <div
        v-if="thumb.grab === 'start'"
        class="time-range-track__window"
        data-test="time-range-window"
        data-grab="window"
        role="slider"
        aria-orientation="horizontal"
        :tabindex="disable ? -1 : 0"
        :aria-label="windowAria"
        :aria-valuemin="0"
        :aria-valuemax="100"
        :aria-valuenow="Math.round(percent.min)"
        :aria-valuetext="mergedText"
        :aria-disabled="disable"
        :style="{ left: `${percent.min}%`, width: `${percent.max - percent.min}%` }"
        @keydown="methods.onKeydown('window', $event)"
        @keyup="methods.onKeyup"
        @focus="methods.onFocus"
        @blur="methods.onBlur"
      />
    </template>
    <template v-if="showLabels">
      <div
        v-if="mergeLabels"
        class="time-range-track__bubble"
        data-test="time-range-merged-bubble"
        :style="methods.bubbleStyle((percent.min + percent.max) / 2)"
      >
        {{ mergedText }}
      </div>
      <template v-else>
        <div
          v-for="thumb in thumbs"
          :key="`bubble-${thumb.grab}`"
          class="time-range-track__bubble"
          :data-test="`time-range-bubble-${thumb.grab}`"
          :style="methods.bubbleStyle(thumb.percent)"
        >
          {{ thumb.label }}
        </div>
      </template>
    </template>
  </div>
</template>

<script lang="ts">
import { computed, defineComponent, onBeforeUnmount, ref, type PropType } from 'vue';
import {
  UNDECIDED_GRAB_THRESHOLD_PX,
  moveTrackPositions,
  resolveTrackGrab,
  stepTrackPositions,
  trackKeyDelta,
  type TrackGrab,
  type TrackPositions,
} from 'src/utils/time-range-track';
import { closeMenusOnPress } from 'src/utils/close-menus-on-press';

type Grab = Exclude<TrackGrab, 'undecided'>;

/** Rayon de saisie d'une poignée : plus large au doigt qu'à la souris. */
const GRAB_RADIUS_MOUSE_PX = 12;
const GRAB_RADIUS_TOUCH_PX = 22;

interface DragState {
  pointerId: number;
  grab: TrackGrab;
  offsetPx: number;
  /** Abscisse de l'appui, pour départager deux poignées confondues. */
  downPx: number;
  initial: TrackPositions;
  moved: boolean;
}

export default defineComponent({
  name: 'TimeRangeTrack',
  props: {
    /** Positions des deux poignées, de 0 à `max`. */
    modelValue: {
      type: Object as PropType<TrackPositions>,
      required: true,
    },
    max: {
      type: Number,
      default: 1000,
    },
    /** Écart minimal entre les poignées, en unités de piste. */
    minGap: {
      type: Number,
      default: 1,
    },
    disable: {
      type: Boolean,
      default: false,
    },
    startLabel: {
      type: String,
      default: '',
    },
    endLabel: {
      type: String,
      default: '',
    },
    /** Une seule bulle « début – fin » quand les poignées sont proches. */
    mergeLabels: {
      type: Boolean,
      default: false,
    },
    mergedLabel: {
      type: String,
      default: '',
    },
    startAria: {
      type: String,
      default: undefined,
    },
    endAria: {
      type: String,
      default: undefined,
    },
    windowAria: {
      type: String,
      default: undefined,
    },
  },
  emits: {
    /** Pendant le geste (aperçu). */
    'update:modelValue': (_positions: TrackPositions) => true,
    /** Fin du geste : relâchement, touche relâchée, Échap (positions de départ). */
    change: (_positions: TrackPositions) => true,
  },
  setup(props, { emit }) {
    const rootRef = ref<HTMLElement | null>(null);
    /** Positions locales pendant un geste : la poignée suit le pointeur sans attendre le parent. */
    const local = ref<TrackPositions | null>(null);
    const hovering = ref(false);
    const focused = ref(false);
    /** Poignée ou fenêtre tenue, pour l'aspect ; null hors geste. */
    const held = ref<TrackGrab | null>(null);
    let drag: DragState | null = null;
    let keyActive = false;

    const shown = computed<TrackPositions>(() => local.value ?? props.modelValue);
    const percent = computed(() => {
      const max = props.max > 0 ? props.max : 1;
      const toPercent = (value: number) => Math.max(0, Math.min(100, (value / max) * 100));
      return { min: toPercent(shown.value.min), max: toPercent(shown.value.max) };
    });
    const active = computed(() => local.value !== null);
    const showLabels = computed(() => !props.disable && (hovering.value || focused.value || active.value));
    const mergedText = computed(() => props.mergedLabel || `${props.startLabel} – ${props.endLabel}`);
    const thumbs = computed(() => [
      { grab: 'start' as const, percent: percent.value.min, label: props.startLabel, aria: props.startAria },
      { grab: 'end' as const, percent: percent.value.max, label: props.endLabel, aria: props.endAria },
    ]);

    const pointerPx = (event: PointerEvent): { x: number; width: number } | null => {
      const rect = rootRef.value?.getBoundingClientRect();
      if (!rect || !(rect.width > 0)) return null;
      return { x: event.clientX - rect.left, width: rect.width };
    };

    const same = (a: TrackPositions, b: TrackPositions) => a.min === b.min && a.max === b.max;

    const preview = (positions: TrackPositions) => {
      if (local.value && same(local.value, positions)) return;
      local.value = positions;
      emit('update:modelValue', { ...positions });
    };

    const onEscape = (event: KeyboardEvent) => {
      if (event.key !== 'Escape' || !drag) return;
      event.preventDefault();
      methods.endDrag(true);
    };
    const onWindowBlur = () => methods.endDrag(false);

    const methods = {
      /**
       * Bulle centrée sur sa poignée au milieu de la piste, calée à gauche au
       * début et à droite à la fin : elle ne sort jamais de la piste.
       */
      bubbleStyle: (positionPercent: number) => ({
        left: `${positionPercent}%`,
        transform: `translateX(-${positionPercent}%)`,
      }),
      onPointerDown: (event: PointerEvent) => {
        if (props.disable || drag || (event.pointerType === 'mouse' && event.button !== 0)) return;
        const pointer = pointerPx(event);
        const root = rootRef.value;
        if (!pointer || !root) return;
        const initial = { ...props.modelValue };
        const toPx = (value: number) => (value / props.max) * pointer.width;
        const radius = event.pointerType === 'mouse' ? GRAB_RADIUS_MOUSE_PX : GRAB_RADIUS_TOUCH_PX;
        // Positions affichées, pas celles du modèle : pendant le glissement
        // d'un changement d'échelle, une poignée est saisie là où on la voit,
        // et repart de là.
        const rootLeft = root.getBoundingClientRect().left;
        const shownPx = (which: Grab, fallback: number) => {
          const rect = root.querySelector(`[data-grab="${which}"]`)?.getBoundingClientRect();
          return rect && rect.width > 0 ? rect.left + rect.width / 2 - rootLeft : fallback;
        };
        const grab = resolveTrackGrab(pointer.x, shownPx('start', toPx(initial.min)),
          shownPx('end', toPx(initial.max)), radius);
        drag = { pointerId: event.pointerId, grab: grab.grab, offsetPx: grab.offsetPx, downPx: pointer.x,
          initial, moved: false };
        held.value = grab.grab;
        // Le geste appartient à la piste jusqu'au relâchement, même hors de la fenêtre.
        try {
          root.setPointerCapture(event.pointerId);
        } catch {
          // Pointeur déjà relâché : le geste se terminera au prochain événement.
        }
        window.addEventListener('keydown', onEscape, true);
        window.addEventListener('blur', onWindowBlur);
        event.preventDefault();
        // Le clavier prend la suite du pointeur sur ce qui vient d'être saisi.
        const focusTarget = grab.grab === 'undecided' ? 'start' : grab.grab;
        root.querySelector<HTMLElement>(`[data-grab="${focusTarget}"]`)?.focus({ preventScroll: true });
        if (grab.jump && grab.grab !== 'undecided') {
          drag.moved = true;
          preview(moveTrackPositions(grab.grab, pointer.x, initial, pointer.width, props.max, props.minGap));
        }
      },
      onPointerMove: (event: PointerEvent) => {
        if (!drag || event.pointerId !== drag.pointerId) return;
        const pointer = pointerPx(event);
        if (!pointer) return;
        if (drag.grab === 'undecided') {
          const delta = pointer.x - drag.downPx;
          if (Math.abs(delta) < UNDECIDED_GRAB_THRESHOLD_PX) return;
          drag.grab = delta < 0 ? 'start' : 'end';
          const anchor = drag.grab === 'start' ? drag.initial.min : drag.initial.max;
          drag.offsetPx = drag.downPx - (anchor / props.max) * pointer.width;
          held.value = drag.grab;
        }
        const next = moveTrackPositions(drag.grab as Grab, pointer.x - drag.offsetPx, drag.initial,
          pointer.width, props.max, props.minGap);
        if (!drag.moved && same(next, drag.initial)) return;
        drag.moved = true;
        preview(next);
      },
      onPointerEnd: (event: PointerEvent) => {
        if (!drag || event.pointerId !== drag.pointerId) return;
        methods.endDrag(false);
      },
      /** Le navigateur reprend le geste (défilement vertical au doigt) : rien n'est validé. */
      onPointerCancel: (event: PointerEvent) => {
        if (!drag || event.pointerId !== drag.pointerId) return;
        methods.endDrag(true);
      },
      /** Fin du geste. `cancel` (Échap) revient aux positions de départ. */
      endDrag: (cancel: boolean) => {
        if (!drag) return;
        const { pointerId, initial, moved } = drag;
        drag = null;
        held.value = null;
        window.removeEventListener('keydown', onEscape, true);
        window.removeEventListener('blur', onWindowBlur);
        try {
          rootRef.value?.releasePointerCapture(pointerId);
        } catch {
          // Capture déjà perdue.
        }
        const final = cancel ? initial : local.value;
        local.value = null;
        // Un appui sans déplacement ne change rien.
        if (!moved || !final) return;
        if (cancel) emit('update:modelValue', { ...final });
        emit('change', { ...final });
      },
      onKeydown: (grab: Grab, event: KeyboardEvent) => {
        if (props.disable || drag) return;
        const delta = trackKeyDelta(event.key, props.max);
        if (delta === null) return;
        event.preventDefault();
        // Début et Fin vont au bout de la piste vers l'extérieur ; vers
        // l'intérieur, elles écraseraient la plage contre l'autre poignée.
        if ((grab === 'start' && event.key === 'End') || (grab === 'end' && event.key === 'Home')) return;
        const next = stepTrackPositions(grab, delta, shown.value, props.max, props.minGap);
        if (same(next, shown.value)) return;
        keyActive = true;
        preview(next);
      },
      /** Bulles au focus clavier seulement : un clic de souris ne les laisse pas affichées. */
      onFocus: (event: FocusEvent) => {
        const target = event.target as HTMLElement | null;
        let keyboard = true;
        try {
          keyboard = target?.matches(':focus-visible') ?? true;
        } catch {
          // Sélecteur inconnu du navigateur : bulles affichées, comme au clavier.
        }
        focused.value = keyboard;
      },
      onKeyup: () => methods.commitKeys(),
      onBlur: () => {
        focused.value = false;
        methods.commitKeys();
      },
      commitKeys: () => {
        if (!keyActive || drag) return;
        keyActive = false;
        const final = local.value;
        local.value = null;
        if (final) emit('change', { ...final });
      },
    };

    onBeforeUnmount(() => {
      window.removeEventListener('keydown', onEscape, true);
      window.removeEventListener('blur', onWindowBlur);
    });

    return { rootRef, hovering, focused, held, active, percent, thumbs, showLabels, mergedText, methods, closeMenusOnPress };
  },
});
</script>

<style scoped lang="scss">
.time-range-track {
  position: relative;
  height: 32px;
  // Les poignées vont jusqu'aux bords : la piste leur laisse une demi-largeur.
  margin: 0 10px;
  cursor: pointer;
  // Le doigt fait glisser la poignée ; la page garde son défilement vertical.
  touch-action: pan-y;
  user-select: none;
  -webkit-user-select: none;
}

.time-range-track--disabled {
  opacity: 0.5;
  cursor: default;
  pointer-events: none;
}

.time-range-track__rail {
  position: absolute;
  top: 14px;
  left: 0;
  right: 0;
  height: 4px;
  border-radius: 2px;
  background-color: var(--line);
}

.time-range-track__window {
  position: absolute;
  top: 12px;
  height: 8px;
  border-radius: 4px;
  background-color: var(--control);
  cursor: grab;
  outline: none;

  &:focus-visible {
    box-shadow: 0 0 0 3px rgba(0, 0, 0, 0.2);
  }
}

.time-range-track__thumb {
  position: absolute;
  top: 6px;
  width: 20px;
  height: 20px;
  margin-left: -10px;
  border: 2px solid var(--surface);
  border-radius: 50%;
  background-color: var(--control);
  box-shadow: 0 1px 3px rgba(0, 0, 0, 0.35);
  cursor: ew-resize;
  outline: none;
  z-index: 1;

  &:focus-visible,
  &.time-range-track__thumb--held {
    box-shadow: 0 0 0 4px rgba(0, 0, 0, 0.16), 0 1px 3px rgba(0, 0, 0, 0.35);
  }
}

// Hors geste, un changement d'échelle de la piste se lit : les poignées
// glissent vers leur nouvelle place au lieu d'y sauter.
.time-range-track:not(.time-range-track--active) {
  .time-range-track__thumb {
    transition: left 0.2s ease;
  }

  .time-range-track__window {
    transition: left 0.2s ease, width 0.2s ease;
  }
}

.time-range-track--active .time-range-track__window {
  cursor: grabbing;
}

.time-range-track__bubble {
  position: absolute;
  bottom: 100%;
  padding: 2px 8px;
  border-radius: 4px;
  background-color: var(--control);
  color: var(--surface);
  font-size: 12px;
  white-space: nowrap;
  pointer-events: none;
  z-index: 2;
}

@media (prefers-reduced-motion: reduce) {
  .time-range-track .time-range-track__thumb,
  .time-range-track .time-range-track__window {
    transition: none;
  }
}
</style>
