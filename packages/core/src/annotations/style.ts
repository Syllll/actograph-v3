/**
 * Forme et couleur d'une annotation. ActoGraph ne leur donne aucun sens : c'est
 * l'utilisateur qui les nomme, s'il le veut, dans la légende (`AnnotationsLegend`).
 */
import type { AnnotationKind } from './types';

/** Formes possibles de chaque sorte ; la première est celle par défaut. */
export const ANNOTATION_SHAPES = {
  /** À un instant : cadre avec flèche, bulle de parole, nuage, éclat, texte sans cadre. */
  note: ['frame', 'speech', 'cloud', 'burst', 'text'],
  /** Sur une durée : bande teintée, flèche épaisse, double flèche. */
  zone: ['band', 'arrow', 'span'],
} as const;
export type NoteShape = (typeof ANNOTATION_SHAPES)['note'][number];
export type ZoneShape = (typeof ANNOTATION_SHAPES)['zone'][number];
export type AnnotationShape = NoteShape | ZoneShape;

/** Couleurs possibles ; la première est celle par défaut. */
export const ANNOTATION_COLORS = [
  'yellow', 'orange', 'red', 'purple', 'blue', 'teal', 'green', 'grey',
] as const;
export type AnnotationColor = (typeof ANNOTATION_COLORS)[number];

/** Teintes d'une couleur : fond clair, contour, et trait ou texte coloré lisible sur ce fond. */
export interface AnnotationPaint {
  fill: string;
  border: string;
  ink: string;
}

export const ANNOTATION_PAINTS: Record<AnnotationColor, AnnotationPaint> = {
  yellow: { fill: '#FFF6D6', border: '#D9B44A', ink: '#A86A00' },
  orange: { fill: '#FFE8D6', border: '#F08A3C', ink: '#B04A00' },
  red: { fill: '#FDE3E3', border: '#E06666', ink: '#B3261E' },
  purple: { fill: '#EFE6FC', border: '#A07BD9', ink: '#6A3FB5' },
  blue: { fill: '#E0EDFD', border: '#5E9BE6', ink: '#1F5FAE' },
  teal: { fill: '#DAF3F1', border: '#3FA9A1', ink: '#0F6E68' },
  green: { fill: '#E3F4DF', border: '#6BB35A', ink: '#2F7A1F' },
  grey: { fill: '#EEF0F2', border: '#9AA3AE', ink: '#4A5461' },
};

export interface AnnotationStyle {
  shape: AnnotationShape;
  color: AnnotationColor;
}

/** Forme à dessiner : celle par défaut de la sorte si elle est absente ou inconnue. */
export function resolveAnnotationShape(kind: 'note', shape: unknown): NoteShape;
export function resolveAnnotationShape(kind: 'zone', shape: unknown): ZoneShape;
export function resolveAnnotationShape(kind: AnnotationKind, shape: unknown): AnnotationShape;
export function resolveAnnotationShape(kind: AnnotationKind, shape: unknown): AnnotationShape {
  const shapes: readonly AnnotationShape[] = ANNOTATION_SHAPES[kind];
  return shapes.find((known) => known === shape) ?? shapes[0]!;
}

export function resolveAnnotationColor(color: unknown): AnnotationColor {
  return ANNOTATION_COLORS.find((known) => known === color) ?? ANNOTATION_COLORS[0];
}

/** Forme et couleur à montrer. */
export function resolveAnnotationStyle(
  item: { kind: AnnotationKind; shape?: unknown; color?: unknown },
): AnnotationStyle {
  return {
    shape: resolveAnnotationShape(item.kind, item.shape),
    color: resolveAnnotationColor(item.color),
  };
}
