<template>
  <header v-if="project" class="project-header-bar">
    <div class="project-header-bar__row row items-center no-wrap">
      <h1 class="project-header-bar__name col">{{ project.name }}</h1>
      <project-chip size="md" class="project-header-bar__chip" />
      <q-btn
        flat
        dense
        no-caps
        icon="mdi-playlist-plus"
        :label="$t('projects.add')"
        :aria-label="$t('projects.add')"
        @click="editor = { mode: 'add', id: project.id }"
      />
    </div>
    <div v-if="snapshot?.duplicates.length" class="dup" role="status">
      {{ sameTime }}
      <button type="button" class="dup__link" @click="sameTimeOpen = true">{{ $t('projects.specify') }}</button>
    </div>
    <same-time-dialog v-model="sameTimeOpen" />
    <criterion-editor v-if="criterionEditor" v-bind="criterionEditor" @close="criterionEditor = undefined" />
  </header>
</template>

<script lang="ts">
import { computed, defineComponent, onBeforeUnmount } from 'vue';
import { useI18n } from 'vue-i18n';
import { projectDuplicateGroups } from '@actograph/core';
import { useProjectFormat } from 'src/composables/use-projects/format';
import ProjectChip from './ProjectChip.vue';
import CriterionEditor from './CriterionEditor.vue';
import SameTimeDialog from './SameTimeDialog.vue';
import { criterionEditor, current, sameTimeOpen, snapshot } from 'src/composables/use-projects/data';
import { editor } from 'src/composables/use-projects';
export default defineComponent({
  components: { ProjectChip, CriterionEditor, SameTimeDialog },
  setup() {
    const { t } = useI18n(),
      { nameList } = useProjectFormat();
    onBeforeUnmount(() => {
      criterionEditor.value = undefined;
      sameTimeOpen.value = false;
    });
    return {
      editor,
      project: current,
      snapshot,
      criterionEditor,
      sameTimeOpen,
      sameTime: computed(() => {
        const groups = projectDuplicateGroups(snapshot.value?.duplicates ?? []);
        if (groups.length !== 1) return t('projects.sameTimeMany');
        const [{ ids, readings }] = groups;
        return t('projects.' + { same: 'sameReadingsOne', some: 'sameSomeOne', different: 'sameTimeOne' }[readings], {
          names: nameList(ids),
        });
      }),
    };
  },
});
</script>

<style lang="scss" scoped>
.dup {
  background: var(--notice-bg);
  color: var(--notice-text);
  padding: 4px 12px;
  &__link {
    border: 0;
    background: none;
    padding: 4px 2px;
    font: inherit;
    font-weight: 600;
    text-decoration: underline;
    color: inherit;
    cursor: pointer;
  }
}
.project-header-bar {
  flex: 0 0 auto;
  width: 100%;
  container-type: inline-size;
  background: var(--surface);
  border-bottom: 1px solid var(--line);
}
.project-header-bar__row {
  min-height: 40px;
  padding: 2px 12px 2px 16px;
  gap: 8px;
}
.project-header-bar__name {
  margin: 0;
  min-width: 0;
  font-size: 1rem;
  font-weight: 600;
  line-height: 1.3;
  letter-spacing: normal;
  color: var(--text-strong);
  overflow-wrap: anywhere;
}
.project-header-bar__row :deep(.q-btn) {
  flex-shrink: 0;
  min-height: 36px;
  padding: 0 8px;
  border-radius: 8px;
  font-weight: 500;
  color: var(--text-strong);
  .q-icon {
    font-size: 20px;
  }
  .on-left {
    margin-right: 6px;
  }
}
@container (max-width: 640px) {
  .project-header-bar__row {
    padding: 2px 4px 2px 12px;
    gap: 2px;
  }
  .project-header-bar__row :deep(.q-btn .block),
  .project-header-bar__chip :deep(.project-chip__label) {
    display: none !important;
  }
  .project-header-bar__chip :deep(.q-icon) {
    margin: 0;
  }
  .project-header-bar__row :deep(.q-btn) {
    min-width: 40px;
    min-height: 40px;
    .on-left {
      margin-right: 0;
    }
  }
  .project-header-bar__name {
    font-size: 0.9375rem;
  }
}
</style>
