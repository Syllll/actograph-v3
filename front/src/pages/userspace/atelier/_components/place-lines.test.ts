import { ROW_HEIGHT, TITLE_HEIGHT, findDropPlace, placeLines, type ColumnSection, type DropLine } from './place-lines';

/** Boîtes telles que la colonne les pose, de haut en bas. */
function boxes(sections: ColumnSection[]) {
  const { titleCenters, rowHeight, titleHeight } = placeLines(sections);
  const box = (center: number, height: number) => {
    const top = Math.round(center - height / 2);
    return { top, bottom: top + height };
  };
  return sections.flatMap((section, index) => {
    const title = titleCenters[index];
    return [
      ...(title === null ? [] : [box(title, titleHeight)]),
      ...section.rowCenters.map((center) => box(center, rowHeight)),
    ];
  });
}

const overlaps = (sections: ColumnSection[]) =>
  boxes(sections).filter((box, index, all) => index > 0 && box.top < all[index - 1].bottom);

describe('placeLines', () => {
  it('place large : titre contre sa première ligne, hauteurs habituelles', () => {
    expect(placeLines([{ rowCenters: [100, 140], hasTitle: true }]))
      .toEqual({ titleCenters: [72], rowHeight: ROW_HEIGHT, titleHeight: TITLE_HEIGHT });
    expect([ROW_HEIGHT, TITLE_HEIGHT]).toEqual([28, 26]);
  });

  it('section sans titre suivie d’une grande catégorie : le titre reste chez la sienne', () => {
    const wide: ColumnSection[] = [{ rowCenters: [50, 90], hasTitle: false }, { rowCenters: [170], hasTitle: true }];
    expect(placeLines(wide).titleCenters).toEqual([null, 142]);

    const tight: ColumnSection[] = [{ rowCenters: [50], hasTitle: false }, { rowCenters: [90], hasTitle: true }];
    const placed = placeLines(tight);
    // Au plus haut, le milieu de l'écart avec la ligne du dessus.
    expect(placed).toEqual({ titleCenters: [null, 70], rowHeight: 19, titleHeight: 18 });
    expect(overlaps(tight)).toEqual([]);
  });

  it('très serré : 30 lignes à 14 px d’écart, aucune boîte ne recouvre la suivante', () => {
    const sections = [{ rowCenters: Array.from({ length: 30 }, (_, i) => 20 + 14 * i), hasTitle: false }];
    expect(placeLines(sections).rowHeight).toBeLessThanOrEqual(14);
    expect(boxes(sections)).toHaveLength(30);
    expect(overlaps(sections)).toEqual([]);
  });

  it('titre du haut : rien au-dessus, posé contre sa ligne', () => {
    expect(placeLines([{ rowCenters: [48], hasTitle: true }]).titleCenters).toEqual([20]);
  });

  it('sections sans ligne : ni titre ni effet sur les autres', () => {
    const empty = { rowCenters: [], hasTitle: true };
    expect(placeLines([])).toEqual({ titleCenters: [], rowHeight: ROW_HEIGHT, titleHeight: TITLE_HEIGHT });
    expect(placeLines([empty, { rowCenters: [100], hasTitle: true }, empty]))
      .toEqual({ titleCenters: [null, 72, null], rowHeight: ROW_HEIGHT, titleHeight: TITLE_HEIGHT });
  });

  it.each([1, 0.8, 0.63, 0.5, 0.37, 0.25])('échelle %s : jamais de recouvrement', (scale) => {
    const at = (...centers: number[]) => centers.map((center) => 40 + center * scale);
    expect(overlaps([
      { rowCenters: at(20, 50, 80), hasTitle: false },
      { rowCenters: at(130, 160), hasTitle: true },
      { rowCenters: at(210), hasTitle: true },
      { rowCenters: at(260, 300, 331), hasTitle: true },
    ])).toEqual([]);
  });
});

describe('findDropPlace', () => {
  const title: DropLine = { kind: 'title', categoryId: 'a', center: 20, height: 26 };
  const a: DropLine = { kind: 'row', categoryId: 'a', center: 50, height: 28 };
  const b: DropLine = { kind: 'row', categoryId: 'b', center: 100, height: 28 };
  const lines = [title, a, b];

  it('sur un titre : en tête de sa grande catégorie', () => {
    expect(findDropPlace(lines, 30)).toEqual({ line: title, side: 'before' });
  });

  it('sur une ligne : avant au-dessus de son milieu, après en dessous', () => {
    expect(findDropPlace(lines, 49)).toEqual({ line: a, side: 'before' });
    expect(findDropPlace(lines, 51)).toEqual({ line: a, side: 'after' });
  });

  it('dans un intervalle ou hors des lignes : la ligne la plus proche', () => {
    expect(findDropPlace(lines, 70)).toEqual({ line: a, side: 'after' });
    expect(findDropPlace(lines, 80)).toEqual({ line: b, side: 'before' });
    expect(findDropPlace(lines, 500)).toEqual({ line: b, side: 'after' });
  });

  it('sans ligne : rien', () => {
    expect(findDropPlace([], 10)).toBeNull();
  });
});
