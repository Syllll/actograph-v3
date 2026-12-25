/**
 * Place des lignes de la colonne de l'Atelier.
 *
 * Le graphe se réduit pour tenir en hauteur : avec beaucoup de lignes, ses
 * bandeaux sont plus serrés que le texte de la colonne. Les positions viennent
 * donc du graphe, et la hauteur du texte s'y adapte : rien ne se superpose.
 */

/** Hauteurs habituelles (px), quand la place ne manque pas. */
export const ROW_HEIGHT = 28;
export const TITLE_HEIGHT = 26;

/** Section de la colonne : lignes sans grande catégorie, ou une grande catégorie et son titre. */
export interface ColumnSection {
  /** Milieu de chaque ligne, de haut en bas. */
  rowCenters: readonly number[];
  hasTitle: boolean;
}

export interface PlacedLines {
  /** Milieu du titre de chaque section, `null` sans titre ou sans ligne. */
  titleCenters: (number | null)[];
  rowHeight: number;
  titleHeight: number;
}

/**
 * Un titre se pose contre la première ligne de sa grande catégorie, à qui il
 * appartient, sans dépasser le milieu de l'écart avec la ligne du dessus. Si
 * deux voisines n'ont pas la place, toutes les lignes rétrécissent ensemble.
 */
export function placeLines(sections: readonly ColumnSection[]): PlacedLines {
  const lines: { center: number; height: number }[] = [];
  const titleCenters = sections.map(({ rowCenters, hasTitle }) => {
    if (rowCenters.length === 0) return null;
    let title: number | null = null;
    if (hasTitle) {
      const first = rowCenters[0];
      const above = lines[lines.length - 1]?.center;
      const against = first - (ROW_HEIGHT + TITLE_HEIGHT) / 2 - 1;
      title = above === undefined ? against : Math.max(against, (above + first) / 2);
      lines.push({ center: title, height: TITLE_HEIGHT });
    }
    lines.push(...rowCenters.map((center) => ({ center, height: ROW_HEIGHT })));
    return title;
  });
  const scale = lines.slice(1).reduce((smallest, line, index) => {
    const above = lines[index];
    // Un pixel de marge : les positions sont arrondies.
    const room = line.center - above.center - 1;
    return room > 0 ? Math.min(smallest, room / ((above.height + line.height) / 2)) : smallest;
  }, 1);
  return {
    titleCenters,
    rowHeight: Math.floor(ROW_HEIGHT * scale),
    titleHeight: Math.floor(TITLE_HEIGHT * scale),
  };
}

/** Ligne posée dans la colonne, telle que le glisser la voit. */
export interface DropLine {
  kind: 'title' | 'row';
  /** Catégorie de la ligne ; pour un titre, la première de sa grande catégorie. */
  categoryId: string;
  center: number;
  height: number;
}

export interface DropPlace {
  line: DropLine;
  side: 'before' | 'after';
}

/**
 * Où tomberait une ligne lâchée à la hauteur `y` : sur un titre, en tête de sa
 * grande catégorie ; ailleurs, avant ou après la ligne la plus proche. Tout
 * point de la colonne a une réponse, les intervalles entre lignes compris.
 */
export function findDropPlace(lines: DropLine[], y: number): DropPlace | null {
  const title = lines.find((line) => line.kind === 'title' && Math.abs(y - line.center) <= line.height / 2);
  if (title) return { line: title, side: 'before' };
  const line = lines
    .filter(({ kind }) => kind === 'row')
    .reduce<DropLine | null>((nearest, row) =>
      (!nearest || Math.abs(y - row.center) < Math.abs(y - nearest.center) ? row : nearest), null);
  return line && { line, side: y < line.center ? 'before' : 'after' };
}
