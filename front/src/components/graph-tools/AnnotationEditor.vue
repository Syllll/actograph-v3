<!--
  Éditeur d'une annotation, ouvert par `Dialog.create` près du point touché
  (en bas d'écran si la fenêtre est étroite). Toute fermeture valide la saisie :
  le résultat `AnnotationEditorResult` part avec `ok`.
-->
<template>
  <q-dialog
    ref="dialogRef"
    :position="narrow ? 'bottom' : 'standard'"
    transition-show="fade"
    transition-hide="fade"
    @show="focusText"
    @before-hide="submit"
    @hide="onDialogHide"
  >
    <q-card
      class="annotation-editor"
      :class="{ 'annotation-editor--bottom': narrow }"
      :style="cardStyle"
      data-testid="annotation-editor"
    >
      <q-card-section class="q-pb-none text-subtitle1">
        {{ $t(kind === 'zone' ? 'graphAnnotations.editorTitleZone' : 'graphAnnotations.editorTitleNote') }}
      </q-card-section>
      <q-card-section class="q-pb-sm">
        <q-input
          ref="textRef"
          v-model="draft.text"
          type="textarea"
          outlined
          autogrow
          autofocus
          :counter="draft.text.length >= counterFrom"
          hide-bottom-space
          :maxlength="maxLength"
          :label="$t('graphAnnotations.textLabel')"
          :placeholder="$t(kind === 'zone' ? 'graphAnnotations.textPlaceholderZone' : 'graphAnnotations.textPlaceholderNote')"
          input-style="max-height: 30vh"
          data-testid="annotation-text"
          @keydown.ctrl.enter.prevent="close"
          @keydown.meta.enter.prevent="close"
        />
        <annotation-style-picker class="q-mt-md" labelled :kind="kind" :shape="draft.shape" :color="draft.color" @change="(style) => Object.assign(draft, style)" />
        <template v-if="kind === 'note'">
          <q-checkbox
            v-model="draft.show"
            true-value="hover"
            false-value="always"
            dense
            color="accent"
            class="q-mt-md"
            :label="$t('graphAnnotations.asPin')"
            aria-describedby="annotation-as-pin-hint"
            data-testid="annotation-as-pin"
          />
          <div id="annotation-as-pin-hint" class="annotation-editor__hint">{{ $t('graphAnnotations.asPinHint') }}</div>
        </template>
      </q-card-section>
      <q-card-actions align="between">
        <q-btn
          flat
          no-caps
          dense
          padding="xs sm"
          icon="mdi-delete-outline"
          :aria-label="$t('graphAnnotations.delete')"
          data-testid="annotation-delete"
          @click="remove"
        >
          <q-tooltip>{{ $t('graphAnnotations.delete') }}</q-tooltip>
        </q-btn>
        <q-btn
          v-if="posed"
          flat
          no-caps
          dense
          padding="xs sm"
          icon="mdi-eye-off-outline"
          :label="$t('graphAnnotations.hide')"
          data-testid="annotation-hide"
          @click="hide"
        >
          <q-tooltip>{{ $t('graphAnnotations.hideHint') }}</q-tooltip>
        </q-btn>
        <q-btn
          class="annotation-editor__validate"
          unelevated
          no-caps
          color="accent"
          text-color="white"
          :label="$t('graphAnnotations.validate')"
          data-testid="annotation-validate"
          @click="close"
        />
      </q-card-actions>
    </q-card>
  </q-dialog>
</template>

<script lang="ts">
import { computed, defineComponent, reactive, ref, watch, type PropType } from 'vue';
import { useDialogPluginComponent, useQuasar, type QInput } from 'quasar';
import {
  ANNOTATION_TEXT_MAX_LENGTH,
  type AnnotationColor,
  type AnnotationKind,
  type AnnotationShape,
  type AnnotationShow,
} from '@actograph/core';
import { anchoredPosition, NARROW_WINDOW_PX } from 'src/utils/anchored-position';
import AnnotationStylePicker from './AnnotationStylePicker.vue';

/** Saisie en cours, montrée sur le graphe avant d'être enregistrée. */
export interface AnnotationEditorDraft {
  text: string;
  shape: AnnotationShape;
  color: AnnotationColor;
}

export interface AnnotationEditorResult extends AnnotationEditorDraft {
  show: AnnotationShow;
  deleted: boolean;
  hidden: boolean;
}

const CARD_WIDTH = 360;
/** Hauteur supposée de la carte, pour qu'elle reste dans la fenêtre. */
const CARD_HEIGHT = 430;

export default defineComponent({
  name: 'AnnotationEditor',
  components: { AnnotationStylePicker },
  props: {
    kind: { type: String as PropType<AnnotationKind>, required: true },
    text: { type: String, default: '' },
    /** Pas `show` : le plugin de dialogue pose une méthode de ce nom. */
    display: { type: String as PropType<AnnotationShow>, default: 'always' },
    shape: { type: String as PropType<AnnotationShape>, required: true },
    color: { type: String as PropType<AnnotationColor>, required: true },
    /** Annotation déjà posée : elle peut être masquée. */
    posed: { type: Boolean, default: false },
    /** Point touché, en coordonnées de la fenêtre. */
    client: { type: Object as PropType<{ x: number; y: number }>, required: true },
  },
  emits: [...useDialogPluginComponent.emits, 'draft'],
  setup(props, { emit }) {
    const $q = useQuasar();
    const { dialogRef, onDialogHide } = useDialogPluginComponent();
    const textRef = ref<QInput | null>(null);
    const draft = reactive({ text: props.text, show: props.display, shape: props.shape, color: props.color });
    watch(() => ({ text: draft.text ?? '', shape: draft.shape, color: draft.color }), (value) => emit('draft', value));
    let deleted = false;
    let hidden = false;
    let submitted = false;

    const narrow = computed(() => $q.screen.width < NARROW_WINDOW_PX);
    const cardStyle = computed(() => {
      if (narrow.value) return {};
      const { left, top } = anchoredPosition(props.client, { width: CARD_WIDTH, height: CARD_HEIGHT }, $q.screen);
      return { left: `${left}px`, top: `${top}px` };
    });

    /** Appelé à toute fermeture : bouton, Échap, clic à côté. */
    const submit = () => {
      if (submitted) return;
      submitted = true;
      const result: AnnotationEditorResult = {
        text: draft.text ?? '', show: draft.show, shape: draft.shape, color: draft.color, deleted, hidden,
      };
      emit('ok', result);
    };
    const close = () => dialogRef.value?.hide();
    const remove = () => {
      deleted = true;
      close();
    };
    const hide = () => {
      hidden = true;
      close();
    };
    const focusText = () => textRef.value?.focus();

    return {
      dialogRef,
      onDialogHide,
      textRef,
      draft,
      narrow,
      cardStyle,
      submit,
      close,
      remove,
      hide,
      focusText,
      maxLength: ANNOTATION_TEXT_MAX_LENGTH,
      /** Le compteur ne se montre qu'à l'approche de la limite. */
      counterFrom: ANNOTATION_TEXT_MAX_LENGTH * 0.8,
    };
  },
});
</script>

<style scoped lang="scss">
.annotation-editor {
  position: fixed;
  width: 360px;
  max-width: calc(100vw - 24px);
}

/* À droite, même quand la fenêtre trop étroite l'envoie sur une seconde rangée. */
.annotation-editor .annotation-editor__validate {
  margin-left: auto;
}

.annotation-editor__hint {
  padding-left: 28px;
  font-size: 12px;
  color: var(--text-muted);
}

.annotation-editor--bottom {
  position: static;
  width: 100%;
  max-width: 100vw;
}
</style>
