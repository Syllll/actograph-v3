<template>
  <input
    class="annotation-name-field"
    :value="draft"
    :placeholder="placeholder"
    :maxlength="maxLength"
    :readonly="readonly"
    :aria-label="label"
    data-testid="annotations-group-name"
    @input="edit(($event.target as HTMLInputElement).value)"
    @blur="save"
    @keydown.enter="($event.target as HTMLInputElement).blur()"
  />
</template>

<script lang="ts">
import { defineComponent, type PropType } from 'vue';
import { ANNOTATION_LEGEND_NAME_MAX_LENGTH } from '@actograph/core';
import { useSavedDraft } from 'src/composables/graph-tools/use-saved-draft';
import type { WriteOutcome } from 'src/composables/graph-tools/use-graph-annotations';

/** Nom donné par l'utilisateur à une forme ou à une couleur ; vide, le nom d'origine est montré. */
export default defineComponent({
  name: 'AnnotationNameField',
  props: {
    /** Champ parmi ceux de la chronique, pour retrouver une saisie pas enregistrée. */
    field: { type: String, required: true },
    name: { type: String, required: true },
    placeholder: { type: String, required: true },
    label: { type: String, required: true },
    readonly: { type: Boolean, default: false },
    write: { type: Function as PropType<(name: string) => Promise<WriteOutcome>>, required: true },
  },
  setup(props) {
    const { draft, edit, save } = useSavedDraft(`name:${props.field}`, () => props.name, (name) => props.write(name));
    return { draft, edit, save, maxLength: ANNOTATION_LEGEND_NAME_MAX_LENGTH };
  },
});
</script>

<style scoped lang="scss">
.annotation-name-field {
  flex: 1 1 auto;
  min-width: 0;
  padding: 4px 6px;
  font-weight: 600;
  color: var(--text-strong);
  background: transparent;
  border: 1px solid var(--line);
  border-radius: 6px;

  &::placeholder {
    color: var(--text-strong);
    opacity: 0.8;
  }

  &:read-only {
    border-color: transparent;
  }
}
</style>
