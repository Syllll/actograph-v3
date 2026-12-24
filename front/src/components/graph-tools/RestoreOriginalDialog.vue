<template>
  <q-dialog
    ref="dialogRef"
    class="actograph-dialog"
    data-testid="restore-original-dialog"
    :persistent="state.writing"
    :aria-label="t('graphTools.original.restoreTitle')"
    @hide="onDialogHide"
  >
    <DDialogCard :title="t('graphTools.original.restoreTitle')" size="md">
      <div class="text-body2" data-testid="restore-original-message">{{ message }}</div>
      <template #actions>
        <DCancelBtn :label="t('dialogs.cancel')" :disable="state.writing" @click="onDialogCancel" />
        <DSubmitBtn
          :label="t('graphTools.original.restoreConfirm')"
          :disable="!canRestore || !changed"
          :loading="state.writing"
          data-testid="restore-original-confirm"
          @click="confirm"
        />
      </template>
    </DDialogCard>
  </q-dialog>
</template>

<script lang="ts">
import { computed, defineComponent, reactive } from 'vue';
import { useDialogPluginComponent } from 'quasar';
import { useI18n } from 'vue-i18n';
import { DCancelBtn, DDialogCard, DSubmitBtn } from '@lib-improba/components';
import { useOriginalReadings } from 'src/composables/graph-tools/use-original-readings';

/** Confirmation du retour aux relevés d'origine, avec les comptes réels. */
export default defineComponent({
  name: 'RestoreOriginalDialog',
  components: { DCancelBtn, DDialogCard, DSubmitBtn },
  emits: [...useDialogPluginComponent.emits],
  setup() {
    const { t, locale } = useI18n();
    const { dialogRef, onDialogHide, onDialogOK, onDialogCancel } = useDialogPluginComponent();
    const { snapshot, diff, canRestore, restore } = useOriginalReadings();
    const state = reactive({ writing: false });

    const changed = computed(() => diff.value.missing.length > 0 || diff.value.extra.length > 0);
    const message = computed(() => {
      if (!snapshot.value) return t('graphTools.original.unreadable');
      if (!changed.value) return t('graphTools.original.restoreNothing');
      const { frozenAt } = snapshot.value;
      const removed = diff.value.extra.length;
      const added = diff.value.missing.length;
      const effects = [
        ...(removed > 0 ? [t('graphTools.original.restoreRemoved', { count: removed }, removed)] : []),
        ...(added > 0 ? [t('graphTools.original.restoreAdded', { count: added }, added)] : []),
      ];
      return [
        t('graphTools.original.restoreState', {
          date: frozenAt.toLocaleDateString(locale.value),
          time: frozenAt.toLocaleTimeString(locale.value, { hour: '2-digit', minute: '2-digit' }),
        }),
        `${effects.join(', ')}.`,
        t('graphTools.original.restoreKept'),
      ].join(' ');
    });

    const confirm = async () => {
      if (state.writing) return;
      state.writing = true;
      try {
        // Un échec est déjà affiché : le dialogue reste ouvert pour réessayer.
        if (await restore()) onDialogOK();
      } finally {
        state.writing = false;
      }
    };

    return { t, dialogRef, onDialogHide, onDialogCancel, state, message, canRestore, changed, confirm };
  },
});
</script>
