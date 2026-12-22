import {
  assignPaletteColors,
  colorsForObservables,
  contrastWithWhite,
  ensureContrastWithWhite,
  getGraphPalette,
  GRAPH_PALETTES,
  MIN_GRAPH_COLOR_CONTRAST_WITH_WHITE,
  relativeLuminance,
  shadedColorsForCategories,
  shadesOfColor,
} from '../../utils/graph-palettes';

const HEX = /^#[0-9a-f]{6}$/;

const expectValidSet = (colors: string[]) => {
  colors.forEach((color) => {
    expect(color).toMatch(HEX);
    expect(contrastWithWhite(color)).toBeGreaterThanOrEqual(MIN_GRAPH_COLOR_CONTRAST_WITH_WHITE);
  });
  expect(new Set(colors).size).toBe(colors.length);
};

describe('graph-palettes : contraste', () => {
  it('calcule la luminance et le contraste WCAG', () => {
    expect(relativeLuminance('#ffffff')).toBeCloseTo(1);
    expect(relativeLuminance('#000000')).toBeCloseTo(0);
    expect(contrastWithWhite('#000000')).toBeCloseTo(21);
    expect(contrastWithWhite('#ffffff')).toBeCloseTo(1);
    // Repère connu : #767676 est le gris le plus clair à 4,5:1.
    expect(contrastWithWhite('#767676')).toBeCloseTo(4.54, 1);
  });

  it('assombrit une couleur trop claire et garde une couleur assez contrastée', () => {
    expect(ensureContrastWithWhite('#0072B2')).toBe('#0072b2');
    for (const pale of ['#ffffff', '#f0e442', '#fffacd', '#eeeeee']) {
      const fixed = ensureContrastWithWhite(pale);
      expect(fixed).toMatch(HEX);
      expect(contrastWithWhite(fixed)).toBeGreaterThanOrEqual(MIN_GRAPH_COLOR_CONTRAST_WITH_WHITE);
    }
    // Le jaune d'Okabe-Ito (1,26:1) est sous le seuil.
    expect(contrastWithWhite('#f0e442')).toBeLessThan(MIN_GRAPH_COLOR_CONTRAST_WITH_WHITE);
  });

  it('retient un seuil d’au moins 1,5:1', () => {
    expect(MIN_GRAPH_COLOR_CONTRAST_WITH_WHITE).toBeGreaterThanOrEqual(1.5);
  });
});

describe('graph-palettes : palettes', () => {
  it('propose au moins une palette adaptée au daltonisme, une vive et une douce', () => {
    expect(GRAPH_PALETTES.some((palette) => palette.colorblindSafe)).toBe(true);
    expect(GRAPH_PALETTES.map((palette) => palette.id)).toEqual(
      expect.arrayContaining(['okabeIto', 'vivid', 'soft']),
    );
    expect(getGraphPalette('inconnue').id).toBe('okabeIto');
  });

  it.each(GRAPH_PALETTES.map((palette) => [palette.id, palette]))(
    '%s : couleurs valides, distinctes et contrastées, au-delà de la taille de la palette',
    (_id, palette) => {
      for (const count of [1, palette.colors.length, palette.colors.length * 3 + 2, 40]) {
        const colors = colorsForObservables(palette, count);
        expect(colors).toHaveLength(count);
        expectValidSet(colors);
      }
    },
  );

  it('suit l’ordre de la palette puis varie la luminosité', () => {
    const palette = getGraphPalette('tolBright');
    const colors = colorsForObservables(palette, palette.colors.length + 1);
    expect(colors.slice(0, palette.colors.length)).toEqual(
      palette.colors.map((color) => ensureContrastWithWhite(color)),
    );
    expect(colors[palette.colors.length]).not.toBe(colors[0]);
  });

  it('est déterministe', () => {
    const palette = getGraphPalette('soft');
    expect(colorsForObservables(palette, 25)).toEqual(colorsForObservables(palette, 25));
    expect(shadedColorsForCategories(palette, [3, 9, 1])).toEqual(shadedColorsForCategories(palette, [3, 9, 1]));
  });

  it('renvoie une liste vide pour zéro observable', () => {
    expect(colorsForObservables(getGraphPalette('vivid'), 0)).toEqual([]);
    expect(shadesOfColor('#0072b2', 0)).toEqual([]);
  });
});

describe('graph-palettes : nuances', () => {
  it('décline une teinte du clair au foncé', () => {
    const shades = shadesOfColor('#0072b2', 5);
    expectValidSet(shades);
    const luminances = shades.map(relativeLuminance);
    luminances.slice(1).forEach((value, index) => expect(value).toBeLessThan(luminances[index]));
  });

  it('donne des couleurs distinctes à tout un graphe de nuances', () => {
    for (const palette of GRAPH_PALETTES) {
      const groups = shadedColorsForCategories(palette, [4, 12, 1, 7, 3, 2, 5, 6, 2, 9]);
      expect(groups.map((group) => group.length)).toEqual([4, 12, 1, 7, 3, 2, 5, 6, 2, 9]);
      expectValidSet(groups.flat());
    }
  });
});

describe('graph-palettes : protocole', () => {
  const poste = {
    id: 'poste',
    children: [
      { id: 'cheffe', type: 'observable' },
      { id: 'adjointe', type: 'observable' },
      { id: 'fin-poste', type: 'observable', meta: { role: 'stateEnd' } },
    ],
  };
  const lieu = {
    id: 'lieu',
    children: [
      { id: 'lyon', type: 'observable' },
      { id: 'fin-lieu', type: 'observable', meta: { role: 'stateEnd' } },
      { id: 'paris', type: 'observable' },
    ],
  };

  it('colore une catégorie avec les couleurs de la palette, sans l’observable de fin', () => {
    const palette = getGraphPalette('okabeIto');
    const assignments = assignPaletteColors(palette, [poste]);
    expect(assignments).toEqual([
      { observableId: 'cheffe', categoryId: 'poste', color: '#0072b2' },
      { observableId: 'adjointe', categoryId: 'poste', color: '#e69f00' },
    ]);
  });

  it('donne une teinte par catégorie et des nuances par observable, sans les fins', () => {
    const palette = getGraphPalette('okabeIto');
    const assignments = assignPaletteColors(palette, [poste, lieu]);
    expect(assignments.map((a) => a.observableId)).toEqual(['cheffe', 'adjointe', 'lyon', 'paris']);
    expect(assignments.map((a) => a.color)).toEqual(shadedColorsForCategories(palette, [2, 2]).flat());
    expectValidSet(assignments.map((a) => a.color));
  });

  it('accepte une catégorie sans observable', () => {
    expect(assignPaletteColors(getGraphPalette('vivid'), [{ id: 'vide', children: [] }, poste])).toHaveLength(2);
  });
});
