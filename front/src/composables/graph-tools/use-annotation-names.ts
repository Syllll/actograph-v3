/**
 * Icône et nom des formes et des couleurs d'annotation. Le nom est celui que
 * l'utilisateur a donné dans la chronique, à défaut celui de l'interface.
 */
import { useI18n } from 'vue-i18n';
import {
  ANNOTATION_PAINTS,
  readAnnotations,
  type AnnotationColor,
  type AnnotationShape,
} from '@actograph/core';
import { useObservation } from 'src/composables/use-observation';

export const ANNOTATION_SHAPE_ICONS: Record<AnnotationShape, string> = {
  frame: 'mdi-card-text-outline',
  speech: 'mdi-message-text-outline',
  cloud: 'mdi-cloud-outline',
  burst: 'mdi-decagram-outline',
  text: 'mdi-format-text',
  band: 'mdi-select-drag',
  arrow: 'mdi-arrow-right-bold-outline',
  span: 'mdi-arrow-left-right',
};

/** Pastille d'une couleur, lisible sur les deux thèmes. */
export const annotationSwatch = (color: AnnotationColor): Record<string, string> => ({
  background: ANNOTATION_PAINTS[color].fill,
  color: ANNOTATION_PAINTS[color].ink,
  borderColor: ANNOTATION_PAINTS[color].border,
});

export function useAnnotationNames() {
  const { t } = useI18n();
  const observation = useObservation();
  const legend = () => readAnnotations(observation.sharedState.currentObservation?.meta).legend;

  const defaultShapeName = (shape: AnnotationShape): string => t(`graphAnnotations.shapes.${shape}`);
  const defaultColorName = (color: AnnotationColor): string => t(`graphAnnotations.colors.${color}`);
  return {
    defaultShapeName,
    defaultColorName,
    shapeName: (shape: AnnotationShape): string => legend().shapes[shape] ?? defaultShapeName(shape),
    colorName: (color: AnnotationColor): string => legend().colors[color] ?? defaultColorName(color),
  };
}
