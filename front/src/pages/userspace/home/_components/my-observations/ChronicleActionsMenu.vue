<template>
  <q-btn
    flat round dense size="sm" icon="more_vert"
    :aria-label="$t('chronicleActions.menuLabel', { name: observation.name })"
    :loading="actions.deletingObservationIds.has(observation.id)"
    :disable="actions.deletingObservationIds.size > 0"
    @click.stop
    @keydown.enter.stop
    @keydown.space.stop
  >
    <q-menu @click.stop>
      <q-list dense>
        <q-item clickable v-close-popup data-testid="copy-chronicle" @click.stop="copy">
          <q-item-section avatar><q-icon name="mdi-content-duplicate" /></q-item-section>
          <q-item-section>{{ $t('chronicleActions.copyMenu') }}</q-item-section>
        </q-item>
        <q-item v-if="isOpenChronicle" clickable v-close-popup data-testid="change-type" @click.stop="requestChronicleTypeChange">
          <q-item-section avatar><q-icon name="mdi-swap-horizontal" /></q-item-section>
          <q-item-section>{{ $t('chronicleTypes.change') }}</q-item-section>
        </q-item>
        <q-item clickable v-close-popup @click.stop="actions.deleteObservation(observation)">
          <q-item-section avatar><q-icon name="delete_outline" color="negative" /></q-item-section>
          <q-item-section>{{ $t('chronicleActions.deleteMenu') }}</q-item-section>
        </q-item>
      </q-list>
    </q-menu>
  </q-btn>
</template>

<script lang="ts">
import { computed, defineComponent, PropType } from 'vue';
import type { IObservation } from '@services/observations/interface';
import { requestChronicleTypeChange } from 'src/chronicle-types/type-change-request';
import { useObservation } from 'src/composables/use-observation';
import { useChronicleActions } from 'src/composables/use-chronicle-actions';

export default defineComponent({
  name: 'ChronicleActionsMenu',
  props: {
    observation: { type: Object as PropType<Pick<IObservation, 'id' | 'name' | 'videoPath'>>, required: true },
  },
  emits: ['copied'],
  setup(props, { emit }) {
    const { sharedState } = useObservation();
    // La conversion porte sur la chronique ouverte, dont l'état est chargé.
    const isOpenChronicle = computed(() => sharedState.currentObservation?.id === props.observation.id);
    const actions = useChronicleActions();
    const copy = async () => {
      if (await actions.saveAsObservation(props.observation)) emit('copied');
    };
    return { actions, copy, isOpenChronicle, requestChronicleTypeChange };
  },
});
</script>
