import { buildLegendSvg, LEGEND_LAYOUT, type GraphLegendRow } from '../export/legend';
import type { SvgDocument } from '../utils/svg-document';
import type { FontMeasurer } from './font-measurer';

/** Assez pour que le cadre reste lisible, pas assez pour écraser le graphe. */
export const FITTED_LEGEND = { minWidth: 140, maxWidth: 480 };

/** Retrait des observables, pastille comprise : voir `buildLegendSvg`. */
const OBSERVABLE_INDENT = 8 + LEGEND_LAYOUT.swatch + 12;

/** Légende dont le cadre suit ses textes ; un nom trop long est coupé par « … ». */
export function buildFittedLegendSvg(
  rows: readonly GraphLegendRow[],
  measurer: FontMeasurer,
): SvgDocument {
  const { padding } = LEGEND_LAYOUT;
  const { minWidth, maxWidth } = FITTED_LEGEND;
  let widest = 0;
  const fitted = rows.map((row) => {
    const font = `${row.isCategory ? 'bold' : 'normal'} 14px Arial`;
    const indent = row.isCategory ? 0 : OBSERVABLE_INDENT;
    const measure = (text: string) => measurer.measure(text, font).width;
    const label = cutToWidth(row.label, maxWidth - padding * 2 - indent, measure);
    widest = Math.max(widest, indent + measure(label));
    return { ...row, label };
  });
  const width = Math.max(minWidth, Math.ceil(widest) + padding * 2);
  return buildLegendSvg(fitted, width);
}

function cutToWidth(text: string, max: number, measure: (text: string) => number): string {
  // Un nom peut faire des milliers de lettres : inutile de toutes les mesurer.
  const letters = [...text].slice(0, 400);
  if (letters.length === [...text].length && measure(text) <= max) return text;
  let low = 0;
  let high = letters.length;
  while (low < high) {
    const middle = Math.ceil((low + high) / 2);
    if (measure(`${letters.slice(0, middle).join('')}…`) <= max) low = middle;
    else high = middle - 1;
  }
  return `${letters.slice(0, low).join('').trimEnd()}…`;
}
