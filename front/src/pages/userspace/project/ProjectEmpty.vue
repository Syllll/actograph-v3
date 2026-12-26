<template>
  <div class="column items-center q-pa-lg text-center project-empty">
    <q-icon :name="icon" size="64px" aria-hidden="true" />
    <div class="text-h6">{{ $t('projects.emptyTitle') }}</div>
    <p class="q-mb-md">{{ $t('projects.emptyHint') }}</p>
    <q-btn
      outline
      no-caps
      color="accent"
      icon="mdi-playlist-plus"
      :label="$t('projects.add')"
      @click="editor = { mode: 'add', id: project?.id }"
    />
  </div>
</template>
<script lang="ts">
import { defineComponent } from 'vue';
import { current } from 'src/composables/use-projects/data';
import { editor } from 'src/composables/use-projects';
export default defineComponent({
  props: { icon: { type: String, required: true } },
  setup: () => ({ editor, project: current }),
});
</script>
