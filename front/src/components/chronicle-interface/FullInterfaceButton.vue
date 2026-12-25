<template>
  <q-btn
    flat
    no-caps
    :icon="icon ?? 'mdi-view-dashboard-outline'"
    :label="label ?? $t('atelierUi.fullInterface')"
    :aria-label="label ?? $t('atelierUi.fullInterface')"
    data-test="full-interface"
    @click="switchToFull"
  >
    <q-tooltip v-if="!noTooltip">{{ $t('atelierUi.fullInterfaceTooltip') }}</q-tooltip>
  </q-btn>
</template>

<script lang="ts">
import { defineComponent } from 'vue';
import { useChronicleInterface } from 'src/composables/use-chronicle-interface';

/**
 * Bascule vers l'interface complète, sans changer le type de la chronique, et
 * ouvre la page `target` (par défaut, voir `setChronicleInterface`).
 */
export default defineComponent({
  name: 'FullInterfaceButton',
  props: {
    target: { type: String, default: undefined },
    /** Libellé et icône du bouton ; par défaut « Interface complète ». */
    label: { type: String, default: undefined },
    icon: { type: String, default: undefined },
    /** Sans info-bulle (quand le libellé dit déjà où mène le bouton). */
    noTooltip: { type: Boolean, default: false },
  },
  setup(props) {
    const chronicleInterface = useChronicleInterface();
    const switchToFull = () => chronicleInterface.setChronicleInterface('full', props.target);
    return { switchToFull };
  },
});
</script>
