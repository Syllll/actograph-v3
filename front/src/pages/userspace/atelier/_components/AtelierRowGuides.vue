<template>
  <div
    class="atelier-guides"
    :style="{ top: `${frame.top}px`, height: `${frame.height}px` }"
    aria-hidden="true"
    data-test="atelier-guides"
  >
    <div
      v-for="guide in guides"
      :key="guide.key"
      class="atelier-guides__row"
      :style="guide.style"
    />
  </div>
</template>

<script lang="ts">
import { computed, defineComponent, type PropType } from 'vue';
import type { GraphRowLayout } from '@actograph/graph';

/**
 * Repères des lignes sur le tracé (pointillés, sans capter la souris) : une
 * ligne vide reste visible là où un clic crée une plage. Positions lues
 * dans la disposition du moteur (`layout`, pixels relatifs au canevas ;
 * `frame` : place du canevas).
 */
export default defineComponent({
  name: 'AtelierRowGuides',
  props: {
    layout: { type: Object as PropType<GraphRowLayout | null>, default: null },
    frame: { type: Object as PropType<{ top: number; height: number }>, required: true },
  },
  setup(props) {
    const guides = computed(() => {
      const layout = props.layout;
      if (!layout) return [];
      const left = Math.round(layout.plot.left);
      const width = Math.max(0, Math.round(layout.plot.right - layout.plot.left));
      return layout.rows
        .filter((row) => row.kind === 'category')
        .map((row) => ({
          key: row.categoryId,
          style: {
            top: `${Math.round(row.top)}px`,
            height: `${Math.max(1, Math.round(row.height))}px`,
            left: `${left}px`,
            width: `${width}px`,
          },
        }));
    });
    return { guides };
  },
});
</script>

<style scoped lang="scss">
.atelier-guides {
  position: absolute;
  left: 0;
  right: 0;
  overflow: hidden;
  pointer-events: none;
  z-index: 1;
}

.atelier-guides__row {
  position: absolute;
  border-top: 1px dashed rgba(0, 0, 0, 0.12);
  border-bottom: 1px dashed rgba(0, 0, 0, 0.12);
}
</style>
