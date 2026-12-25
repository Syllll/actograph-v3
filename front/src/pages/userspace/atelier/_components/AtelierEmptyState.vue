<template>
  <div class="atelier-empty column items-center justify-center q-pa-xl" data-test="atelier-empty">
    <div class="atelier-empty__card q-pa-lg">
      <div class="text-h6 q-mb-md">{{ t('atelierUi.emptyTitle') }}</div>
      <ol class="atelier-empty__steps q-mb-lg">
        <li>{{ t('atelierUi.emptyStep1') }}</li>
        <li>{{ t('atelierUi.emptyStep2') }}</li>
        <li>{{ t('atelierUi.emptyStep3') }}</li>
      </ol>
      <div class="row q-gutter-sm">
        <q-btn
          v-if="!readOnly"
          unelevated
          no-caps
          color="accent"
          text-color="white"
          icon="mdi-plus-box-outline"
          :label="t('atelierUi.addGroup')"
          data-test="atelier-empty-add-group"
          @click="addGroup"
        />
        <q-btn
          outline
          no-caps
          color="accent"
          icon="mdi-content-copy"
          :label="t('atelierUi.startFromExample')"
          data-test="atelier-start-from-example"
          @click="chronicleActions.loadNamedExample(exampleKey)"
        />
      </div>
      <div class="text-caption text-grey-7 q-mt-sm">{{ t('atelierUi.exampleHint') }}</div>
    </div>
  </div>
</template>

<script lang="ts">
import { defineComponent } from 'vue';
import { useI18n } from 'vue-i18n';
import { ProtocolItemActionEnum } from '@actograph/core';
import { useChronicleActions } from 'src/composables/use-chronicle-actions';
import { useProtocolEditing } from 'src/composables/use-protocol-editing';
import { nextAvailableName } from 'src/utils/protocol-groups';

/**
 * État vide : trois phrases courtes, « + grande catégorie » et « Partir de
 * l'exemple » (copie de l'exemple Parcours par le mécanisme de l'accueil).
 */
export default defineComponent({
  name: 'AtelierEmptyState',
  props: {
    readOnly: { type: Boolean, default: false },
  },
  emits: ['added'],
  setup(_props, { emit }) {
    const { t } = useI18n();
    const chronicleActions = useChronicleActions();
    const editing = useProtocolEditing({ notifySuccess: false });
    /** Première grande catégorie et sa première ligne ; `added` donne le nom du groupe (son titre sera mis en saisie). */
    const addGroup = async () => {
      const group = nextAvailableName(t('atelierUi.newGroupName'), editing.categoryGroupNames.value);
      // Annoncé avant l'écriture : l'état vide disparaît dès que la ligne existe.
      emit('added', group);
      await editing.addCategory({
        name: t('atelierUi.newRowName'),
        action: ProtocolItemActionEnum.Continuous,
        group,
        explicitEnd: editing.defaultExplicitEnd.value,
      });
    };
    return { t, chronicleActions, addGroup, exampleKey: 'parcours' };
  },
});
</script>

<style scoped lang="scss">
.atelier-empty__card {
  max-width: 520px;
  border: 1px solid var(--line);
  border-radius: 8px;
  background: var(--surface);
}

.atelier-empty__steps {
  padding-left: 1.2em;
  line-height: 1.6;
}
</style>
