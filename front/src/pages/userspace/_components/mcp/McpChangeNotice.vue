<template>
  <q-dialog v-if="notice" :model-value="true" persistent class="actograph-dialog">
    <!-- Les raccourcis clavier de la page modifieraient la chronique sous l'avis. -->
    <DDialogCard
      :title="$t(title)"
      size="md"
      role="alertdialog"
      data-testid="mcp-notice"
      @keydown.stop
      @keyup.stop
      @keypress.stop
    >
      <p>{{ $t(message) }}</p>
      <p v-if="notice.failed" role="alert" class="text-negative">{{ $t('mcp.notice.failed') }}</p>
      <template #actions>
        <template v-if="!isPanel">
          <DCancelBtn
            v-if="notice.deleted || notice.failed"
            :label="$t('mcp.notice.close')"
            :disable="notice.busy"
            data-testid="mcp-notice-close"
            @click="activity.closeChronicle"
          />
          <DCancelBtn
            v-if="notice.undoId !== null && !notice.deleted"
            :label="$t('mcp.notice.undoChange')"
            :disable="notice.busy"
            @click="activity.undoNoticed"
          />
          <DSubmitBtn
            v-if="notice.undoId !== null && notice.deleted"
            :label="$t('mcp.notice.undoDelete')"
            :loading="notice.busy"
            data-testid="mcp-notice-undo"
            @click="activity.undoNoticed"
          />
          <DSubmitBtn
            v-if="!notice.deleted"
            :label="$t('mcp.notice.reload')"
            :loading="notice.busy"
            data-testid="mcp-notice-reload"
            @click="activity.reload"
          />
        </template>
      </template>
    </DDialogCard>
  </q-dialog>
</template>

<script lang="ts">
import { computed, defineComponent, onMounted, onUnmounted } from 'vue';
import { DCancelBtn, DDialogCard, DSubmitBtn } from '@lib-improba/components';
import { useMcpActivity } from 'src/composables/use-mcp-activity';
import { useWindowSync } from 'src/composables/use-window-sync';

/** Avis bloquant, dans la fenêtre principale et dans les panneaux détachés. */
export default defineComponent({
  name: 'McpChangeNotice',
  components: { DCancelBtn, DDialogCard, DSubmitBtn },
  setup() {
    const activity = useMcpActivity();
    const isPanel = useWindowSync().isPopupWindow;
    const notice = computed(() => activity.state.notice);

    const title = computed(() => {
      if (notice.value?.deleted) return 'mcp.notice.deleted';
      return notice.value?.cause === 'undo' ? 'mcp.notice.undone' : 'mcp.notice.changed';
    });
    const message = computed(() => {
      const deleted = notice.value?.deleted;
      if (isPanel) return deleted ? 'mcp.notice.panelDeletedMessage' : 'mcp.notice.panelMessage';
      if (!deleted) return 'mcp.notice.changedMessage';
      return notice.value?.undoId === null
        ? 'mcp.notice.deletedMessage'
        : 'mcp.notice.deletedByAssistant';
    });

    onMounted(activity.start);
    onUnmounted(activity.stop);

    return { activity, isPanel, notice, title, message };
  },
});
</script>
