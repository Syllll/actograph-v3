import {
  areCategoryGroupsEqual,
  buildCategoryGroupSections,
  buildNewCategoryMeta,
  categoryEditRenamesReadings,
  countStateEndReadings,
  drawerCategorySections,
  explicitEndMetaChange,
  findSectionNeighborIndex,
  hasAnyCategoryGroup,
  isSameCategorySection,
  listCategoryGroupNames,
  locateObservable,
  moveCategoryGroup,
  nextObservableInsertOrder,
  orderCategoriesForDisplay,
  setCategoryGroupShowTitle,
  visibleObservables,
  findObservableInCategory,
  nextAvailableName,
} from './protocol-groups';

// Jeux de données inventés.
const obs = (id: string, name = id) => ({ id, name, type: 'observable' });
const endObs = (id: string, name: string) => ({
  id,
  name,
  type: 'observable',
  meta: { role: 'stateEnd' },
});
const cat = (id: string, group?: string, children: ReturnType<typeof obs>[] = []) => ({
  id,
  name: id,
  type: 'category',
  ...(group !== undefined ? { meta: { group } } : {}),
  children,
});

describe('protocol-groups', () => {
  describe('ordre d\'affichage', () => {
    it('sans groupe, garde exactement l\'ordre du protocole', () => {
      const categories = [cat('c'), cat('a'), cat('b', '   ')];
      expect(hasAnyCategoryGroup(categories)).toBe(false);
      expect(orderCategoriesForDisplay(categories, [{ name: 'Fantôme', showTitle: true }]))
        .toEqual(categories);
      expect(orderCategoriesForDisplay(categories, undefined).map((c) => c.id))
        .toEqual(['c', 'a', 'b']);
    });

    it('place les catégories sans groupe en tête puis les groupes dans l\'ordre demandé', () => {
      const categories = [
        cat('poste', 'Emploi'),
        cat('ville'),
        cat('diplome', 'Formation'),
        cat('contrat', 'Emploi'),
        cat('sante'),
      ];
      const groups = [
        { name: 'Formation', showTitle: false },
        { name: 'Emploi', showTitle: true },
      ];
      const sections = buildCategoryGroupSections(categories, groups);
      expect(sections.map((s) => [s.group?.name ?? null, s.categories.map((c) => c.id)]))
        .toEqual([
          [null, ['ville', 'sante']],
          ['Formation', ['diplome']],
          ['Emploi', ['poste', 'contrat']],
        ]);
      expect(sections[1].group?.showTitle).toBe(false);
      expect(orderCategoriesForDisplay(categories, groups).map((c) => c.id))
        .toEqual(['ville', 'sante', 'diplome', 'poste', 'contrat']);
    });

    it('ajoute à la fin un groupe absent de la liste et ignore les groupes vides', () => {
      const categories = [cat('x', 'Loisirs'), cat('y', 'Emploi')];
      const sections = buildCategoryGroupSections(categories, [
        { name: 'Vide', showTitle: true },
        { name: 'Emploi', showTitle: true },
      ]);
      expect(sections.map((s) => s.group?.name)).toEqual(['Emploi', 'Loisirs']);
      expect(listCategoryGroupNames(undefined, categories)).toEqual(['Loisirs', 'Emploi']);
    });
  });

  describe('réordonnancement', () => {
    const categories = [
      cat('a', 'G1'),
      cat('b'),
      cat('c', 'G1'),
      cat('d'),
    ];

    it('trouve la voisine de la même section dans l\'ordre du protocole', () => {
      expect(findSectionNeighborIndex(categories, 'a', 1)).toBe(2);
      expect(findSectionNeighborIndex(categories, 'c', -1)).toBe(0);
      expect(findSectionNeighborIndex(categories, 'a', -1)).toBe(-1);
      expect(findSectionNeighborIndex(categories, 'b', 1)).toBe(3);
      expect(findSectionNeighborIndex(categories, 'd', 1)).toBe(-1);
      expect(findSectionNeighborIndex(categories, 'inconnue', 1)).toBe(-1);
    });

    it('sans groupe, la voisine est la catégorie adjacente', () => {
      const flat = [cat('a'), cat('b'), cat('c')];
      expect(findSectionNeighborIndex(flat, 'b', -1)).toBe(0);
      expect(findSectionNeighborIndex(flat, 'b', 1)).toBe(2);
      expect(isSameCategorySection(flat[0], flat[2])).toBe(true);
      expect(isSameCategorySection(categories[0], categories[1])).toBe(false);
    });

    it('déplace un groupe et bascule son titre', () => {
      const groups = [
        { name: 'A', showTitle: true },
        { name: 'B', showTitle: true },
        { name: 'C', showTitle: false },
      ];
      expect(moveCategoryGroup(groups, 'B', -1).map((g) => g.name)).toEqual(['B', 'A', 'C']);
      expect(moveCategoryGroup(groups, 'C', 1)).toEqual(groups);
      expect(moveCategoryGroup(groups, 'Z', 1)).toEqual(groups);
      expect(setCategoryGroupShowTitle(groups, 'C', true)[2]).toEqual({ name: 'C', showTitle: true });
      expect(areCategoryGroupsEqual(groups, [...groups])).toBe(true);
      expect(areCategoryGroupsEqual(groups, setCategoryGroupShowTitle(groups, 'A', false)))
        .toBe(false);
    });
  });

  describe('fin explicite', () => {
    it('compte uniquement les relevés DATA de l\'observable de fin', () => {
      const readings = [
        { type: 'start', name: 'Début' },
        { type: 'data', name: 'Fin · Poste' },
        { type: 'data', name: 'Cheffe' },
        { type: 'data', name: 'Fin · Poste' },
        { type: 'stop', name: 'Fin · Poste' },
      ];
      expect(countStateEndReadings(readings, 'Fin · Poste')).toBe(2);
      expect(countStateEndReadings(readings, null)).toBe(0);
      expect(countStateEndReadings(undefined, 'Fin · Poste')).toBe(0);
    });

    it('masque l\'observable de fin et calcule les positions sur les observables visibles', () => {
      const children = [obs('o1'), endObs('fin', 'Fin · Poste'), obs('o2')];
      const categories = [cat('poste', undefined, children)];
      expect(visibleObservables(children).map((c) => c.id)).toEqual(['o1', 'o2']);
      expect(locateObservable(categories, 'o2')).toEqual({
        categoryId: 'poste',
        index: 2,
        total: 3,
        previousIndex: 0,
        nextIndex: -1,
      });
      expect(locateObservable(categories, 'o1')?.nextIndex).toBe(2);
      expect(locateObservable(categories, 'absent')).toBeNull();
    });

    it('insère un nouvel observable avant l\'observable de fin final', () => {
      expect(nextObservableInsertOrder([obs('o1'), endObs('fin', 'Fin')])).toBe(1);
      expect(nextObservableInsertOrder([endObs('fin', 'Fin')])).toBe(0);
      expect(nextObservableInsertOrder([obs('o1'), obs('o2')])).toBe(2);
      expect(nextObservableInsertOrder(undefined)).toBe(0);
    });
  });
});

