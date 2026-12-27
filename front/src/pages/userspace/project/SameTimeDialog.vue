<template>
  <q-dialog
    :model-value="modelValue && !!groups.length"
    class="actograph-dialog"
    @update:model-value="$emit('update:modelValue', $event)"
  >
    <DDialogCard
      :title="$t('projects.sameTimeTitle')"
      size="md"
      :cancel-label="$t('projects.later')"
      @cancel="$emit('update:modelValue', false)"
    >
      <p class="same-time__note">{{ $t('projects.sameTimeIntro') }}</p>
      <same-time-question v-for="g in groups" :key="g.ids.join()" :ids="g.ids" :readings="g.readings" />
    </DDialogCard>
  </q-dialog>
</template>
<script lang="ts">
import { computed, defineComponent, watch } from 'vue';
import { projectDuplicateGroups } from '@actograph/core';
import { DDialogCard } from '@lib-improba/components/app/modals';
import { snapshot } from 'src/composables/use-projects/data';
import SameTimeQuestion from './SameTimeQuestion.vue';

/** Chronicles observed at the same time: only the user knows what they are. */
export default defineComponent({
  components: { DDialogCard, SameTimeQuestion },
  props: { modelValue: Boolean },
  emits: ['update:modelValue'],
  setup(props, { emit }) {
    const groups = computed(() => projectDuplicateGroups(snapshot.value?.duplicates ?? []));
    watch(groups, (list) => {
      if (props.modelValue && !list.length) emit('update:modelValue', false);
    });
    return { groups };
  },
});
</script>
<style scoped>
.same-time__note {
  font-size: 0.8125rem;
  color: var(--text-muted);
}
</style>
