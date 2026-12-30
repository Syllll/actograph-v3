<template>
  <q-dialog
    :model-value="modelValue"
    class="actograph-dialog"
    :aria-label="$t('projects.sameTimeDialog')"
    @before-show="start"
    @update:model-value="$emit('update:modelValue', $event)"
  >
    <DDialogCard
      :title="$t('projects.sameTimeDialog')"
      size="md"
      :cancel-label="$t(group ? 'projects.later' : 'compare.close')"
      @cancel="$emit('update:modelValue', false)"
    >
      <answer-done v-if="done" class="q-mb-md" :text="done.text" :busy="busy" @undo="undo" />
      <template v-if="group">
        <div v-if="total > 1" class="same-time__step">
          <b>{{ $t('projects.questionOf', { n: answered + index + 1, total }) }}</b>
          <q-btn
            v-if="groups.length > 1"
            flat
            no-caps
            :label="$t('projects.nextQuestion')"
            @click="index = (index + 1) % groups.length"
          />
        </div>
        <p class="same-time__note">{{ $t('projects.sameTimeIntro') }}</p>
        <same-time-question :key="group.ids.join()" :ids="group.ids" :answered="say" />
      </template>
      <p v-else-if="!done" class="same-time__note">{{ $t('projects.sameTimeNone') }}</p>
    </DDialogCard>
  </q-dialog>
</template>
<script lang="ts">
import { computed, defineComponent, ref, shallowRef } from 'vue';
import { projectDuplicateGroups } from '@actograph/core';
import { DDialogCard } from '@lib-improba/components/app/modals';
import { current, snapshot, useProjectData } from 'src/composables/use-projects/data';
import AnswerDone from './AnswerDone.vue';
import SameTimeQuestion, { type SameTimeDone } from './SameTimeQuestion.vue';

/** Chronicles observed at the same time: only the user knows what they are. */
export default defineComponent({
  components: { DDialogCard, AnswerDone, SameTimeQuestion },
  props: { modelValue: Boolean },
  emits: ['update:modelValue'],
  setup() {
    const { save, busy } = useProjectData();
    const groups = computed(() => projectDuplicateGroups(snapshot.value?.duplicates ?? []));
    const at = ref(0),
      answered = ref(0),
      last = shallowRef<SameTimeDone>();
    const index = computed({
      get: () => Math.min(at.value, Math.max(0, groups.value.length - 1)),
      set: (n) => (at.value = n),
    });
    const done = computed(() =>
      last.value?.revision === current.value?.revision ? last.value : undefined
    );
    return {
      busy,
      groups,
      index,
      answered,
      done,
      group: computed(() => groups.value[index.value]),
      total: computed(() => answered.value + groups.value.length),
      start() {
        at.value = answered.value = 0;
        last.value = undefined;
      },
      say(result: SameTimeDone) {
        last.value = result;
        if (result.settled) answered.value++;
      },
      async undo() {
        const taken = done.value;
        if (!taken || !(await save(taken.undo))) return;
        last.value = undefined;
        if (taken.settled) answered.value--;
      },
    };
  },
});
</script>
<style scoped>
.same-time__note {
  font-size: 0.8125rem;
  color: var(--text-muted);
}
.same-time__step {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  min-height: 40px;
}
</style>