describe('buildNewCategoryMeta', () => {
  it('ne pose rien sans groupe ni fin explicite (chronique classique)', () => {
    expect(buildNewCategoryMeta({ action: 'continuous', group: null, explicitEnd: false }, false)).toBeNull();
    expect(buildNewCategoryMeta({ action: 'continuous', group: '   ' }, false)).toBeNull();
  });

  it('rattache la catégorie à son groupe et garde la fin explicite cochée', () => {
    expect(buildNewCategoryMeta({ action: 'continuous', group: ' Emploi ', explicitEnd: true }, false))
      .toEqual({ group: 'Emploi', explicitEnd: true });
  });

  it('écrit un refus explicite quand la chronique coche la fin par défaut', () => {
    expect(buildNewCategoryMeta({ action: 'continuous', explicitEnd: false }, true)).toEqual({ explicitEnd: false });
    expect(buildNewCategoryMeta({ action: 'continuous', explicitEnd: true }, true)).toEqual({ explicitEnd: true });
  });

  it('ignore la fin explicite d’une catégorie discrète', () => {
    expect(buildNewCategoryMeta({ action: 'discrete', group: 'Faits', explicitEnd: true }, true)).toEqual({ group: 'Faits' });
  });
});

describe('categoryEditRenamesReadings', () => {
  it('ne demande la synchronisation que pour un renommage avec observable de fin', () => {
    const withEnd = cat('Poste', undefined, [obs('a'), endObs('end', 'Fin · Poste')]);
    expect(categoryEditRenamesReadings(withEnd, 'Emploi')).toBe(true);
    expect(categoryEditRenamesReadings(withEnd, 'Poste')).toBe(false);
    expect(categoryEditRenamesReadings(cat('Poste', undefined, [obs('a')]), 'Emploi')).toBe(false);
    expect(categoryEditRenamesReadings(null, 'Emploi')).toBe(false);
  });
});

describe('explicitEndMetaChange', () => {
  it('n’envoie que les changements, et relance le retrait d’un observable de fin resté seul', () => {
    expect(explicitEndMetaChange(false, true, false)).toBe(true);
    expect(explicitEndMetaChange(true, false, true)).toBe(false);
    expect(explicitEndMetaChange(true, true, true)).toBeUndefined();
    expect(explicitEndMetaChange(false, false, false)).toBeUndefined();
    // Fin explicite déjà désactivée, observable de fin conservé : nouvel essai.
    expect(explicitEndMetaChange(false, false, true)).toBe(false);
  });
});

describe('drawerCategorySections', () => {
  it('suit l’ordre du graphe : sans groupe d’abord, puis les groupes dans l’ordre réglé', () => {
    const items = [cat('a', 'Emploi'), cat('b'), cat('c', 'Lieu'), cat('d', 'Emploi')];
    const sections = drawerCategorySections(items, [
      { name: 'Lieu', showTitle: true },
      { name: 'Emploi', showTitle: false },
    ]);
    expect(sections.map((s) => [s.group?.name ?? null, s.categories.map((c) => c.id)])).toEqual([
      [null, ['b']], ['Lieu', ['c']], ['Emploi', ['a', 'd']],
    ]);
  });

  it('sans groupe : une seule section dans l’ordre du protocole', () => {
    const items = [cat('a'), cat('b')];
    expect(drawerCategorySections(items, [])).toEqual([{ group: null, categories: items }]);
    expect(drawerCategorySections([], [])).toEqual([]);
  });
});

describe('findObservableInCategory', () => {
  const items = [
    { id: 'a', type: 'category', children: [{ id: 'x', name: 'X' }, { id: 'e', name: 'Fin', meta: { role: 'stateEnd' } }] },
    { id: 'b', type: 'category', children: [{ id: 'y', name: 'X' }] },
  ];
  it('trouve l’observable visible de la bonne catégorie', () => {
    expect(findObservableInCategory(items, 'b', 'X')?.id).toBe('y');
    expect(findObservableInCategory(items, 'a', 'Fin')).toBeNull();
    expect(findObservableInCategory(items, 'z', 'X')).toBeNull();
  });
});

describe('nextAvailableName', () => {
  it('propose le nom, sinon le premier numéro libre', () => {
    expect(nextAvailableName('Ligne', [])).toBe('Ligne');
    expect(nextAvailableName('Ligne', ['ligne ', 'Ligne 2'])).toBe('Ligne 3');
  });
});
