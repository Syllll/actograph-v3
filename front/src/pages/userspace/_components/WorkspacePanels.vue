<template>
  <div class="workspace-panels fit column no-wrap" :class="{ 'show-second': second }">
    <div v-if="compactWorkspace" class="panel-choices row no-wrap col-auto">
      <q-btn
        flat no-caps class="col" :icon="firstIcon" :label="firstLabel"
        :aria-pressed="!second" @click="second = false"
      />
      <q-btn
        flat no-caps class="col" :icon="secondIcon" :label="secondLabel"
        :aria-pressed="second" @click="second = true"
      />
    </div>
    <div class="col full-width panel-host">
      <slot />
    </div>
  </div>
</template>

<script lang="ts">
import { defineComponent, ref } from 'vue';
import { compactWorkspace } from 'src/composables/use-drawer';

export default defineComponent({
  props: {
    firstIcon: String,
    firstLabel: String,
    secondIcon: String,
    secondLabel: String,
  },
  setup() {
    return { compactWorkspace, second: ref(false) };
  },
});
</script>

<style scoped lang="scss">
.panel-host { min-height: 0; }

.panel-choices {
  padding: 5px 8px;
  background: var(--secondary);
  border-bottom: 1px solid color-mix(in srgb, currentColor 12%, transparent);

  .q-btn { min-height: 42px; border-radius: 10px; }
  [aria-pressed="true"] {
    background: color-mix(in srgb, var(--accent) 14%, var(--secondary));
    font-weight: 600;
  }
}

// Keep both panels mounted and measurable across rotations. Switching panels
// must not reset the clock, the video, virtual scrolling or the graph canvas.
.compact-workspace .workspace-panels {
  :deep(.workspace-split) { position: relative; }
  :deep(.workspace-split > .q-splitter__separator) { display: none; }
  :deep(.workspace-split > .q-splitter__panel) {
    position: absolute;
    inset: 0;
    width: 100% !important;
  }
  &.show-second :deep(.workspace-split > .q-splitter__before),
  &:not(.show-second) :deep(.workspace-split > .q-splitter__after) {
    visibility: hidden;
    pointer-events: none;
  }
}
</style>
