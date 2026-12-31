<template>
  <!-- One tooltip and one menu for all the points of a chart: there can be thousands. -->
  <q-tooltip
    v-if="hovered && !(asked && shown)"
    :key="'t' + hovered.id"
    :target="hovered.el"
    :model-value="true"
    no-parent-event
    >{{ hovered.name }} : {{ hovered.text }}</q-tooltip
  >
  <q-menu
    v-if="asked"
    :key="'m' + asked.id"
    v-model="shown"
    :target="asked.el"
    no-parent-event
    anchor="top middle"
    self="bottom middle"
    ><div class="q-pa-sm row items-center no-wrap q-gutter-sm">
      <div>
        <div class="text-weight-medium">{{ asked.name }}</div>
        <div class="text-caption">{{ asked.text }}</div>
      </div>
      <q-btn
        v-close-popup
        flat
        dense
        no-caps
        color="accent"
        :label="$t('projects.open')"
        @click="$emit('open', asked.id)"
      /></div
  ></q-menu>
</template>
<script lang="ts">
import { defineComponent, ref, shallowRef } from 'vue';
export interface Point {
  id: number;
  el: HTMLElement;
  name?: string;
  text: string;
}
export default defineComponent({
  emits: { open: (_id: number) => true },
  setup(_props, { expose }) {
    const hovered = shallowRef<Point>(),
      asked = shallowRef<Point>(),
      shown = ref(false);
    expose({
      hover: (point?: Point) => (hovered.value = point),
      ask(point: Point) {
        asked.value = point;
        shown.value = true;
      },
    });
    return { hovered, asked, shown };
  },
});
</script>
