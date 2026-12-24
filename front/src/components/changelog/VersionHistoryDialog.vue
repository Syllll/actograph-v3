<template>
  <q-dialog ref="dialogRef" class="actograph-dialog" @hide="onDialogHide">
    <DDialogCard
      :title="$t('changelog.history')"
      size="lg"
      :cancelLabel="$t('common.close')"
      @cancel="onCancelClick"
    >
      <div class="version-history">
        <p class="text-body2 text-neutral-high q-mb-md">
          {{ $t(currentVersionLabel, { version }) }}
        </p>
        <div
          v-if="entries.length"
          class="version-history__list"
          tabindex="0"
          role="region"
          :aria-label="$t('changelog.history')"
        >
          <ChangelogEntry
            v-for="entry in entries"
            :key="entry.version"
            :entry="entry"
            :details-open="entries.length === 1"
          />
        </div>
        <div v-else class="column items-center text-center text-neutral-high q-py-lg">
          <q-icon name="mdi-history" size="40px" class="q-mb-sm" aria-hidden="true" />
          <span>{{ $t('changelog.historyEmpty') }}</span>
        </div>
      </div>
    </DDialogCard>
  </q-dialog>
</template>

<script lang="ts">
import { defineComponent } from 'vue';
import { useDialogPluginComponent } from 'quasar';
import { DDialogCard } from '@lib-improba/components';
import changelogService from '@services/changelog/index.service';
import ChangelogEntry from './ChangelogEntry.vue';

/** Dit de quelle application sont les versions listées : chacune ne montre que les siennes. */
const CURRENT_VERSION_LABELS = {
  desktop: 'changelog.currentVersionDesktop',
  'desktop-test': 'changelog.currentVersionDesktopTest',
  web: 'changelog.currentVersionWeb',
} as const;

export default defineComponent({
  name: 'VersionHistoryDialog',
  components: { DDialogCard, ChangelogEntry },
  emits: [...useDialogPluginComponent.emits],
  setup() {
    const { dialogRef, onDialogHide, onDialogCancel } = useDialogPluginComponent();
    return {
      dialogRef,
      onDialogHide,
      onCancelClick: onDialogCancel,
      entries: changelogService.versionHistory(),
      currentVersionLabel: CURRENT_VERSION_LABELS[changelogService.target],
      version: process.env.APP_VERSION ?? '',
    };
  },
});
</script>

<style scoped lang="scss">
.version-history {
  padding: 0 8px;

  &__list {
    max-height: 55vh;
    overflow-y: auto;
    padding-right: 8px;

    > * + * {
      margin-top: 16px;
      padding-top: 16px;
      border-top: 1px solid var(--neutral-low);
    }
  }
}
</style>
