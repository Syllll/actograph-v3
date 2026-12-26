<template>
  <div
    v-if="project"
    class="project-nav-block"
    :class="{ 'project-nav-block--folded': p.inProject.value }"
    role="group"
    :aria-label="project.name"
  >
    <q-item
      class="project-nav-header"
      :clickable="p.inProject.value"
      @click="p.inProject.value && p.back()"
    >
      <q-item-section avatar
        ><q-icon :name="p.inProject.value ? 'mdi-folder-open-outline' : 'mdi-folder-open'"
      /></q-item-section>
      <q-item-section>
        <q-item-label lines="1" class="text-weight-medium"
          >{{ project.name
          }}<q-tooltip anchor="center right" self="center left">{{ project.name }}</q-tooltip></q-item-label
        >
        <div v-if="!mini"><project-chip /></div>
      </q-item-section>
      <q-item-section side>
        <q-btn
          flat
          round
          dense
          size="sm"
          icon="close"
          color="grey-7"
          :aria-label="$t('projects.close')"
          @click.stop="p.close()"
          ><q-tooltip>{{ $t('projects.close') }}</q-tooltip></q-btn
        >
      </q-item-section>
    </q-item>
    <div v-if="!p.inProject.value" class="project-nav-steps">
      <q-list dense>
        <q-item
          v-for="step in p.steps.value"
          :key="step.key"
          v-ripple
          clickable
          :aria-label="step.label"
          :active="step.isActive()"
          active-class="active"
          @click="step.go()"
        >
          <q-item-section avatar><q-icon :name="step.icon" size="sm" /></q-item-section>
          <q-item-section>{{ step.label }}</q-item-section>
          <q-item-section v-if="step.badge && !mini" side
            ><q-badge rounded class="project-badge" :label="step.badge"
              ><q-tooltip>{{ $t('projects.pending', step.badge) }}</q-tooltip></q-badge
            ></q-item-section
          >
        </q-item>
        <div class="project-actions-separator q-my-xs" />
        <q-item v-ripple clickable @click="editor = { mode: 'add', id: project.id }"
          ><q-item-section avatar><q-icon name="mdi-playlist-plus" size="sm" /></q-item-section
          ><q-item-section>{{ $t('projects.add') }}</q-item-section></q-item
        >
        <q-item v-ripple clickable @click="p.exportProject()"
          ><q-item-section avatar><q-icon name="mdi-download" size="sm" /></q-item-section
          ><q-item-section>{{ $t('projects.export') }}</q-item-section></q-item
        >
      </q-list>
    </div>
  </div>
</template>

<script lang="ts">
import { defineComponent } from 'vue';
import ProjectChip from './ProjectChip.vue';
import { current } from 'src/composables/use-projects/data';
import { editor, useProjects } from 'src/composables/use-projects';
export default defineComponent({
  components: { ProjectChip },
  props: { mini: Boolean },
  setup: () => ({ editor, project: current, p: useProjects() }),
});
</script>

<style lang="scss" scoped>
.active {
  color: var(--accent-text);
  font-weight: 600;
}
.project-nav-block {
  margin: 4px 8px;
  padding: 4px 0;
  border-radius: 8px;
  overflow: hidden;
  background: color-mix(in srgb, var(--accent) 14%, var(--secondary));
}
.project-nav-block--folded {
  background: var(--tint);
  border: 1px solid var(--line);
}
.project-nav-header {
  padding-left: 8px;
  padding-right: 4px;
}
.project-nav-steps {
  box-shadow: inset 3px 0 0 var(--accent);
  .q-item {
    padding-left: 8px;
  }
}
.project-actions-separator {
  border-bottom: 1px dashed var(--line);
}
.project-badge {
  background: var(--accent-strong) !important;
  color: #fff;
}
</style>
