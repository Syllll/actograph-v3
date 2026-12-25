<template>
  <q-item tag="label" clickable :disable="!original.snapshot.value">
    <q-item-section>{{ t('graphTools.ghost') }}</q-item-section>
    <q-item-section side>
      <q-toggle
        v-model="showGhost"
        dense
        color="accent"
        :disable="!original.snapshot.value"
        :aria-label="t('graphTools.ghost')"
        data-testid="graph-ghost-toggle"
      />
    </q-item-section>
    <q-tooltip>{{ t('graphTools.ghostHint') }}</q-tooltip>
  </q-item>
  <q-item v-close-popup clickable data-testid="graph-original-view" @click="viewOriginal">
    <q-item-section>{{ t('graphTools.original.view') }}</q-item-section>
  </q-item>
  <q-item
    v-close-popup
    clickable
    :disable="!original.canRestore.value"
    data-testid="graph-original-restore"
    @click="restoreOriginal"
  >
    <q-item-section>{{ t('graphTools.original.restore') }}</q-item-section>
  </q-item>
</template>

<script lang="ts">
import { defineComponent } from 'vue';
import { useI18n } from 'vue-i18n';
import { useOriginalReadings } from 'src/composables/graph-tools/use-original-readings';
import { askDialog } from 'src/utils/dialog-promise';
import OriginalReadingsDialog from './OriginalReadingsDialog.vue';
import RestoreOriginalDialog from './RestoreOriginalDialog.vue';

/** Tout ce qui concerne les relevés d'origine : les superposer, les revoir, les rétablir. */
export default defineComponent({
  name: 'OriginalReadingsItems',
  setup() {
    const { t } = useI18n();
    const original = useOriginalReadings();
    const restoreOriginal = () => { void askDialog({ component: RestoreOriginalDialog }); };
    const viewOriginal = async () => {
      const next = await askDialog<'restore'>({ component: OriginalReadingsDialog });
      if (next === 'restore') restoreOriginal();
    };
    return { t, original, showGhost: original.showGhost, viewOriginal, restoreOriginal };
  },
});
</script>
