<template>
  <div class="annotation-style-picker">
    <div v-if="labelled" class="annotation-style-picker__title" aria-hidden="true">
      {{ t('graphAnnotations.shapeLabel') }}<span>{{ names.shapeName(shape) }}</span>
    </div>
    <div class="annotation-style-picker__row" role="radiogroup" :aria-label="t('graphAnnotations.shapeLabel')">
      <button
        v-for="id in shapes"
        :key="id"
        type="button"
        role="radio"
        class="annotation-style-picker__shape"
        :class="{ 'annotation-style-picker--chosen': id === shape }"
        :aria-checked="id === shape ? 'true' : 'false'"
        :aria-label="names.shapeName(id)"
        :data-testid="`annotation-shape-${id}`"
        @click="$emit('change', { shape: id })"
      >
        <q-icon :name="icons[id]" size="20px" />
        <q-tooltip>{{ names.shapeName(id) }}</q-tooltip>
      </button>
    </div>
    <div v-if="labelled" class="annotation-style-picker__title" aria-hidden="true">
      {{ t('graphAnnotations.colorLabel') }}<span>{{ names.colorName(color) }}</span>
    </div>
    <div class="annotation-style-picker__row" role="radiogroup" :aria-label="t('graphAnnotations.colorLabel')">
      <button
        v-for="id in colors"
        :key="id"
        type="button"
        role="radio"
        class="annotation-style-picker__color"
        :class="{ 'annotation-style-picker--chosen': id === color }"
        :style="swatch(id)"
        :aria-checked="id === color ? 'true' : 'false'"
        :aria-label="names.colorName(id)"
        :data-testid="`annotation-color-${id}`"
        @click="$emit('change', { color: id })"
      >
        <q-icon v-if="id === color" name="mdi-check-bold" size="14px" />
        <q-tooltip>{{ names.colorName(id) }}</q-tooltip>
      </button>
    </div>
  </div>
</template>

<script lang="ts">
import { computed, defineComponent, type PropType } from 'vue';
import { useI18n } from 'vue-i18n';
import {
  ANNOTATION_COLORS,
  ANNOTATION_SHAPES,
  type AnnotationColor,
  type AnnotationKind,
  type AnnotationShape,
} from '@actograph/core';
import { trackOpenEditor } from 'src/utils/open-editors';
import {
  ANNOTATION_SHAPE_ICONS,
  annotationSwatch,
  useAnnotationNames,
} from 'src/composables/graph-tools/use-annotation-names';

/** Choix de la forme et de la couleur d'une annotation. `change` ne rend que ce qui est choisi. */
export default defineComponent({
  name: 'AnnotationStylePicker',
  props: {
    /** Écrit au-dessus de chaque rangée ce qu'elle règle et le choix en cours. */
    labelled: { type: Boolean, default: false },
    kind: { type: String as PropType<AnnotationKind>, required: true },
    shape: { type: String as PropType<AnnotationShape>, required: true },
    color: { type: String as PropType<AnnotationColor>, required: true },
  },
  emits: ['change'],
  setup(props) {
    const { t } = useI18n();
    // Montré seulement dans un menu ou un éditeur ouvert.
    trackOpenEditor(() => true);
    return {
      t,
      names: useAnnotationNames(),
      shapes: computed<readonly AnnotationShape[]>(() => ANNOTATION_SHAPES[props.kind]),
      colors: ANNOTATION_COLORS,
      icons: ANNOTATION_SHAPE_ICONS,
      swatch: annotationSwatch,
    };
  },
});
</script>

<style scoped lang="scss">
.annotation-style-picker {
  display: flex;
  flex-direction: column;
  gap: 10px;
}

.annotation-style-picker__title {
  margin-bottom: -4px;
  font-size: 13px;
  font-weight: 600;

  span {
    margin-left: 8px;
    font-weight: 400;
    color: var(--text-muted);
  }
}

.annotation-style-picker__row {
  display: flex;
  flex-wrap: wrap;
  gap: 6px;
}

.annotation-style-picker__shape,
.annotation-style-picker__color {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  padding: 0;
  cursor: pointer;
}

.annotation-style-picker__shape {
  width: 40px;
  height: 34px;
  color: var(--text-strong);
  background: var(--tint);
  border: 1px solid var(--line);
  border-radius: 7px;
}

.annotation-style-picker__color {
  width: 28px;
  height: 28px;
  border: 2px solid;
  border-radius: 50%;
}

.annotation-style-picker--chosen {
  outline: 2px solid var(--accent-text);
  outline-offset: 1px;
}

.annotation-style-picker__shape.annotation-style-picker--chosen {
  color: var(--accent-text);
}

@media (pointer: coarse) {
  .annotation-style-picker__shape {
    width: 46px;
    height: 44px;
  }

  .annotation-style-picker__color {
    width: 36px;
    height: 36px;
  }
}
</style>
