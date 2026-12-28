<template>
  <div
    ref="strip"
    class="strip"
    role="group"
    :aria-label="label"
    :style="{ height: Math.max(placed.height + 10, 30) + 'px' }"
    @pointermove="over = at($event)"
    @pointerleave="over = undefined"
    @click="pick"
    @keydown.right.prevent="move(1)"
    @keydown.left.prevent="move(-1)"
  >
    <q-resize-observer @resize="width = $event.width" />
    <span
      v-if="mean !== undefined"
      class="strip__mean"
      :style="{ left: left(mean) + 'px' }"
    />
    <button
      v-for="(d, i) in placed.dots"
      :key="d.id"
      type="button"
      class="strip__dot"
      :class="{ 'strip__dot--on': d.id === picked || d.id === over?.id }"
      :data-id="d.id"
      :tabindex="i === current ? 0 : -1"
      :aria-label="textOf(d)"
      :aria-pressed="d.id === picked"
      :style="{
        width: size + 'px',
        height: size + 'px',
        left: d.x - size / 2 + 'px',
        top: `calc(50% + ${d.y - size / 2}px)`,
        background: color,
      }"
      @focus="current = i"
    />
    <span v-if="over" class="strip__tip" :style="tip" aria-hidden="true">{{
      textOf(over)
    }}</span>
  </div>
</template>
<script lang="ts">
import { computed, defineComponent, ref, shallowRef, type PropType } from 'vue';
import { nearestDot, placeDots, type Dot, type PlacedDot } from './dots';

/** One dot per chronicle of a group. The whole strip can be touched: the nearest dot answers. */
export default defineComponent({
  props: {
    values: { type: Array as PropType<Dot[]>, required: true },
    max: { type: Number, required: true },
    color: { type: String, default: undefined },
    mean: { type: Number, default: undefined },
    picked: { type: Number, default: 0 },
    label: { type: String, required: true },
    textOf: {
      type: Function as PropType<(dot: Dot) => string>,
      required: true,
    },
  },
  emits: ['pick'],
  setup(props, { emit }) {
    const strip = ref<HTMLElement>(),
      width = ref(240),
      over = shallowRef<PlacedDot>(),
      current = ref(0);
    const size = computed(() =>
      props.values.length > 60 ? 6 : props.values.length > 20 ? 9 : 12
    );
    const placed = computed(() =>
      placeDots(props.values, props.max, width.value, size.value, 64)
    );
    const at = (e: MouseEvent) => {
      const box = strip.value!.getBoundingClientRect();
      return nearestDot(
        placed.value.dots,
        e.clientX - box.left,
        e.clientY - box.top - box.height / 2
      );
    };
    return {
      strip,
      width,
      over,
      current,
      size,
      placed,
      at,
      left: (v: number) =>
        size.value / 2 +
        (v / props.max) * Math.max(0, width.value - size.value),
      tip: computed(() =>
        over.value && over.value.x > width.value / 2
          ? { right: width.value - over.value.x - 8 + 'px' }
          : { left: (over.value?.x ?? 0) - 8 + 'px' }
      ),
      pick(e: MouseEvent) {
        // The keyboard has no position: it answers with the dot that has the focus.
        const id = e.detail
          ? at(e)?.id
          : Number((e.target as HTMLElement).dataset.id);
        if (id) emit('pick', id);
      },
      move(by: number) {
        const next = Math.min(
          placed.value.dots.length - 1,
          Math.max(0, current.value + by)
        );
        strip.value
          ?.querySelectorAll<HTMLElement>('.strip__dot')
          [next]?.focus();
      },
    };
  },
});
</script>
<style lang="scss" scoped>
.strip {
  position: relative;
  min-width: 0;
  cursor: pointer;
  @media (pointer: coarse) {
    min-height: 40px;
  }
  &::before {
    content: '';
    position: absolute;
    left: 0;
    right: 0;
    top: 50%;
    border-top: 1px solid var(--line);
  }
}
.strip__dot {
  position: absolute;
  padding: 0;
  border: 1px solid var(--surface);
  border-radius: 50%;
  box-shadow: 0 0 0 1px color-mix(in srgb, var(--text-strong) 45%, transparent);
  cursor: pointer;
  &--on,
  &:focus-visible {
    z-index: 1;
    outline: 2px solid var(--accent-text);
    outline-offset: 2px;
  }
}
.strip__mean {
  position: absolute;
  top: 3px;
  bottom: 3px;
  width: 2px;
  z-index: 1;
  margin-left: -1px;
  background: var(--text-strong);
  pointer-events: none;
}
.strip__tip {
  position: absolute;
  bottom: 100%;
  z-index: 2;
  max-width: 260px;
  padding: 3px 8px;
  border-radius: 6px;
  background: var(--text-strong);
  color: var(--surface);
  font-size: 0.75rem;
  overflow-wrap: anywhere;
  pointer-events: none;
}
</style>
