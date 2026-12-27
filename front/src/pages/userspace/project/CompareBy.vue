<template>
  <q-select
    class="compare-by"
    dense
    outlined
    emit-value
    map-options
    options-dense
    :model-value="project.groupBy"
    :label="$t('projects.compare')"
    :display-value="project.criteria.find((c) => c.id === project.groupBy)?.name || $t('projects.noGroup')"
    :options="options"
    :disable="busy"
    @update:model-value="pick"
  />
</template>
<script lang="ts">
import { defineComponent, computed } from 'vue';
import { useI18n } from 'vue-i18n';
import { criterionEditor, project, useProjectData } from 'src/composables/use-projects/data';
const NEW = '+';
export default defineComponent({
  setup() {
    const { t } = useI18n();
    const data = useProjectData();
    const options = computed(() => [
      { label: t('projects.noGroup'), value: null },
      ...project.value.criteria.map((c) => ({ label: c.name, value: c.id })),
      // Without a criterion the list would only offer not to compare.
      { label: t('projects.newCriterion'), value: NEW },
    ]);
    function pick(value: string | null) {
      if (value === NEW) criterionEditor.value = { id: '', compare: true };
      else void data.save({ groupBy: value });
    }
    return { project, options, pick, ...data };
  },
});
</script>
<style scoped>
.compare-by {
  min-width: 160px;
  max-width: 100%;
}
</style>
