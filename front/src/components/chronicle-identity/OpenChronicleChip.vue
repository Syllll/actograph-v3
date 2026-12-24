<template>
  <chronicle-type-chip size="md" clickable class="q-ma-none" />
</template>

<script lang="ts">
/**
 * Puce d'identité de la chronique ouverte, pour un écran qui ne doit rien
 * savoir de son type (l'Atelier, voir sa garde) : comme
 * `FullInterfaceButton`, la brique lit tout elle-même et ne reçoit aucune
 * prop de la page.
 */
import { defineComponent } from 'vue';
import ChronicleTypeChip from 'src/components/chronicle-type/ChronicleTypeChip.vue';

export default defineComponent({
  name: 'OpenChronicleChip',
  components: { ChronicleTypeChip },
});
</script>
