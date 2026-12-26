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
    @update:model-value="(groupBy:string|null)=>save({groupBy})"
  />
</template>
<script lang="ts">
import { defineComponent, computed } from 'vue';
import { useI18n } from 'vue-i18n';
import { project, useProjectData } from 'src/composables/use-projects/data';
export default defineComponent({
  setup() {
    const { t } = useI18n();
    const options = computed(() => [
      { label: t('projects.noGroup'), value: null },
      ...project.value.criteria.map((c) => ({ label: c.name, value: c.id })),
    ]);
    return { project, options, ...useProjectData() };
  },
});
</script>
<style scoped>
.compare-by {
  min-width: 160px;
  max-width: 100%;
}
</style>
