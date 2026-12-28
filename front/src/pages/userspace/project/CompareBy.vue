<template>
  <div class="compare-by row items-center">
    <q-select
      class="col compare-by__select"
      dense
      outlined
      emit-value
      map-options
      options-dense
      :model-value="project.groupBy"
      :label="$t('projects.compare')"
      :display-value="current"
      :options="options"
      :disable="busy"
      @update:model-value="pick"
    />
    <q-btn
      flat
      dense
      no-caps
      color="accent"
      icon="mdi-compare-horizontal"
      class="compare-by__change"
      :label="$q.screen.lt.md ? undefined : $t(change)"
      :aria-label="$t(change)"
      @click="editor = { mode: 'compare', id: project.id }"
    >
      <q-tooltip v-if="$q.screen.lt.md">{{ $t(change) }}</q-tooltip>
    </q-btn>
    <p class="compare-by__hint">{{ $t(together ? 'projects.compareHintNone' : 'projects.compareHint') }}</p>
  </div>
</template>
<script lang="ts">
import { defineComponent, computed } from 'vue';
import { useI18n } from 'vue-i18n';
import { projectKind } from '@actograph/core';
import { editor } from 'src/composables/use-projects';
import { project, useProjectData } from 'src/composables/use-projects/data';
export default defineComponent({
  setup() {
    const { t } = useI18n();
    const data = useProjectData();
    const options = computed(() => [
      { label: t('projects.noGroup'), value: null },
      ...project.value.criteria.map((c) => ({ label: c.name, value: c.id })),
    ]);
    // Without groups, the project keeps what the user wants to see in that case (two observers or nothing).
    const pick = (value: string | null) =>
      void data.save(
        value === null
          ? { groupBy: null, ungrouped: project.value.ungrouped ?? 'none' }
          : { groupBy: value }
      );
    const current = computed(
      () => project.value.criteria.find((c) => c.id === project.value.groupBy)?.name || t('projects.noGroup')
    );
    /** Nothing is compared: the page of the graphs has another name. */
    const together = computed(() => projectKind(project.value) === 'none');
    const change = computed(() => (together.value ? 'compare.compareGroups' : 'compare.changeQuestion'));
    return { together, change, project, options, pick, current, editor, ...data };
  },
});
</script>
<style scoped>
.compare-by {
  min-width: 160px;
  max-width: 100%;
  gap: 4px;
}
.compare-by__select {
  min-width: 160px;
}
.compare-by__hint {
  flex: 1 0 100%;
  margin: 0;
  font-size: 0.75rem;
  line-height: 1.3;
  color: var(--text-muted);
}
</style>
