<template>
  <g>
    <path v-if="geometry.steps" :d="geometry.steps" fill="none" stroke="#333" />
    <path v-for="shape in geometry.shapes" :key="shape.key" :d="shape.d" :fill="shape.color" />
    <rect
      :x="scale.left"
      :y="band.y"
      :width="scale.right - scale.left"
      :height="band.h"
      fill="transparent"
      role="button"
      tabindex="0"
      :aria-label="row.source.name + ' · ' + band.cat.name + ' · ' + $t('projects.details')"
      @click="show"
      @keydown.enter.prevent="show"
      @keydown.space.prevent="show"
    />
  </g>
</template>
<script lang="ts">
import { defineComponent, computed, type PropType } from 'vue';
import type { ProjectRow, ProjectDisplay } from '@actograph/core';
import { paths, type axis, type layout, position } from './layout';
type Band = ReturnType<typeof layout>['blocks'][number]['rows'][number]['bands'][number];
export default defineComponent({
  props: {
    band: { type: Object as PropType<Band>, required: true },
    row: { type: Object as PropType<ProjectRow>, required: true },
    display: { type: Object as PropType<ProjectDisplay>, required: true },
    scale: { type: Object as PropType<ReturnType<typeof axis>>, required: true },
  },
  emits: ['inspect'],
  setup(props, { emit }) {
    function show(e: MouseEvent | KeyboardEvent) {
      const { row, band, display, scale } = props;
      const x =
        'clientX' in e
          ? e.clientX - (e.currentTarget as SVGRectElement).getBoundingClientRect().left + scale.left
          : scale.left;
      const list = row.segments[band.cat.key];
      let index = 0,
        distance = Infinity;
      list.forEach((s, i) => {
        const a = scale.x(position(row, display.base, s.start) ?? 0),
          b = scale.x(position(row, display.base, s.end) ?? 0);
        const d = Math.max(0, a - x, x - b);
        if (d < distance) {
          index = i;
          distance = d;
        }
      });
      emit('inspect', { row, index, category: band.cat.key });
    }
    return { show, geometry: computed(() => paths(props.row, props.band, props.display, props.scale)) };
  },
});
</script>
