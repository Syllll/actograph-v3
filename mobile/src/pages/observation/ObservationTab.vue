<template>
  <DPage v-if="consultOnlyReason" :padding="true">
    <div class="consult-only column items-center text-center q-pa-lg">
      <q-icon name="mdi-eye-outline" size="64px" class="text-control" />
      <h2 class="text-h6 q-mt-md q-mb-sm">Chronique en consultation</h2>
      <p class="text-body1 text-muted">{{ explanation }}</p>
      <p class="text-body2 text-muted q-mb-lg">
        Pour observer avec le même protocole, commencez une nouvelle observation.
      </p>

      <q-btn
        color="accent-strong"
        icon="mdi-plus"
        label="Nouvelle observation"
        class="full-width q-mb-md"
        unelevated
        @click="startNewObservation()"
      />
      <q-btn
        flat
        icon="mdi-table"
        label="Voir les relevés"
        class="full-width"
        :to="{ name: 'readings' }"
      />
      <q-btn
        v-if="hasReadings"
        flat
        icon="mdi-chart-line"
        label="Voir le graphe"
        class="full-width"
        :to="{ name: 'graph' }"
      />
    </div>
  </DPage>
  <ObservationPage v-else />
</template>

<script lang="ts">
/**
 * Onglet Observer : l'écran d'enregistrement, ou une explication pour une
 * chronique que le téléphone montre sans pouvoir l'enregistrer.
 */
import { computed, defineComponent } from 'vue';
import { useChronicle, useObservationLaunch } from '@composables';
import { DPage } from '@components';
import { getConsultOnlyReason } from '@utils/chronicle-recording';
import ObservationPage from './Index.vue';

const EXPLANATIONS = {
  manual: 'Ses relevés ont été saisis à la main sur ordinateur, avec leurs propres dates.',
  video: 'Ses relevés suivent une vidéo, qui se lit seulement sur ordinateur.',
} as const;

export default defineComponent({
  name: 'ObservationTab',
  components: { DPage, ObservationPage },
  setup() {
    const chronicle = useChronicle();
    const { startNewObservation } = useObservationLaunch();

    const consultOnlyReason = computed(() => {
      const current = chronicle.sharedState.currentChronicle;
      return current ? getConsultOnlyReason(current) : null;
    });
    const explanation = computed(() =>
      consultOnlyReason.value ? EXPLANATIONS[consultOnlyReason.value] : ''
    );

    return {
      consultOnlyReason,
      explanation,
      hasReadings: chronicle.hasReadings,
      startNewObservation,
    };
  },
});
</script>

<style scoped lang="scss">
.consult-only {
  max-width: 420px;
  margin: 0 auto;
}
</style>
