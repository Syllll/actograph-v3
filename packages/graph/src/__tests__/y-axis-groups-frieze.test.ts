jest.mock('pixi.js', () => {
  class MockDisplayObject {
    eventMode = 'auto';
    visible = true;
    alpha = 1;
    x = 0;
    y = 0;
    rotation = 0;
    children: unknown[] = [];
    scale = { set: jest.fn() };
    addChild(child: unknown) {
      this.children.push(child);
      return child;
    }
    destroy() {}
    clear() { return this; }
    closePath() { return this; }
    fill() { return this; }
    setStrokeStyle() { return this; }
    moveTo() { return this; }
    lineTo() { return this; }
    stroke() { return this; }
    getLocalBounds() { return { width: 10, height: 10 }; }
  }
  return { Application: class {}, Container: MockDisplayObject, Graphics: MockDisplayObject };
});

import { Application } from 'pixi.js';
import { DisplayModeEnum, ProtocolItemActionEnum, ProtocolItemTypeEnum, type IProtocolItem } from '@actograph/core';
import { YAxis, buildCategoryBlocks, HIDDEN_LABELS_AXIS_OFFSET_X } from '../pixi-app/axis/y-axis';

function observable(name: string, meta?: Record<string, unknown>): IProtocolItem {
  return { id: `obs-${name}`, name, type: ProtocolItemTypeEnum.Observable, meta };
}

function category(
  id: string,
  children: IProtocolItem[],
  options: { group?: string; frieze?: boolean } = {},
): IProtocolItem {
  return {
    id,
    name: `Catégorie ${id}`,
    type: ProtocolItemTypeEnum.Category,
    action: ProtocolItemActionEnum.Continuous,
    meta: options.group ? { group: options.group } : {},
    graphPreferences: options.frieze ? { displayMode: DisplayModeEnum.Frieze } : {},
    children,
  };
}

/** Protocole inventé : deux catégories normales et une frise. */
function protocolItems(groups: { a?: string; b?: string; c?: string } = {}): IProtocolItem[] {
  return [
    category('a', [observable('A1'), observable('A2')], { group: groups.a }),
    category('b', [observable('B1')], { group: groups.b, frieze: true }),
    category('c', [observable('C1'), observable('C2'), observable('C3')], { group: groups.c }),
  ];
}

function layout(items: IProtocolItem[], options?: Parameters<YAxis['setLayoutOptions']>[0]) {
  const axis = new YAxis({ screen: { width: 800, height: 600 } } as Application);
  if (options) axis.setLayoutOptions(options);
  axis.setProtocol({ items });
  axis.beginPaint();
  axis.draw();
  axis.commitPaint();
  const ticks = (axis as unknown as { ticks: Array<{ label: string; pos: number; friezeHeight?: number }> }).ticks;
  return {
    axis,
    rows: ticks.map((tick) => ({ label: tick.label, pos: tick.pos, friezeHeight: tick.friezeHeight })),
    start: axis.getAxisStart(),
    end: axis.getAxisEnd(),
    titles: axis.getGroupTitles(),
  };
}

describe('YAxis : disposition par défaut (non-régression)', () => {
  it('garde les positions historiques au pixel près', () => {
    const { rows, start, end, titles } = layout(protocolItems());
    // Historique : observable 30, frise 40, écart entre catégories 15, marge 20.
    // De bas en haut : C3 C2 C1 (30 chacun) +15, frise 40 +15, A2 A1 +15 → 235.
    expect(start?.y).toBe(255);
    expect(end?.y).toBe(20);
    expect(rows).toEqual([
      { label: 'C3', pos: 225, friezeHeight: undefined },
      { label: 'C2', pos: 195, friezeHeight: undefined },
      { label: 'C1', pos: 165, friezeHeight: undefined },
      { label: 'Catégorie b', pos: 130, friezeHeight: 40 },
      { label: 'A2', pos: 65, friezeHeight: undefined },
      { label: 'A1', pos: 35, friezeHeight: undefined },
    ]);
    expect(titles).toEqual([]);
  });

  it('options explicites par défaut, groupes listés sans catégorie : même disposition', () => {
    const reference = layout(protocolItems());
    expect(layout(protocolItems(), { friezeHeight: 40, categoryGroups: [] }).rows).toEqual(reference.rows);
    expect(layout(protocolItems(), { categoryGroups: [{ name: 'Emploi', showTitle: true }] }).rows)
      .toEqual(reference.rows);
    expect(layout(protocolItems(), { friezeHeight: Number.NaN }).rows).toEqual(reference.rows);
  });
});

