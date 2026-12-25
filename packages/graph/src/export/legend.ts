/**
 * Légende exportée : lignes et image SVG. Partagé par l'écran d'analyse et le
 * rendu sans navigateur. Sans Pixi : à importer par ce chemin, pas par l'index.
 */
import {
  DisplayModeEnum,
  getEffectiveDisplayMode,
  isCategoryVisible,
  isStateEndObservable,
  resolveGraphColor,
  type IProtocol,
  type IProtocolItem,
} from '@actograph/core';
import { getObservableGraphPreferences } from '../utils/protocol.utils';
import { createSvgDocument, escapeXml, type SvgDocument } from '../utils/svg-document';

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

/** Lignes de la légende : vide si le protocole n'a rien à montrer. */
export function buildLegendRows(protocol: IProtocol | null | undefined): GraphLegendRow[] {
  const items = (protocol as { _items?: IProtocolItem[] } | null | undefined)?._items;
  if (!protocol || !Array.isArray(items)) return [];

  const rows: GraphLegendRow[] = [];
  for (const category of items) {
    if (String(category?.type ?? '').toLowerCase() !== 'category') continue;
    if (!isCategoryVisible(category)) continue;
    const categoryColor = resolveGraphColor(category?.graphPreferences);
    const swatch = getEffectiveDisplayMode(category) === DisplayModeEnum.VerticalLine
      ? 'verticalLine' as const
      : undefined;
    // Le nom de la catégorie est une donnée utilisateur, pas un texte à traduire.
    rows.push({ label: category.name, color: categoryColor, isCategory: true });
    for (const observable of category.children || []) {
      if (String(observable?.type ?? '').toLowerCase() !== 'observable') continue;
      // L'observable réservé de fin d'état n'est jamais dessiné.
      if (isStateEndObservable(observable)) continue;
      rows.push({
        label: `  ${observable.name}`,
        color: resolveGraphColor(
          getObservableGraphPreferences(observable.id, protocol),
          categoryColor,
        ),
        ...(swatch ? { swatch } : {}),
      });
    }
  }
  return rows;
}

/** `width` : seul le rendu sans navigateur en donne une autre que celle de l'interface. */
export function buildLegendSvg(
  rows: readonly GraphLegendRow[],
  width: number = LEGEND_LAYOUT.width,
): SvgDocument {
  const { rowHeight, padding, swatch } = LEGEND_LAYOUT;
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
