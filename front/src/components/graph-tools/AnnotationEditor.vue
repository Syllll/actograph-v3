<!--
  Éditeur d'une annotation, ouvert par `Dialog.create` près du point touché
  (en bas d'écran si la fenêtre est étroite). Toute fermeture valide la saisie :
  le résultat `AnnotationEditorResult` part avec `ok`.
-->
<template>
  <q-dialog
    ref="dialogRef"
    :position="$q.screen.lt.sm ? 'bottom' : 'standard'"
    transition-show="fade"
    transition-hide="fade"
    @show="focusText"
    @before-hide="submit"
    @hide="onDialogHide"
  >
    <q-card
      class="annotation-editor"
      :class="{ 'annotation-editor--bottom': $q.screen.lt.sm }"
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
          counter
          :maxlength="maxLength"
          :label="$t('graphAnnotations.textLabel')"
          :placeholder="$t(kind === 'zone' ? 'graphAnnotations.textPlaceholderZone' : 'graphAnnotations.textPlaceholderNote')"
          input-style="max-height: 30vh"
          data-testid="annotation-text"
          @keydown.ctrl.enter.prevent="close"
          @keydown.meta.enter.prevent="close"
        />
        <template v-if="kind === 'note'">
          <div class="text-caption q-mt-sm">{{ $t('graphAnnotations.showLabel') }}</div>
          <div class="row q-gutter-sm">
            <q-radio
              v-model="draft.show"
              val="always"
              dense
              :label="$t('graphAnnotations.showAlways')"
              data-testid="annotation-show-always"
            />
            <q-radio
              v-model="draft.show"
              val="hover"
              dense
              :label="$t('graphAnnotations.showHover')"
              data-testid="annotation-show-hover"
            />
          </div>
          <div v-if="draft.show === 'hover'" class="text-caption text-grey-7 q-mt-xs">
            {{ $t('graphAnnotations.showHoverHint') }}
          </div>
        </template>
      </q-card-section>
      <q-card-actions align="between">
        <q-btn
          flat
          no-caps
          color="negative"
          icon="mdi-delete-outline"
          :label="$t('graphAnnotations.delete')"
          data-testid="annotation-delete"
          @click="remove"
        />
        <q-btn
          flat
          no-caps
          color="primary"
          :label="$t('graphAnnotations.close')"
          data-testid="annotation-close"
          @click="close"
        />
      </q-card-actions>
    </q-card>
  </q-dialog>
</template>

<script lang="ts">
import { computed, defineComponent, reactive, ref, type PropType } from 'vue';
import { useDialogPluginComponent, useQuasar, type QInput } from 'quasar';
import {
  ANNOTATION_TEXT_MAX_LENGTH,
  type AnnotationKind,
  type AnnotationShow,
} from '@actograph/core';

export interface AnnotationEditorResult {
  text: string;
  show: AnnotationShow;
  deleted: boolean;
}

const CARD_WIDTH = 340;
/** Hauteur supposée de la carte, pour qu'elle reste dans la fenêtre. */
const CARD_HEIGHT = 330;
const MARGIN = 12;

export default defineComponent({
  name: 'AnnotationEditor',
  props: {
    kind: { type: String as PropType<AnnotationKind>, required: true },
    text: { type: String, default: '' },
    /** Pas `show` : le plugin de dialogue pose une méthode de ce nom. */
    display: { type: String as PropType<AnnotationShow>, default: 'always' },
    /** Point touché, en coordonnées de la fenêtre. */
    client: { type: Object as PropType<{ x: number; y: number }>, required: true },
  },
  emits: [...useDialogPluginComponent.emits],
  setup(props, { emit }) {
    const $q = useQuasar();
    const { dialogRef, onDialogHide } = useDialogPluginComponent();
    const textRef = ref<QInput | null>(null);
    const draft = reactive({ text: props.text, show: props.display });
    let deleted = false;
    let submitted = false;

    const cardStyle = computed(() => {
      if ($q.screen.lt.sm) return {};
      const clamp = (value: number, max: number) => Math.max(MARGIN, Math.min(value, max));
      return {
        left: `${clamp(props.client.x + MARGIN, window.innerWidth - CARD_WIDTH - MARGIN)}px`,
        top: `${clamp(props.client.y + MARGIN, window.innerHeight - CARD_HEIGHT - MARGIN)}px`,
      };
    });

    /** Appelé à toute fermeture : bouton, Échap, clic à côté. */
    const submit = () => {
      if (submitted) return;
      submitted = true;
      const result: AnnotationEditorResult = { text: draft.text ?? '', show: draft.show, deleted };
      emit('ok', result);
    };
    const close = () => dialogRef.value?.hide();
    const remove = () => {
      deleted = true;
      close();
    };
    const focusText = () => textRef.value?.focus();

    return {
      dialogRef,
      onDialogHide,
      textRef,
      draft,
      cardStyle,
      submit,
      close,
      remove,
      focusText,
      maxLength: ANNOTATION_TEXT_MAX_LENGTH,
    };
  },
});
</script>

<style scoped lang="scss">
.annotation-editor {
  position: fixed;
  width: 340px;
  max-width: calc(100vw - 24px);
}

.annotation-editor--bottom {
  position: static;
  width: 100%;
  max-width: 100vw;
}
</style>
