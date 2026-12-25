<template>
  <DChip class="full-height">
    <div class="full-width text-center">
      <strong>{{ $t('licenseUi.accessProfessional') }}</strong>
    </div>
  </DChip>
</template>

<script lang="ts">
import { defineComponent, computed, reactive } from 'vue';
import { useQuasar } from 'quasar';
import { useRouter } from 'vue-router';

export default defineComponent({
  setup(props) {
    const quasar = useQuasar();
    const router = useRouter();

    const stateless = {
      quasar,
    };

    const computedState = reactive({
      enable: computed(() => {
        // const currentRoleStr = currentRole();
        return true;
      }),
    });

    const methods = {};

    return {
      stateless,
      computedState,
      methods,
      screen: quasar.screen,
    };
  },
});
</script>

<style lang="scss" scoped>
.q-chip {
  // Une information, pas une action : contour discret.
  color: var(--text-muted);
  font-weight: 500;
  background: transparent;
  border: 1px solid currentColor;
  padding-top: 0;
  padding-bottom: 0;
  min-height: 1.6em;

  strong {
    font-weight: inherit;
  }
}
</style>
