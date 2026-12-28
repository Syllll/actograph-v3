<template>
  <div v-if="project" class="active-project">
    <div class="chronicle-header project-card q-pa-md q-mb-sm">
      <div class="row items-center q-mb-xs">
        <div class="text-h5 text-weight-bold text-primary col">{{ project.name }}</div>
        <q-btn
          flat
          dense
          no-caps
          color="accent"
          icon="mdi-playlist-plus"
          :label="compactWorkspace ? undefined : $t('projects.add')"
          :aria-label="$t('projects.add')"
          class="col-auto q-ml-sm q-px-sm"
          @click="editor = { mode: 'add', id: project.id }"
        />
      </div>
      <div v-if="project.description" class="text-body2 text-grey-8 q-mb-sm">{{ project.description }}</div>
      <div class="row items-center q-gutter-x-md text-body2 text-grey-7">
        <span
          ><q-icon name="mdi-book-multiple" size="xs" class="q-mr-xs" />{{
            counted
          }}</span
        >
        <span
          ><q-icon name="mdi-clock-outline" size="xs" class="q-mr-xs" />{{ $t('projects.observed') }} ·
          {{
            fd(
              view.rows.reduce(
                (s, o) => s + (o.source.status === 'ready' && !o.secondOf ? o.duration : 0),
                0
              ),
              false
            )
          }}</span
        >
        <button
          v-if="pending.length"
          type="button"
          class="cursor-pointer project-todo"
          @click="p.goTo('protocol')"
        >
          <q-icon name="mdi-link-variant" size="xs" class="q-mr-xs" />{{
            $t('projects.pending', pending.length)
          }}
        </button>
      </div>
      <div class="row q-gutter-sm q-mt-md" :class="{ 'project-cta--compact': compactWorkspace }">
        <!-- The comparison is where a project opens: it comes first. -->
        <q-btn
          v-for="(step, i) in p.steps.value"
          :key="step.key"
          :icon="step.icon"
          :label="step.cta"
          class="cta-btn"
          :class="[compactWorkspace ? '' : 'col', i === 0 ? 'bg-accent-strong text-white' : '']"
          :outline="i > 0"
          :unelevated="i === 0"
          color="accent"
          no-caps
          @click="step.go()"
        />
      </div>
    </div>
  </div>
</template>

<script lang="ts">
import { computed, defineComponent } from 'vue';
import { useI18n } from 'vue-i18n';
import { current, view, pending, chronicleCount } from 'src/composables/use-projects/data';
import { editor, useProjects } from 'src/composables/use-projects';
import { useProjectFormat } from 'src/composables/use-projects/format';
import { compactWorkspace } from 'src/composables/use-drawer';
export default defineComponent({
  setup: () => {
    const { t } = useI18n();
    return {
    counted: computed(() =>
      chronicleCount((key, n) => t(key, n), {
        id: current.value!.id,
        observationIds: current.value!.members.map((m) => m.observationId),
        secondCodings: 0,
      })
    ),
    editor,
    project: current,
    view,
    pending,
    compactWorkspace,
    p: useProjects(),
    fd: useProjectFormat().fd,
    };
  },
});
</script>

<style lang="scss" scoped>
.project-card {
  background: var(--tint);
  border-left: 4px solid var(--text-strong);
  border-radius: 0.5rem;
  box-shadow: 0 2px 4px rgba(0, 0, 0, 0.05);
}
.cta-btn {
  border-radius: 0.5rem;
  font-weight: 500;
}
.cta-btn.q-btn--outline {
  background: var(--surface);
}
.project-todo {
  border: 0;
  background: none;
  color: var(--accent-text);
  font-weight: 500;
}
.project-cta--compact {
  display: none;
}
</style>
