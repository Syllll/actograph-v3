<template>
  <div class="software-version text-body2" data-testid="software-version">
    <div class="row items-center software-version__line">
      <span>{{ $t('changelog.version', { version }) }}</span>
      <VersionHistoryLink />
    </div>
    <q-btn
      v-if="update.sharedState.version"
      flat
      dense
      no-caps
      align="left"
      icon="mdi-download"
      class="text-accent-strong"
      :label="$t('changelog.updateAvailable', { version: update.sharedState.version })"
      data-testid="available-update"
      @click="update.methods.reopen"
    />
  </div>
</template>

<script lang="ts">
import { defineComponent } from 'vue';
import { useAvailableUpdate } from 'src/composables/use-available-update';
import VersionHistoryLink from './VersionHistoryLink.vue';

/** Version utilisée, accès à l'historique et rappel d'une mise à jour remise à plus tard. */
export default defineComponent({
  name: 'SoftwareVersion',
  components: { VersionHistoryLink },
  setup: () => ({
    version: process.env.APP_VERSION ?? '',
    update: useAvailableUpdate(),
  }),
});
</script>

<style scoped lang="scss">
.software-version {
  padding-top: 8px;

  &__line {
    gap: 0 12px;
  }
}
</style>
