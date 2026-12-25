<template>
  <div
    class="board-layout-group row items-center no-wrap"
    role="group"
    :aria-label="$t('observation.boardLayoutAria')"
  >
    <span v-for="tool in tools" :key="tool.id">
      <q-btn
        flat
        round
        dense
        size="sm"
        :class="tool.id"
        :icon="tool.icon"
        :color="tool.active ? 'accent' : undefined"
        :disable="tool.disabled"
        :aria-label="$t(tool.label)"
        @click="tool.run()"
      />
      <q-tooltip>{{ $t(tool.label) }}</q-tooltip>
    </span>
  </div>
</template>

<script lang="ts">
import { computed, defineComponent } from 'vue';

/** Taille des boutons, disposition et fenêtre détachée du tableau de bord d'observation. */
export default defineComponent({
  name: 'BoardLayoutTools',
  props: {
    canIncrease: { type: Boolean, default: true },
    canDecrease: { type: Boolean, default: true },
    resetting: { type: Boolean, default: false },
    showReset: { type: Boolean, default: true },
    showPopout: { type: Boolean, default: false },
    popoutDisabled: { type: Boolean, default: false },
  },
  emits: ['increase', 'decrease', 'reset', 'popout'],
  setup(props, { emit }) {
    const tools = computed(() => [
      {
        id: 'ui-scale-increase', icon: 'mdi-magnify-plus', label: 'observation.uiScaleIncreaseTooltip',
        disabled: !props.canIncrease, active: false, run: () => emit('increase'),
      },
      {
        id: 'ui-scale-decrease', icon: 'mdi-magnify-minus', label: 'observation.uiScaleDecreaseTooltip',
        disabled: !props.canDecrease, active: false, run: () => emit('decrease'),
      },
      ...(props.showReset ? [{
        id: 'reset-categories-btn', icon: props.resetting ? 'mdi-loading mdi-spin' : 'mdi-restart',
        label: 'observation.resetLayoutLabel', disabled: props.resetting, active: props.resetting,
        run: () => emit('reset'),
      }] : []),
      ...(props.showPopout ? [{
        id: 'popout-btn-inline', icon: 'open_in_new', label: 'observation.popoutButtonsTooltip',
        disabled: props.popoutDisabled, active: false, run: () => emit('popout'),
      }] : []),
    ]);
    return { tools };
  },
});
</script>

<style scoped>
.board-layout-group {
  gap: 4px;
  color: var(--text-muted);
}
</style>
