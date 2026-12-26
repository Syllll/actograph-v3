<template>
  <q-chip
    clickable
    dense
    square
    class="project-value q-ma-none"
    :aria-label="attr.name + ' ' + valueLabel"
    @click.stop
  >
    {{ valueLabel }}<q-icon name="mdi-chevron-down" class="q-ml-xs" aria-hidden="true" />
    <q-menu @click.stop>
      <q-list dense>
        <q-item-label header class="q-py-sm">{{ attr.name }}</q-item-label>
        <q-item v-close-popup clickable @click="$emit('pick', null)"
          ><q-item-section>{{ $t('projects.unset') }}</q-item-section></q-item
        >
        <q-item
          v-for="v in attr.values"
          :key="v.id"
          v-close-popup
          clickable
          :active="v.id === value"
          active-class="text-accent text-weight-bold"
          @click="$emit('pick', v.id)"
          ><q-item-section>{{ v.name }}</q-item-section></q-item
        >
      </q-list>
    </q-menu>
  </q-chip>
</template>

<script lang="ts">
import { defineComponent } from 'vue';
import { computed, type PropType } from 'vue';
import { useI18n } from 'vue-i18n';
import type { ProjectCriterion } from '@actograph/core';

export default defineComponent({
  name: 'ProjectValue',
  props: {
    attr: { type: Object as PropType<ProjectCriterion>, required: true },
    value: { type: String, default: undefined },
  },
  emits: ['pick'],
  setup(props) {
    const { t } = useI18n();
    return {
      valueLabel: computed(
        () => props.attr.values.find((v) => v.id === props.value)?.name ?? t('projects.unset')
      ),
    };
  },
});
</script>

<style lang="scss" scoped>
.project-value {
  background: color-mix(in srgb, var(--control) 12%, transparent);
  color: var(--text-strong);
  border-radius: 6px;
  font-size: 0.8125rem;
  height: 28px;
  padding: 0 8px;
}
@media (pointer: coarse) {
  .project-value {
    height: 34px;
  }
}
</style>
