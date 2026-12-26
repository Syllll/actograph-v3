<template>
  <!-- Filtres à cocher : aucun = tout. Seuls les types présents dans la liste sont proposés. -->
  <div
    v-if="options.length > 1 || modelValue.length"
    class="list-filters"
    role="group"
    :aria-label="$t('projects.filter')"
  >
    <button
      type="button"
      class="list-filter"
      :class="{ 'list-filter--on': !modelValue.length }"
      :aria-pressed="!modelValue.length"
      @click="$emit('update:modelValue', [])"
    >
      {{ $t('projects.all') }}
    </button>
    <button
      v-for="o in options"
      :key="o.id"
      type="button"
      class="list-filter"
      :class="{ 'list-filter--on': modelValue.includes(o.id) }"
      :aria-pressed="modelValue.includes(o.id)"
      @click="toggle(o.id)"
    >
      <q-icon :name="o.icon" size="16px" aria-hidden="true" />{{ o.label
      }}<span class="list-filter__n">{{ o.n }}</span>
    </button>
  </div>
</template>

<script lang="ts">
import { computed, defineComponent, type PropType } from 'vue';
import { useI18n } from 'vue-i18n';
import { resolveChronicleType } from '@actograph/core';
import { CHRONICLE_TYPE_ORDER, CHRONICLE_TYPE_PRESENTATION } from 'src/chronicle-types/presentation';

export default defineComponent({
  name: 'ListFilters',
  props: {
    modelValue: { type: Array as PropType<string[]>, required: true },
    rows: {
      type: Array as PropType<import('@services/observations/interface').IObservation[]>,
      required: true,
    },
    projects: { type: Number, default: 0 },
  },
  emits: ['update:modelValue'],
  setup(props, { emit }) {
    const { t } = useI18n();
    const options = computed(() =>
      [
        { id: 'project', label: t('projects.many'), icon: 'mdi-folder-outline', n: props.projects },
        ...CHRONICLE_TYPE_ORDER.map((id) => ({
          id,
          label: t(CHRONICLE_TYPE_PRESENTATION[id].labelKey),
          icon: CHRONICLE_TYPE_PRESENTATION[id].icon,
          n: props.rows.filter((o) => resolveChronicleType(o) === id).length,
        })),
      ].filter((o) => o.n || props.modelValue.includes(o.id))
    );
    const toggle = (id: string) =>
      emit(
        'update:modelValue',
        props.modelValue.includes(id) ? props.modelValue.filter((x) => x !== id) : [...props.modelValue, id]
      );
    return { options, toggle };
  },
});
</script>

<style lang="scss" scoped>
.list-filters {
  display: flex;
  flex-wrap: wrap;
  gap: 6px;
}
.list-filter {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  flex: none;
  min-height: 32px;
  padding: 0 10px;
  border: 1px solid var(--line);
  border-radius: 16px;
  background: var(--surface);
  color: var(--text-strong);
  font: inherit;
  font-size: 0.8125rem;
  font-weight: 500;
  white-space: nowrap;
  cursor: pointer;
}
.list-filter:hover {
  background: var(--button-rest-bg);
}
.list-filter:focus-visible {
  outline: 2px solid var(--accent);
  outline-offset: 2px;
}
.list-filter--on::before {
  content: '✓';
}
.list-filter--on {
  border-color: var(--accent);
  background: var(--button-rest-bg);
  color: var(--accent-text);
}
.list-filter__n {
  color: var(--text-muted);
  font-weight: 400;
  font-variant-numeric: tabular-nums;
}
@media (max-width: 1023px) {
  .list-filters {
    width: 0;
    min-width: 100%;
    flex-wrap: nowrap;
    overflow-x: auto;
    scrollbar-width: none;
    &::-webkit-scrollbar {
      display: none;
    }
  }
  .list-filter {
    min-height: 40px;
    border-radius: 20px;
  }
}
</style>
