<template>
  <q-dialog
    ref="dialogRef"
    class="actograph-dialog"
    data-testid="adjust-consent-dialog"
    :aria-label="t('graphTools.consent.title')"
    @hide="onDialogHide"
  >
    <DDialogCard :title="t('graphTools.consent.title')" size="lg">
      <div class="text-body2">{{ t('graphTools.consent.message') }}</div>
      <template #actions>
        <DCancelBtn
          :label="t('graphTools.consent.cancel')"
          data-testid="adjust-consent-cancel"
          @click="onDialogCancel"
        />
        <q-btn
          outline
          no-caps
          rounded
          color="primary"
          :label="t('graphTools.consent.copy')"
          data-testid="adjust-consent-copy"
          @click="choose('copy')"
        />
        <DSubmitBtn
          :label="t('graphTools.consent.accept')"
          data-testid="adjust-consent-accept"
          @click="choose('accept')"
        />
      </template>
    </DDialogCard>
  </q-dialog>
</template>

<script lang="ts">
import { defineComponent } from 'vue';
import { useDialogPluginComponent } from 'quasar';
import { useI18n } from 'vue-i18n';
import { DCancelBtn, DDialogCard, DSubmitBtn } from '@lib-improba/components';

/**
 * Avertissement avant le premier ajustement d'une chronique enregistrée.
 * N'écrit rien : `ok` rend le choix (`accept` ou `copy`), appliqué par
 * `useAdjustConsent`.
 */
export default defineComponent({
  name: 'AdjustConsentDialog',
  components: { DCancelBtn, DDialogCard, DSubmitBtn },
  emits: [...useDialogPluginComponent.emits],
  setup() {
    const { t } = useI18n();
    const { dialogRef, onDialogHide, onDialogOK, onDialogCancel } = useDialogPluginComponent();
    const choose = (choice: 'accept' | 'copy') => onDialogOK(choice);
    return { t, dialogRef, onDialogHide, onDialogCancel, choose };
  },
});
</script>
