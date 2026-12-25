/**
 * Mention « Accès étudiant » en travers du graphe, avec l'apparence de celle de
 * l'application (`front/src/components/student-watermark`).
 */
const TEXT = 'ACCÈS ÉTUDIANT';
const ANGLE = 24;
const SPACING = 0.08;

export function addStudentWatermark(
  svg: string,
  { x, y, width, height }: Record<'x' | 'y' | 'width' | 'height', number>,
  /** Largeur d'un texte en gras à 1 px. */
  measure: (text: string) => number,
): string {
  const length = measure(TEXT) + SPACING * TEXT.length;
  const radians = (ANGLE * Math.PI) / 180;
  // 70 % de la largeur du graphe, moins si la mention penchée en débordait.
  const size = Math.min(
    (0.7 * width) / length,
    (0.9 * height) / (length * Math.sin(radians) + Math.cos(radians)),
  );
  const cx = x + width / 2;
  const cy = y + height / 2;
  const mark = `<text x="${cx}" y="${
    cy + size * 0.35
  }" transform="rotate(-${ANGLE} ${cx} ${cy})" text-anchor="middle" font-family="Arimo, Arial, sans-serif" font-size="${size}" font-weight="700" letter-spacing="${
    size * SPACING
  }" fill="#000000" fill-opacity="0.14">${TEXT}</text>`;
  const end = svg.lastIndexOf('</svg>');
  // Mieux vaut pas d'image qu'une image sans la mention.
  if (end < 0) throw new Error('Student watermark: not an SVG document');
  return svg.slice(0, end) + mark + svg.slice(end);
}
