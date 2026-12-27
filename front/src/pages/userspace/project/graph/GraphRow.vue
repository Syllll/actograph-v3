<template>
  <g>
    <g
      class="chron-label"
      role="button"
      tabindex="0"
      :aria-label="$t('projects.open') + ' ' + r.row.source.name"
      @click="p.openChronicle(r.row.observationId)"
      @keydown.enter.prevent="p.openChronicle(r.row.observationId)"
      @keydown.space.prevent="p.openChronicle(r.row.observationId)"
    >
      <title>{{ r.row.source.name }}</title>
      <text x="8" :y="r.y + 17" font-size="13" font-weight="bold" stroke="#fff" stroke-width="4" paint-order="stroke">{{ r.label
        }}<tspan v-if="r.row.secondOf" dx="8" font-size="12" font-weight="normal" font-style="italic" fill="#586474">{{
          $t('projects.notCounted', { name: r.reference })
        }}</tspan></text>
    </g>
    <g v-if="visible && drawn" :transform="`translate(0 ${r.y + NAME_HEIGHT})`">
      <text v-if="!drawn.graph" :x="scale.left + 6" y="16" fill="#566275">
        {{ $t(drawn.failed ? 'projects.notDrawn' : 'projects.noData') }}
      </text>
      <template v-else>
        <!-- eslint-disable-next-line vue/no-v-html, vue/no-v-text-v-html-on-component -- drawn by our graph engine, texts escaped -->
        <g class="chron-graph" v-html="drawn.graph.body" />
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
import { NAME_HEIGHT, segmentAt, type axis, type GraphRowPlace } from './layout';
import type { ChronicleDisplay } from './chronicle';
import type { DrawnChronicle } from './use-chronicle-graphs';
import { useProjects } from 'src/composables/use-projects';
export default defineComponent({
  props: {
    r: { type: Object as PropType<GraphRowPlace>, required: true },
    drawn: { type: Object as PropType<DrawnChronicle>, default: undefined },
    own: { type: Object as PropType<ChronicleDisplay>, required: true },
    base: { type: String as PropType<ProjectDisplay['base']>, required: true },
    scale: { type: Object as PropType<ReturnType<typeof axis>>, required: true },
    visible: Boolean,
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
    function show(e: MouseEvent | KeyboardEvent, category: string) {
      const { r, base, scale } = props;
      const x =
        'clientX' in e
          ? e.clientX - (e.currentTarget as SVGRectElement).getBoundingClientRect().left + scale.left
          : scale.left;
      emit('inspect', { row: r.row, index: segmentAt(r.row, category, base, scale, x), category });
    }
    return { lines, show, NAME_HEIGHT, p: useProjects() };
  },
});
</script>
<style scoped>
.chron-label:hover text,
.chron-label:focus-visible text {
  fill: #b93b0a;
  text-decoration: underline;
}
</style>
