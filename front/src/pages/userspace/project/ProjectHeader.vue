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
      <q-icon name="warning" /> {{ messages.PROJECT_DUPLICATE }}
    </div>
  </header>
</template>

<script lang="ts">
import { defineComponent } from 'vue';
import ProjectChip from './ProjectChip.vue';
import { current, snapshot, useProjectData } from 'src/composables/use-projects/data';
import { editor } from 'src/composables/use-projects';
export default defineComponent({
  components: { ProjectChip },
  setup: () => ({ editor, project: current, snapshot, messages: useProjectData().messages }),
});
</script>

<style lang="scss" scoped>
.dup {
  background: var(--notice-bg);
  color: var(--notice-text);
  padding: 4px 12px;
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
