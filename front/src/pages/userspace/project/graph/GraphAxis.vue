<template>
  <g fill="#111" stroke="none" font-family="Arial" font-size="12">
    <line
      :x1="scale.left - 1"
      :x2="scale.right + 8"
      y1="2"
      y2="2"
      stroke="#111"
      stroke-width="2"
    />
    <path :d="`M${scale.right + 6} -6L${scale.right + 17} 2L${scale.right + 6} 10Z`" />
    <g v-for="tick in scale.ticks" :key="tick.x">
      <line :x1="tick.x" :x2="tick.x" y1="0" y2="8" stroke="#111" />
      <text :transform="`translate(${tick.x - 5} 20) rotate(45)`">{{ tick.label }}</text>
    </g>
    <text :x="width - 12" :y="AXIS_HEIGHT - 10" text-anchor="end" font-style="italic" font-size="11" fill="#586474">
      {{ $t(base === 'clock' ? 'projects.axisClock' : 'projects.axisElapsed') }}
      ({{ $t(`projects.axis${scale.unit}`) }})
    </text>
  </g>
</template>
<script lang="ts">
import { defineComponent, type PropType } from 'vue';
import type { ProjectDisplay } from '@actograph/core';
import { AXIS_HEIGHT, type axis } from './layout';
export default defineComponent({
  props: {
    scale: { type: Object as PropType<ReturnType<typeof axis>>, required: true },
    width: { type: Number, required: true },
    base: { type: String as PropType<ProjectDisplay['base']>, required: true },
  },
  setup: () => ({ AXIS_HEIGHT }),
});
</script>
