/**
 * Mention « Accès étudiant » en travers du tracé, avec l'apparence de celle de
 * l'application (`front/src/components/student-watermark`).
 */
const TEXT = 'ACCÈS ÉTUDIANT';
const MAX_ANGLE = 24;
const SPACING = 0.08;

export function addStudentWatermark(
  svg: string,
  { x, y, width, height }: Record<'x' | 'y' | 'width' | 'height', number>,
  /** Largeur d'un texte en gras à 1 px. */
  measure: (text: string) => number,
): string {
  const length = measure(TEXT) + SPACING * TEXT.length;
  // Couchée le long d'un tracé plat (deux lignes) : penchée à 24°, elle devrait
  // y être minuscule.
  const angle = Math.min(
    MAX_ANGLE,
    (Math.atan2(height, width) * 180) / Math.PI,
  );
  const radians = (angle * Math.PI) / 180;
  // 70 % de la largeur du tracé, moins si la mention penchée en débordait.
  const size = Math.min(
    (0.7 * width) / length,
    (0.9 * height) / (length * Math.sin(radians) + Math.cos(radians)),
  );
  const end = svg.lastIndexOf('</svg>');
  // Mieux vaut pas d'image qu'une image sans la mention.
  if (end < 0 || !(size > 0)) throw new Error('Student watermark: no room');
  const cx = x + width / 2;
  const cy = y + height / 2;
  const mark = `<text x="${cx}" y="${
    cy + size * 0.35
  }" transform="rotate(${-angle} ${cx} ${cy})" text-anchor="middle" font-family="Arimo, Arial, sans-serif" font-size="${size}" font-weight="700" letter-spacing="${
    size * SPACING
  }" fill="#000000" fill-opacity="0.14">${TEXT}</text>`;
  return svg.slice(0, end) + mark + svg.slice(end);
}
