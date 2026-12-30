<template>
  <div class="same" role="group" :aria-label="$t('projects.sameTimeTitle')">
    <p>{{ $t('projects.sameTimeOne', { names: list }) }}</p>
    <q-btn
      v-for="key in answers"
      :key="key"
      outline
      no-caps
      align="left"
      color="accent"
      class="same__answer"
      :aria-expanded="key === 'separate' ? undefined : answer === key"
      @click="
        key === 'separate'
          ? $emit('apart')
          : (answer = answer === key ? '' : key)
      "
      ><span>
        <b>{{ $t('projects.answer_' + key) }}</b>
        <span class="same__hint">{{ $t('projects.answerHint_' + key) }}</span>
      </span></q-btn
    >
    <div v-if="answer" class="same__detail" role="group" :aria-label="detail">
      <b>{{ detail }}</b>
      <q-btn
        v-for="o in pair"
        :key="o.id"
        outline
        no-caps
        align="left"
        color="accent"
        class="same__answer"
        :label="
          answer === 'copy'
            ? $t('projects.removeOne', { name: o.name })
            : o.name
        "
        @click="$emit(answer === 'copy' ? 'remove' : 'count', o.id)"
      />
    </div>
  </div>
</template>
<script lang="ts">
import { computed, defineComponent, ref, type PropType } from 'vue';
import { useI18n } from 'vue-i18n';
import type { ProjectCandidate } from '@actograph/core';
import { useProjectFormat } from 'src/composables/use-projects/format';
import { SAME_TIME_ANSWERS, type SameTimeAnswer } from '../same-time';

/** Two chronicles of the same period: only the user knows what they are. */
export default defineComponent({
  props: {
    pair: { type: Array as PropType<ProjectCandidate[]>, required: true },
  },
  emits: ['apart', 'count', 'remove'],
  setup(props) {
    const { t } = useI18n(),
      { quotedList } = useProjectFormat();
    const answer = ref<SameTimeAnswer | ''>('');
    return {
      answers: SAME_TIME_ANSWERS,
      answer,
      list: computed(() => quotedList(props.pair.map((o) => o.name))),
      detail: computed(() =>
        t(answer.value === 'copy' ? 'compare.whichCopy' : 'compare.whichCounts')
      ),
    };
  },
});
</script>
<style lang="scss" scoped>
.same,
.same__detail {
  display: flex;
  flex-direction: column;
  align-items: stretch;
  gap: 6px;
  p {
    margin: 0;
  }
}
.same {
  padding: 10px;
  border-radius: 0 0 8px 8px;
  background: var(--notice-bg);
  color: var(--notice-text);
  font-size: 0.8125rem;
  overflow-wrap: anywhere;
}
.same__detail {
  margin-left: 12px;
}
.same__hint {
  display: block;
  color: var(--text-muted);
}
.same__answer {
  min-height: 40px;
  padding: 4px 10px;
  background: var(--surface);
  font-size: 0.8125rem;
  :deep(.q-btn__content) {
    text-align: left;
  }
}
</style>
