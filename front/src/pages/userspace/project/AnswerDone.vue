<template>
  <p ref="line" class="answer-done" role="status">
    <q-icon name="mdi-check" size="18px" />
    <span class="col">{{ text }}</span>
    <q-btn
      flat
      dense
      no-caps
      class="q-px-sm"
      :label="$t('compare.undo')"
      :disable="busy"
      @click="$emit('undo')"
    />
  </p>
</template>
<script lang="ts">
import { defineComponent, nextTick, onMounted, ref, watch } from 'vue';

/** The last answer, which can be taken back. */
export default defineComponent({
  props: { text: { type: String, required: true }, busy: Boolean },
  emits: ['undo'],
  setup(props) {
    const line = ref<HTMLElement>();
    /** The question that was answered is often longer than the next one. */
    const show = async () => {
      await nextTick();
      line.value?.scrollIntoView({ block: 'nearest' });
    };
    onMounted(show);
    watch(() => props.text, show);
    return { line };
  },
});
</script>
<style lang="scss" scoped>
.answer-done {
  display: flex;
  align-items: center;
  gap: 6px;
  margin: 0;
  padding: 4px 4px 4px 10px;
  border-radius: 8px;
  background: var(--notice-bg);
  color: var(--notice-text);
  font-size: 0.875rem;
  overflow-wrap: anywhere;
  .q-btn {
    min-height: 40px;
  }
}
</style>
