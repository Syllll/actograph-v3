<template>
  <div class="graph-segmented row no-wrap" :class="{ 'graph-segmented--small': small, 'graph-segmented--icons': density === 'small' }" role="group">
    <span v-for="option in options" :key="option.id" class="graph-segmented__choice">
      <q-btn
        flat
        no-caps
        no-wrap
        :icon="density === 'medium' ? undefined : option.icon"
        :label="density === 'small' ? undefined : option.label"
        :aria-label="option.label"
        :aria-pressed="modelValue === option.id ? 'true' : 'false'"
        :class="{ 'graph-segmented__btn--active': modelValue === option.id }"
        :disable="option.disabled"
        :loading="option.loading"
        :data-testid="option.testid"
        @click="$emit('update:modelValue', option.id)"
      />
      <q-tooltip v-if="option.hint">{{ option.hint }}</q-tooltip>
    </span>
  </div>
</template>

<script lang="ts">
import { defineComponent, type PropType } from 'vue';
import type { GraphBarDensity } from 'src/composables/graph-tools/use-bar-density';

export interface GraphSegmentedOption {
  id: string;
  icon: string;
  label: string;
  testid: string;
  hint?: string;
  disabled?: boolean;
  loading?: boolean;
}

/** Choix exclusif : une piste discrète, le choix actif seul rempli. */
export default defineComponent({
  name: 'GraphSegmented',
  props: {
    modelValue: { type: String, required: true },
    options: { type: Array as PropType<GraphSegmentedOption[]>, required: true },
    density: { type: String as PropType<GraphBarDensity>, default: 'large' },
    /** Sous-choix, dans le bandeau de l'outil. */
    small: { type: Boolean, default: false },
  },
  emits: ['update:modelValue'],
});
</script>

<style scoped lang="scss">
.graph-segmented {
  flex: 0 0 auto;
  gap: 2px;
  padding: 3px;
  border-radius: 10px;
  background: var(--tint);
  box-shadow: inset 0 0 0 1px var(--line);
}

.graph-segmented__choice {
  display: inline-flex;

  :deep(.q-btn) {
    min-width: 40px;
    min-height: 34px;
    padding: 0 12px;
    border-radius: 7px;
    font-weight: 500;
  }

  :deep(.q-icon) {
    font-size: 20px;
  }

  :deep(.on-left) {
    margin-right: 6px;
  }

  /* Un bouton désactivé n'émet pas d'événement de survol : l'infobulle est sur son cadre. */
  :deep(.q-btn.disabled) {
    pointer-events: none;
  }
}

.graph-segmented--small .graph-segmented__choice :deep(.q-btn) {
  min-height: 26px;
  padding: 0 10px;
  font-size: 13px;
}

.graph-segmented--small .graph-segmented__choice :deep(.q-icon) {
  font-size: 17px;
}

/* Icônes seules : la place va aux autres boutons de la barre. */
.graph-segmented--icons .graph-segmented__choice :deep(.q-btn) {
  padding: 0 8px;
}

@media (pointer: coarse) {
  .graph-segmented .graph-segmented__choice :deep(.q-btn) {
    min-height: 40px;
  }
}

.graph-segmented__btn--active {
  color: #fff;
  background: var(--accent-strong);
}

.graph-segmented--small .graph-segmented__btn--active {
  color: var(--accent-text);
  background: var(--surface);
  box-shadow: 0 0 0 1px var(--accent-text);
}
</style>
