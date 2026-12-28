<template>
  <q-input
    ref="fieldRef"
    :model-value="draft"
    type="textarea"
    borderless
    dense
    autogrow
    :readonly="readonly"
    :maxlength="maxLength"
    :aria-label="label"
    class="annotation-text-field"
    data-testid="annotations-item-text"
    @update:model-value="edit"
    @keydown.ctrl.enter.prevent="leave"
    @keydown.meta.enter.prevent="leave"
    @blur="save"
  />
</template>

<script lang="ts">
import { defineComponent, ref, type PropType } from 'vue';
import type { QInput } from 'quasar';
import { ANNOTATION_TEXT_MAX_LENGTH } from '@actograph/core';
import { useSavedDraft } from 'src/composables/graph-tools/use-saved-draft';
import type { WriteOutcome } from 'src/composables/graph-tools/use-graph-annotations';

/** Texte d'une annotation, modifié sur place et enregistré en quittant le champ. Vidé, il revient. */
export default defineComponent({
  name: 'AnnotationTextField',
  props: {
    id: { type: String, required: true },
    text: { type: String, required: true },
    label: { type: String, required: true },
    readonly: { type: Boolean, default: false },
    write: { type: Function as PropType<(text: string) => Promise<WriteOutcome>>, required: true },
  },
  setup(props) {
    const fieldRef = ref<QInput | null>(null);
    const { draft, edit, save } = useSavedDraft(
      `text:${props.id}`,
      () => props.text,
      // Effacer un texte n'est pas supprimer : la liste a un bouton pour cela.
      async (text) => (text.trim() ? props.write(text.trim()) : 'skipped'),
    );

    return { fieldRef, draft, edit, save, leave: () => fieldRef.value?.blur(), maxLength: ANNOTATION_TEXT_MAX_LENGTH };
  },
});
</script>

<style scoped lang="scss">
.annotation-text-field {
  margin: 2px -6px 0;

  :deep(.q-field__control) {
    min-height: 0;
    padding: 0 6px;
    border-radius: 6px;
  }

  :deep(.q-field__control:hover),
  :deep(.q-field--focused .q-field__control) {
    background: var(--tint);
  }

  :deep(textarea.q-field__native) {
    min-height: 0;
    padding: 3px 0;
    line-height: 1.4;
    color: var(--text-strong);
  }
}
</style>
