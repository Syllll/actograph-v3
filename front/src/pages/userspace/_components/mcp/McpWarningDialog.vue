<template>
  <q-dialog ref="dialogRef" class="actograph-dialog" @hide="onDialogHide">
    <DDialogCard
      :title="$t('mcp.warning.title')"
      size="md"
      :cancel-label="$t('mcp.warning.cancel')"
      :submit-label="$t('mcp.warning.accept')"
      data-testid="mcp-warning"
      @cancel="onDialogCancel"
      @submit="onDialogOK"
    >
      <p>{{ $t('mcp.warning.access') }}</p>
      <p>{{ $t('mcp.warning.sharing') }}</p>
      <p>{{ $t('mcp.warning.confirmations') }}</p>
      <p>{{ $t('mcp.warning.undo') }}</p>
      <p v-if="student" data-testid="mcp-warning-student">{{ $t('mcp.studentNotice') }}</p>
      <p class="q-mb-none">{{ $t('mcp.warning.off') }}</p>
    </DDialogCard>
  </q-dialog>
</template>

<script lang="ts">
import { defineComponent } from 'vue';
import { useDialogPluginComponent } from 'quasar';
import { DDialogCard } from '@lib-improba/components';

export default defineComponent({
  name: 'McpWarningDialog',
  components: { DDialogCard },
  props: {
    /** Accès étudiant : ce que l'assistant produit porte la mention. */
    student: { type: Boolean, default: false },
  },
  emits: [...useDialogPluginComponent.emits],
  setup() {
    const { dialogRef, onDialogHide, onDialogOK, onDialogCancel } = useDialogPluginComponent();
    return { dialogRef, onDialogHide, onDialogOK, onDialogCancel };
  },
});
</script>