describe('YAxis : hauteur des frises', () => {
  it('lit la hauteur réglée et la borne entre 12 et 80', () => {
    const reference = layout(protocolItems());
    const short = layout(protocolItems(), { friezeHeight: 26 });
    expect(short.axis.getFriezeInfo('b')?.height).toBe(26);
    expect(short.start!.y).toBe(reference.start!.y - 14);
    expect(layout(protocolItems(), { friezeHeight: 500 }).axis.getFriezeInfo('b')?.height).toBe(80);
  });
});

describe('YAxis : place des étiquettes déportées des frises', () => {
  /** Deux frises voisines entre deux catégories normales. */
  const friezes = (): IProtocolItem[] => [
    category('a', [observable('A1')]),
    category('b', [observable('B1')], { frieze: true }),
    category('d', [observable('D1')], { frieze: true }),
    category('c', [observable('C1')]),
  ];

  it('mode off : positions strictement inchangées', () => {
    expect(layout(friezes(), { friezeLabels: 'off' }).rows).toEqual(layout(friezes()).rows);
    expect(layout(protocolItems(), { friezeLabels: 'off' }).rows).toEqual(layout(protocolItems()).rows);
  });

  it('mode auto : une ligne d’étiquette et ses marges tiennent entre deux bandeaux', () => {
    const { axis, rows } = layout(friezes(), { friezeLabels: 'auto' });
    const b = axis.getFriezeInfo('b')!;
    const d = axis.getFriezeInfo('d')!;
    const top = (info: { startY: number; endY: number }) => Math.min(info.startY, info.endY);
    const bottom = (info: { startY: number; endY: number }) => Math.max(info.startY, info.endY);
    // Police 12 : 14,4 px de texte et 4 px de marge de chaque côté.
    const needed = 12 * 1.2 + 2 * 4;
    expect(top(d) - bottom(b)).toBeCloseTo(needed);
    // Au-dessus de la première frise et sous la dernière, même réserve.
    const a1 = rows.find((row) => row.label === 'A1')!.pos;
    const c1 = rows.find((row) => row.label === 'C1')!.pos;
    expect(top(b) - a1).toBeGreaterThanOrEqual(needed);
    expect(c1 - bottom(d)).toBeGreaterThanOrEqual(needed);
  });

  describe('frise du bas, au-dessus de l’axe X', () => {
    const lowestFrieze = () => friezes().slice(0, 3);
    const needed = 12 * 1.2 + 2 * 4;
    const gap = (options: Parameters<YAxis['setLayoutOptions']>[0], prepare?: (axis: YAxis) => void) => {
      const axis = new YAxis({ screen: { width: 800, height: 600 } } as Application);
      axis.setLayoutOptions(options);
      axis.setProtocol({ items: lowestFrieze() });
      prepare?.(axis);
      axis.beginPaint();
      axis.draw();
      axis.commitPaint();
      const d = axis.getFriezeInfo('d')!;
      return axis.getAxisStart()!.y - Math.max(d.startY, d.endY);
    };

    it('garde la place d’une étiquette, en mode auto seulement', () => {
      expect(gap({ friezeLabels: 'auto' })).toBeCloseTo(needed);
      expect(gap({ friezeLabels: 'inside' })).toBe(0);
      expect(gap({ friezeLabels: 'off' })).toBe(0);
    });

    it('garde cette hauteur à l’écran quand la vue est réduite ou étirée', () => {
      expect(gap({ friezeLabels: 'auto' }, (axis) => axis.setFitScale(0.5)) * 0.5).toBeCloseTo(needed);
      expect(gap({ friezeLabels: 'auto' }, (axis) => {
        axis.setAxisStretch({ x: 1, y: 0.5 });
        axis.setFitScale(0.8);
      }) * 0.5 * 0.8).toBeCloseTo(needed);
    });

    it('n’ajoute rien sous une ligne normale', () => {
      const axis = new YAxis({ screen: { width: 800, height: 600 } } as Application);
      axis.setLayoutOptions({ friezeLabels: 'auto' });
      axis.setProtocol({ items: friezes() });
      expect(axis.getAxisLabelGapPx()).toBe(0);
      axis.setProtocol({ items: lowestFrieze() });
      expect(axis.getAxisLabelGapPx()).toBeCloseTo(needed);
    });
  });
});

describe('YAxis : observable de fin d\'état', () => {
  it('n\'a pas de ligne en mode normal', () => {
    const reference = layout(protocolItems());
    const items = protocolItems();
    items[0]!.meta = { explicitEnd: true };
    items[0]!.children!.push(observable('Fin · Catégorie a', { role: 'stateEnd' }));
    const withEnd = layout(items);
    expect(withEnd.rows).toEqual(reference.rows);
    expect(withEnd.axis.getPosFromCategoryObservable('a', 'Fin · Catégorie a')).toBe(-1);
  });
});

