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
    >
      <template #option="{ opt, itemProps }">
        <q-separator v-if="opt.value === OTHER" />
        <q-item v-bind="itemProps" :class="{ 'compare-by__other': opt.value === OTHER }">
          <q-item-section v-if="opt.value === OTHER" side><q-icon name="mdi-plus" size="20px" /></q-item-section>
          <q-item-section>{{ opt.label }}</q-item-section>
        </q-item>
      </template>
    </q-select>
  </div>
</template>
<script lang="ts">
import { defineComponent, computed } from 'vue';
import { useI18n } from 'vue-i18n';
import { projectKind } from '@actograph/core';
import { editor } from 'src/composables/use-projects';
import { project, useProjectData } from 'src/composables/use-projects/data';
/** Not a comparison of the project: opens the window that prepares one. */
const OTHER = '+';
export default defineComponent({
  setup() {
    const { t } = useI18n();
    const data = useProjectData();
    const options = computed(() => [
      { label: t('projects.noGroup'), value: null },
      ...project.value.criteria.map((c) => ({ label: c.name, value: c.id })),
      // Nothing is compared yet: there is no "other" comparison.
      {
        label: t(projectKind(project.value) === 'none' ? 'compare.compareGroups' : 'compare.prepareOther'),
        value: OTHER,
      },
    ]);
    // Without groups, the project keeps what the user wants to see in that case (two observers or nothing).
    const pick = (value: string | null) => {
      if (value === OTHER) editor.value = { mode: 'compare', id: project.value.id };
      else
        void data.save(
          value === null
            ? { groupBy: null, ungrouped: project.value.ungrouped ?? 'none' }
            : { groupBy: value }
        );
    };
    const current = computed(
      () => project.value.criteria.find((c) => c.id === project.value.groupBy)?.name || t('projects.noGroup')
    );
    return { OTHER, project, options, pick, current, ...data };
  },
});
</script>
<style scoped>
.compare-by {
  max-width: 100%;
}
.compare-by__select {
  min-width: min(300px, 60vw);
}
.compare-by__other,
.compare-by__other .q-icon {
  color: var(--accent-text);
}
</style>
