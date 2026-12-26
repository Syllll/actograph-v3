<template>
  <nav v-if="project && p.inProject.value" class="project-return" :aria-label="$t('projects.one')">
    <q-btn
      flat
      dense
      no-caps
      no-wrap
      icon="mdi-arrow-left"
      class="project-return__back"
      :aria-label="$t('projects.return') + ' ' + project.name"
      @click="p.back()"
    >
      <span class="ellipsis q-ml-xs">{{ project.name }}</span>
    </q-btn>
    <q-space />
    <template v-if="index >= 0">
      <span class="project-return__count">{{
        $t('projects.outOf', { n: index + 1, total: list.length })
      }}</span>
      <q-btn
        flat
        dense
        round
        icon="mdi-chevron-left"
        :aria-label="$t('projects.previous')"
        :disable="index <= 0"
        @click="go(-1)"
        ><q-tooltip v-if="list[index - 1]">{{ list[index - 1].source.name }}</q-tooltip></q-btn
      >
      <q-btn
        flat
        dense
        round
        icon="mdi-chevron-right"
        :aria-label="$t('projects.next')"
        :disable="index >= list.length - 1"
        @click="go(1)"
        ><q-tooltip v-if="list[index + 1]">{{ list[index + 1].source.name }}</q-tooltip></q-btn
      >
    </template>
  </nav>
</template>

<script lang="ts">
import { computed, defineComponent } from 'vue';
import { useRouter } from 'vue-router';
import { current, analysis } from 'src/composables/use-projects/data';
import { useProjects } from 'src/composables/use-projects';
export default defineComponent({
  setup() {
    const p = useProjects(),
      router = useRouter();
    const list = computed(() => {
      const a = analysis.value;
      if (!a) return [];
      return [...a.groups.flatMap((g) => g.items), ...a.rows.filter((o) => o.status !== 'ready')];
    });
    const index = computed(() => list.value.findIndex((o) => o.observationId === p.opened.value?.id));
    function go(d: number) {
      const next = list.value[index.value + d];
      if (next) void p.openChronicle(next.observationId, String(router.currentRoute.value.name));
    }
    return { project: current, p, list, index, go };
  },
});
</script>

<style lang="scss" scoped>
.project-return {
  display: flex;
  align-items: center;
  gap: 4px;
  min-height: 40px;
  padding: 2px 12px 2px 8px;
  background: var(--tint);
  border-top: 1px solid var(--line);
  :deep(.q-btn) {
    min-height: 34px;
    color: var(--text-strong);
    .q-icon {
      font-size: 20px;
    }
  }
  :deep(.project-return__back) {
    min-width: 0;
    flex-shrink: 1;
    padding: 0 10px;
    border-radius: 8px;
    font-weight: 600;
    color: var(--accent-text);
    .q-icon {
      font-size: 18px;
    }
    .q-btn__content {
      min-width: 0;
      flex-wrap: nowrap;
    }
  }
}
.project-return__count {
  font-size: 0.8125rem;
  color: var(--text-muted);
  white-space: nowrap;
  margin-right: 4px;
}
@media (max-width: 1023px) {
  .project-return {
    padding: 2px 4px;
    :deep(.q-btn) {
      min-height: 40px;
      min-width: 40px;
    }
  }
}
</style>