describe('YAxis : groupes de catégories', () => {
  it('ordonne : sans groupe d\'abord, puis les groupes dans l\'ordre demandé', () => {
    const blocks = buildCategoryBlocks(protocolItems({ a: 'Emploi', c: 'Logement' }), [
      { name: 'Logement', showTitle: true },
      { name: 'Emploi', showTitle: false },
    ]);
    expect(blocks.map((block) => [block.group?.name ?? null, block.categories.map((c) => c.id)]))
      .toEqual([[null, ['b']], ['Logement', ['c']], ['Emploi', ['a']]]);
  });

  it('ajoute un groupe absent de la liste après les groupes connus, titre affiché', () => {
    const blocks = buildCategoryBlocks(protocolItems({ a: 'Inconnu', c: 'Logement' }), [
      { name: 'Logement', showTitle: false },
    ]);
    expect(blocks.map((block) => block.group)).toEqual([
      null, { name: 'Logement', showTitle: false }, { name: 'Inconnu', showTitle: true },
    ]);
  });

  it('rend les catégories d\'un groupe contiguës, avec écart et titre', () => {
    // a et c dans « Emploi » (titre), b sans groupe : b en haut, puis le groupe.
    const { rows, titles } = layout(protocolItems({ a: 'Emploi', c: 'Emploi' }), {
      categoryGroups: [{ name: 'Emploi', showTitle: true }],
    });
    expect(rows.map((row) => row.label)).toEqual(['C3', 'C2', 'C1', 'A2', 'A1', 'Catégorie b']);
    const a1 = rows.find((row) => row.label === 'A1')!.pos;
    const frieze = rows.find((row) => row.label === 'Catégorie b')!.pos;
    expect(titles).toHaveLength(1);
    expect(titles[0]!.name).toBe('Emploi');
    // Le titre est entre la frise (au-dessus) et la première ligne du groupe.
    expect(titles[0]!.pos).toBeLessThan(a1);
    expect(titles[0]!.pos).toBeGreaterThan(frieze);
    // Bandeau de titre (12 + 10) et écart de groupe (15) en plus de l'écart historique.
    expect(a1 - frieze).toBe(15 + 22 + 15 + 20);
    const descriptor = layout(protocolItems({ a: 'Emploi', c: 'Emploi' }), {
      categoryGroups: [{ name: 'Emploi', showTitle: true }],
    }).axis.getLabelDescriptors().find((d) => d.kind === 'y-group-title');
    expect(descriptor).toMatchObject({ text: 'Emploi', fontWeight: 'bold', anchorX: 1 });
  });

  it('écrit le nom d’une frise et ceux des observables avec le même poids', () => {
    const names = layout(protocolItems({})).axis.getLabelDescriptors().filter((d) => d.kind === 'y-tick');
    expect(names.map((d) => d.text)).toContain('Catégorie b');
    expect(names.map((d) => d.text)).toContain('A1');
    expect(new Set(names.map((d) => d.fontWeight))).toEqual(new Set(['normal']));
  });

  it('laisse une marge sous la flèche au titre du groupe du haut, en gras droit atténué', () => {
    const withTitles = layout(protocolItems({ a: 'Emploi', b: 'Lieu', c: 'Lieu' }), {
      categoryGroups: [{ name: 'Emploi', showTitle: true }, { name: 'Lieu', showTitle: true }],
    });
    const top = withTitles.titles.find((title) => title.name === 'Emploi')!;
    // Bandeau de titre (12 + 10) centré sur le titre, plus 12 px sous la pointe.
    expect(top.pos - withTitles.end!.y).toBe(11 + 12);
    const descriptor = withTitles.axis.getLabelDescriptors().find((d) => d.text === 'Emploi')!;
    expect(descriptor).toMatchObject({ fontWeight: 'bold', anchorX: 1, fill: '#4b5563' });
    expect(descriptor.fontStyle).toBeUndefined();
    // Titre du haut masqué : pas de marge ajoutée.
    const hidden = layout(protocolItems({ a: 'Emploi', b: 'Lieu', c: 'Lieu' }), {
      categoryGroups: [{ name: 'Emploi', showTitle: false }, { name: 'Lieu', showTitle: true }],
    });
    expect(withTitles.start!.y - hidden.start!.y).toBe(22 + 12);
  });

  it('sans titre : seul l\'écart de groupe s\'ajoute', () => {
    const { rows, titles } = layout(protocolItems({ a: 'Emploi', c: 'Emploi' }), {
      categoryGroups: [{ name: 'Emploi', showTitle: false }],
    });
    expect(titles).toEqual([]);
    const a1 = rows.find((row) => row.label === 'A1')!.pos;
    const frieze = rows.find((row) => row.label === 'Catégorie b')!.pos;
    expect(a1 - frieze).toBe(15 + 15 + 20);
  });
});

