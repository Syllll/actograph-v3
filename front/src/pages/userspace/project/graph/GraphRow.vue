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
      <rect x="0" :y="r.y" :width="scale.left - 4" :height="r.height" fill="transparent" />
      <text
        v-for="(line, i) in lines(r.label)"
        :key="i"
        :x="scale.left - 9"
        :y="r.y + 12 + i * 14"
        text-anchor="end"
      >
        {{ line }}
      </text>
    </g>
    <text v-if="!r.bands.length" :x="scale.left + 6" :y="r.y + 16" fill="#566275">
      {{ $t('projects.noData') }}
    </text>
    <template v-if="visible">
      <band-paths
        v-for="band in r.bands"
        :key="band.cat.key"
        :band="band"
        :row="r.row"
        :display="display"
        :scale="scale"
        @inspect="$emit('inspect', $event)"
      />
    </template>
  </g>
</template>
<script lang="ts">
import { defineComponent, type PropType } from 'vue';
import type { ProjectDisplay } from '@actograph/core';
import type { layout, axis } from './layout';
import { useProjects } from 'src/composables/use-projects';
import BandPaths from './BandPaths.vue';
type Row = ReturnType<typeof layout>['blocks'][number]['rows'][number];
export default defineComponent({
  components: { BandPaths },
  props: {
    r: { type: Object as PropType<Row>, required: true },
    display: { type: Object as PropType<ProjectDisplay>, required: true },
    scale: { type: Object as PropType<ReturnType<typeof axis>>, required: true },
    visible: Boolean,
  },
  emits: ['inspect'],
  setup(props) {
    function lines(s: string) {
      const n = Math.floor((props.scale.left - 16) / 6.4);
      if (s.length <= n) return [s];
      const comma = s.lastIndexOf(',', n - 1),
        cut = comma > n * 0.4 ? comma + 1 : s.lastIndexOf(' ', n);
      const at = cut > 0 ? cut : n;
      const rest = s.slice(at).trim();
      return [s.slice(0, at), rest.length > n ? rest.slice(0, n - 1) + '…' : rest];
    }

    return { lines, p: useProjects() };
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
