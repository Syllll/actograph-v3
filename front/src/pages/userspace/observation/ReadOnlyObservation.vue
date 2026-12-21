<template>
  <q-dialog v-if="snapshot" :model-value="true" persistent class="actograph-dialog">
    <DDialogCard
      :title="snapshot.name"
      :cancel-label="$t('observationTabs.close')"
      :submit-label="$t('observationTabs.retry')"
      :submit-disable="observation.sharedState.loading"
      @cancel="observation.methods.closeObservation"
      @submit="retry"
    >
      <q-banner role="alert" class="bg-orange-1 text-dark q-mb-sm">
        {{ $t(hasLocks ? 'observationTabs.busy' : 'observationTabs.unsupported') }}
      </q-banner>
      <p>{{ $t('observationTabs.readOnly') }}</p>
      <p v-if="snapshot.description">{{ snapshot.description }}</p>
      <q-virtual-scroll :items="rows" style="max-height: 45vh">
        <template #default="{ item }">
          <q-item dense>
            <q-item-section>{{ item.name }}</q-item-section>
            <q-item-section side>{{ formatTime(item.dateTime) }}</q-item-section>
          </q-item>
        </template>
      </q-virtual-scroll>
    </DDialogCard>
  </q-dialog>
</template>

<script lang="ts">
import { computed, defineComponent } from 'vue';
import { DDialogCard } from '@lib-improba/components';
import { useObservation } from 'src/composables/use-observation';
import { CHRONOMETER_T0 } from '@utils/chronometer.constants';

export default defineComponent({
  components: { DDialogCard },
  setup() {
    const observation = useObservation();
    const snapshot = computed(() => observation.sharedState.readOnlyObservation);
    const rows = computed(() => [...(snapshot.value?.readings ?? [])]
      .sort((a, b) => +new Date(a.dateTime) - +new Date(b.dateTime)
        || (a.sortOrder ?? 0) - (b.sortOrder ?? 0)));
    const formatTime = (time: string) => snapshot.value?.mode === 'chronometer'
      ? observation.timerMethods.formatDuration((+new Date(time) - +CHRONOMETER_T0) / 1000)
      : new Date(time).toLocaleString();
    const retry = () => {
      if (snapshot.value) return observation.methods.loadObservation(snapshot.value.id);
    };
    return { observation, snapshot, hasLocks: !!navigator.locks, rows, formatTime, retry };
  },
});
</script>
