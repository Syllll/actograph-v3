<template>
  <DCard bg-color="background"
    ><DCardSection
      ><div v-if="title" class="text-h6 q-mb-sm">{{ title }}</div>
      <slot /></DCardSection
  ></DCard>
</template>
<script lang="ts">
import { defineComponent } from 'vue';
export default defineComponent({ props: { title: String } });
</script>
