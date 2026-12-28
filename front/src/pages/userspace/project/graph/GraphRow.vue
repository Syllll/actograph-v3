<template>
  <g>
    <text v-if="named" x="8" :y="r.y + 17" font-size="13" font-weight="bold" stroke="#fff" stroke-width="4" paint-order="stroke">{{ r.label
      }}<tspan v-if="r.row.secondOf" dx="8" font-size="12" font-weight="normal" font-style="italic" fill="#586474">{{
        $t('projects.notCounted', { name: r.reference })
      }}</tspan></text>
    <g v-if="visible && drawn" :transform="`translate(0 ${r.graphY})`">
      <!-- A graph that failed: the page offers to try again. -->
      <text v-if="!drawn.failed && (!drawn.graph || (missing && !lines.length))" :x="scale.left + 6" y="16" fill="#566275">
        {{ drawn.graph ? missing : $t('projects.noData') }}
      </text>
      <template v-else-if="drawn.graph">
        <!-- eslint-disable-next-line vue/no-v-html, vue/no-v-text-v-html-on-component -- drawn by our graph engine, texts escaped -->
        <g class="chron-graph" v-html="drawn.graph.body" />
        <!-- Laid over the drawing, which stays as it is. -->
        <g v-if="marks && veil" pointer-events="none" class="chron-marks">
          <path :d="veil.rest" fill="#fff" fill-opacity="0.78" />
          <path :d="veil.moments" :fill="marks.color" fill-opacity="0.2" />
        </g>
        <rect
          v-for="line in lines"
          :key="line.key"
          :x="scale.left"
          :y="line.top"
          :width="scale.right - scale.left"
          :height="line.height"
          fill="transparent"
          role="button"
          tabindex="0"
          :aria-label="r.row.source.name + ' · ' + line.name + ' · ' + $t('projects.details')"
          @click="show($event, line.key)"
          @keydown.enter.prevent="show($event, line.key)"
          @keydown.space.prevent="show($event, line.key)"
        />
      </template>
    </g>
  </g>
</template>
<script lang="ts">
import { computed, defineComponent, type PropType } from 'vue';
import type { ProjectDisplay } from '@actograph/core';
import { markPaths, segmentAt, type axis, type GraphRowPlace, type Marks } from './layout';
import type { ChronicleDisplay } from './chronicle';
import type { DrawnChronicle } from './use-chronicle-graphs';
export default defineComponent({
  props: {
    r: { type: Object as PropType<GraphRowPlace>, required: true },
    drawn: { type: Object as PropType<DrawnChronicle>, default: undefined },
    own: { type: Object as PropType<ChronicleDisplay>, required: true },
    base: { type: String as PropType<ProjectDisplay['base']>, required: true },
    scale: { type: Object as PropType<ReturnType<typeof axis>>, required: true },
    visible: Boolean,
    /** Its name is drawn too: an exported image. */
    named: Boolean,
    /** Said when the category shown alone is not in this chronicle. */
    missing: { type: String, default: '' },
    marks: { type: Object as PropType<Marks>, default: undefined },
  },
  emits: ['inspect'],
  setup(props, { emit }) {
    const lines = computed(() =>
      (props.drawn?.graph?.rows ?? []).flatMap(({ categoryId, top, height }) => {
        const key = categoryId && props.own.categoryKey(props.r.row, categoryId);
        const item = props.r.row.source.items.find((c) => c.id === categoryId);
        return key && item && props.r.row.segments[key] ? [{ key, name: item.name, top, height }] : [];
      })
    );
    const veil = computed(() => {
      const { marks, r, base, scale } = props;
      const line = marks && lines.value.find((l) => l.key === marks.category);
      return line && markPaths(r.row, marks, base, scale, line);
    });
    function show(e: MouseEvent | KeyboardEvent, category: string) {
      const { r, base, scale } = props;
      const x =
        'clientX' in e
          ? e.clientX - (e.currentTarget as SVGRectElement).getBoundingClientRect().left + scale.left
          : scale.left;
      emit('inspect', { row: r.row, index: segmentAt(r.row, category, base, scale, x), category });
    }
    return { lines, veil, show };
  },
});
</script>
