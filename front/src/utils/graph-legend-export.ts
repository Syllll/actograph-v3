import { createSvgDocument, escapeXml, type SvgDocument } from '@actograph/graph';

export interface GraphLegendRow {
  label: string;
  color: string;
  isCategory?: boolean;
  /** Pastille : carré (défaut) ou trait vertical (catégorie en mode trait vertical). */
  swatch?: 'square' | 'verticalLine';
}

/** Largeur de la pastille d'un trait vertical (px). */
export const LEGEND_LINE_SWATCH_WIDTH = 3;

export const LEGEND_LAYOUT = { rowHeight: 28, padding: 18, swatch: 14, width: 900 };

export function buildLegendSvg(rows: readonly GraphLegendRow[]): SvgDocument {
  const { rowHeight, padding, swatch, width } = LEGEND_LAYOUT;
  const height = padding * 2 + rows.length * rowHeight;
  const body = rows.map((row, i) => {
    const y = padding + i * rowHeight;
    const x = row.isCategory ? padding : padding + 8 + swatch + 12;
    const lineX = padding + 8 + (swatch - LEGEND_LINE_SWATCH_WIDTH) / 2;
    const chip = row.isCategory ? ''
      : row.swatch === 'verticalLine'
        ? `<rect x="${lineX}" y="${y + 6}" width="${LEGEND_LINE_SWATCH_WIDTH}" height="${swatch}" fill="${escapeXml(row.color)}"/>`
        : `<rect x="${padding + 8}" y="${y + 6}" width="${swatch}" height="${swatch}" fill="${escapeXml(row.color)}" stroke="#111827"/>`;
    return chip + `<text x="${x}" y="${y + 18}" font-family="Arial" font-size="14" font-weight="${row.isCategory ? 'bold' : 'normal'}" fill="#111827" xml:space="preserve">${escapeXml(row.label)}</text>`;
  }).join('');
  return createSvgDocument(width, height,
    `<rect width="${width}" height="${height}" fill="none" stroke="#d1d5db"/>${body}`);
}
