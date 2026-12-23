<template>
  <DPage>
    <div class="atelier-workspace fit column no-wrap">
      <div class="atelier-header row items-center no-wrap q-px-md q-py-sm">
        <div class="text-h6 col ellipsis" data-test="atelier-chronicle-name">
          {{ chronicleName }}
        </div>
        <q-btn
          flat
          no-caps
          icon="mdi-chart-box"
          :label="$t('atelierUi.statistics')"
          :to="{ name: 'user_statistics' }"
          data-test="atelier-statistics"
        />
        <full-interface-button />
      </div>
      <!-- Emplacement de l'écran Atelier (lot suivant). -->
      <div class="atelier-body col" data-test="atelier-body" />
    </div>
  </DPage>
</template>

<script lang="ts">
import { computed, defineComponent } from 'vue';
import { useObservation } from 'src/composables/use-observation';
import FullInterfaceButton from 'src/components/chronicle-interface/FullInterfaceButton.vue';

/** Atelier : écran pensé pour les parcours (provisoire, bandeau seulement). */
export default defineComponent({
  name: 'AtelierPage',
  components: { FullInterfaceButton },
  setup() {
    const observation = useObservation();
    const chronicleName = computed(() => observation.sharedState.currentObservation?.name ?? '');
    return { chronicleName };
  },
});
</script>

<style lang="scss" scoped>
.atelier-header {
  border-bottom: 1px solid rgba(0, 0, 0, 0.08);
}
</style>
