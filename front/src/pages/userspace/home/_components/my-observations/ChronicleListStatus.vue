<template>
  <div class="row items-center justify-center q-pa-sm text-neutral-high" style="gap: 8px">
    <div v-if="loading" role="status">
      <q-spinner class="q-mr-xs" />
      {{ $t('observationsList.loading') }}
    </div>
    <template v-else-if="failed">
      <span role="alert">{{ $t('observationsList.loadError') }}</span>
      <q-btn outline no-caps icon="refresh" :label="$t('observationsList.retry')" @click="$emit('retry')" />
    </template>
    <span v-else role="status">{{ $t(filtered ? 'observationsList.noResults' : 'observationsList.none') }}</span>
  </div>
</template>

<script lang="ts">
import { defineComponent } from 'vue';

export default defineComponent({
  name: 'ChronicleListStatus',
  props: { loading: Boolean, failed: Boolean, filtered: Boolean },
  emits: ['retry'],
});
</script>
