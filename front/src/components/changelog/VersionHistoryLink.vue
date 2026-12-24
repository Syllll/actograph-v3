<template>
  <q-btn
    flat
    dense
    no-caps
    class="text-text-link"
    :label="$t('changelog.history')"
    data-testid="version-history"
    @click="open"
  />
</template>

<script lang="ts">
import { defineComponent } from 'vue';
import { createDialog } from '@lib-improba/utils/dialog.utils';
import VersionHistoryDialog from './VersionHistoryDialog.vue';

export default defineComponent({
  name: 'VersionHistoryLink',
  setup: () => ({
    open: () => {
      void createDialog({ component: VersionHistoryDialog });
    },
  }),
});
</script>
