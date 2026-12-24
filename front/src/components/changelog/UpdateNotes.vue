<template>
  <div class="update-notes">
    <!-- Seuls les messages sont annoncés : la liste, longue, se lit à la demande. -->
    <div aria-live="polite">
      <div v-if="state.loading" class="row items-center text-body2 text-neutral-high q-gutter-x-sm">
        <q-spinner size="1.25em" />
        <span>{{ $t('changelog.notesLoading') }}</span>
      </div>
      <p v-else-if="!state.entries.length" class="text-body2 text-neutral-high q-mb-none">
        {{ $t('changelog.notesEmpty') }}
      </p>
    </div>
    <div
      v-if="!state.loading && state.entries.length"
      class="update-notes__list"
      tabindex="0"
      role="region"
      :aria-label="$t('changelog.notes')"
    >
      <ChangelogEntry v-for="entry in state.entries" :key="entry.version" :entry="entry" />
    </div>
  </div>
</template>

<script lang="ts">
import { defineComponent, reactive, watch } from 'vue';
import type { ChangelogEntry as ChangelogEntryData } from '@actograph/core';
import changelogService from '@services/changelog/index.service';
import ChangelogEntry from './ChangelogEntry.vue';

/** Ce qu'apporte la version proposée. Se charge seul, sans retenir la fenêtre de mise à jour. */
export default defineComponent({
  name: 'UpdateNotes',
  components: { ChangelogEntry },
  props: {
    version: { type: String, required: true },
  },
  setup(props) {
    const state = reactive({ loading: true, entries: [] as ChangelogEntryData[] });
    watch(() => props.version, async (version) => {
      state.loading = true;
      const entries = await changelogService.updateNotes(version);
      if (version !== props.version) return;
      state.entries = entries;
      state.loading = false;
    }, { immediate: true });
    return { state };
  },
});
</script>

<style scoped lang="scss">
.update-notes__list {
  max-height: 45vh;
  overflow-y: auto;
  padding-right: 8px;

  > * + * {
    margin-top: 16px;
    padding-top: 16px;
    border-top: 1px solid var(--neutral-low);
  }
}
</style>