describe('YAxis : écart graduation-libellé sous étirement', () => {
  it('compense l\'étirement horizontal pour garder le même écart à l\'écran', () => {
    const gapOnScreen = (stretchX: number) => {
      const axis = new YAxis({ screen: { width: 800, height: 600 } } as Application);
      axis.setAxisStretch({ x: stretchX, y: 1 });
      axis.setProtocol({ items: protocolItems() });
      axis.beginPaint();
      axis.draw();
      axis.commitPaint();
      const axisX = axis.getAxisStart()!.x;
      const label = axis.getLabelDescriptors().find((d) => d.text === 'A1')!;
      return (axisX - label.worldX) * stretchX;
    };
    expect(gapOnScreen(1)).toBeCloseTo(8);
    expect(gapOnScreen(3)).toBeCloseTo(8);
    expect(gapOnScreen(0.5)).toBeCloseTo(8);
  });
});

describe('YAxis : noms de catégorie masqués (hideCategoryLabels)', () => {
  const friezesOnly = (): IProtocolItem[] => [
    category('a', [observable('A1')], { group: 'Emploi', frieze: true }),
    category('b', [observable('B1')], { group: 'Emploi', frieze: true }),
  ];

  it('par défaut, libellés dessinés et marge mesurée (rendu inchangé)', () => {
    const { axis, start } = layout(protocolItems({ a: 'Emploi' }));
    expect(axis.areLabelsHidden()).toBe(false);
    expect(start!.x).toBeGreaterThan(HIDDEN_LABELS_AXIS_OFFSET_X);
    expect(axis.getLabelDescriptors().map((d) => d.kind)).toEqual(
      expect.arrayContaining(['y-tick', 'y-group-title']));
  });

  it('frises seules : aucun libellé, marge réduite, mêmes lignes à la même hauteur', () => {
    const shown = layout(friezesOnly());
    const hidden = layout(friezesOnly(), { hideLabels: true });
    expect(hidden.axis.getLabelDescriptors()).toEqual([]);
    expect(hidden.start!.x).toBe(HIDDEN_LABELS_AXIS_OFFSET_X);
    expect(hidden.rows.map((row) => row.pos)).toEqual(shown.rows.map((row) => row.pos));
    expect(hidden.titles).toEqual(shown.titles);
  });

  it('lignes normales : les noms des observables restent, pas ceux des frises ni les titres', () => {
    const hidden = layout(protocolItems({ a: 'Emploi' }), { hideLabels: true });
    const texts = hidden.axis.getLabelDescriptors().map((d) => d.text);
    expect(texts).toEqual(expect.arrayContaining(['A1', 'A2', 'C1', 'C2', 'C3']));
    expect(texts).not.toContain('Catégorie b');
    expect(texts).not.toContain('Emploi');
    expect(hidden.start!.x).toBeGreaterThanOrEqual(HIDDEN_LABELS_AXIS_OFFSET_X);
  });

  it('setLabelsHidden bascule sans toucher aux autres options', () => {
    const { axis } = layout(friezesOnly(), { hideLabels: true, friezeHeight: 26 });
    axis.setLabelsHidden(false);
    axis.beginPaint();
    axis.draw();
    axis.commitPaint();
    expect(axis.getLabelDescriptors().length).toBeGreaterThan(0);
    const frieze = (axis as unknown as { ticks: Array<{ friezeHeight?: number }> }).ticks
      .find((tick) => tick.friezeHeight !== undefined);
    expect(frieze?.friezeHeight).toBe(26);
  });
});

describe('YAxis : frise sans observable', () => {
  it('garde son bandeau, que la liste des observables soit vide ou absente', () => {
    const empty = { ...category('e', [], { frieze: true }) };
    const absent = { ...category('n', [], { frieze: true }) } as IProtocolItem;
    delete (absent as { children?: unknown }).children;
    const withEmpty = layout([category('a', [observable('A1')]), empty]);
    const withAbsent = layout([category('a', [observable('A1')]), { ...absent, id: 'e', name: 'Catégorie e' }]);
    expect(withEmpty.rows.map((row) => row.label)).toContain('Catégorie e');
    expect(withAbsent.rows).toEqual(withEmpty.rows);
  });

  it('une catégorie normale sans observable reste sans ligne', () => {
    const absent = { ...category('n', []) } as IProtocolItem;
    delete (absent as { children?: unknown }).children;
    expect(layout([category('a', [observable('A1')]), absent]).rows.map((row) => row.label)).toEqual(['A1']);
  });
});
