<template>
  <span class="redirect-host">
    <span v-if="parts.prefix" class="redirect-host__prefix">{{ parts.prefix }}</span>
    <strong class="redirect-host__domain">{{ parts.domain }}</strong>
    <small v-if="parts.international" class="redirect-host__note" data-testid="redirect-international">
      {{ $t('mcp.connect.international') }}
    </small>
  </span>
</template>

<script lang="ts">
import { computed, defineComponent } from 'vue';
import { describeRedirectHost } from 'src/utils/redirect-host';

/** Hôte qui reçoit l'accès, son domaine enregistré mis en avant. */
export default defineComponent({
  name: 'McpRedirectHost',
  props: { host: { type: String, required: true } },
  setup: (props) => ({ parts: computed(() => describeRedirectHost(props.host)) }),
});
</script>

<style lang="scss" scoped>
.redirect-host {
  overflow-wrap: anywhere;

  &__prefix {
    font-weight: 400;
    opacity: 0.65;
  }

  // Passe à la ligne d'un bloc plutôt que d'être coupé en deux.
  &__domain {
    display: inline-block;
    max-width: 100%;
    font-weight: 700;
  }

  &__note {
    display: block;
    margin-top: 2px;
    font-size: 0.8125rem;
    font-weight: 400;
    line-height: 1.4;
  }
}
</style>
