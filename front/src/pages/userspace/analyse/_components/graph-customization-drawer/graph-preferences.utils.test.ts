import {
  BackgroundPatternEnum,
  DisplayModeEnum,
  IProtocolItem,
  ProtocolItemActionEnum,
  ProtocolItemTypeEnum,
} from '../../../../../services/observations/interface';
import {
  collectCategoryPreferenceRepairs,
  getCategoryPreferenceRepairPatch,
  getObservablePropagationPatch,
  isDiscreteCategory,
  resolveCategoryDisplayMode,
  resolveSupportCategoryId,
  sanitizeGraphPreferencePatch,
  shouldApplyDisplayModeUpdate,
  listBackgroundSupportCategories,
  resolveSupportGroupName,
  buildDisplayModeChoicePatch,
  displayModeUsesPattern,
  resolveSupportCategoryIdForDisplay,
  showsObservableLabelColumn,
} from './graph-preferences.utils';

const makeCategory = (overrides: Partial<IProtocolItem> = {}): IProtocolItem => ({
  id: 'cat-1',
  name: 'Catégorie',
  type: ProtocolItemTypeEnum.Category,
  action: ProtocolItemActionEnum.Continuous,
  graphPreferences: {},
  ...overrides,
});

describe('graph-preferences.utils', () => {
  it('force le mode Normal pour une catégorie discrète', () => {
    const category = makeCategory({
      action: ProtocolItemActionEnum.Discrete,
      graphPreferences: { displayMode: DisplayModeEnum.Background },
    });

    expect(isDiscreteCategory(category)).toBe(true);
    expect(resolveCategoryDisplayMode(category)).toBe(DisplayModeEnum.Normal);
  });

  it('retombe sur Normal si le mode stocké est invalide', () => {
    const category = makeCategory({
      graphPreferences: { displayMode: 'invalid' as DisplayModeEnum },
    });

    expect(resolveCategoryDisplayMode(category)).toBe(DisplayModeEnum.Normal);
  });

  it('remet supportCategoryId à null hors mode Arrière-plan', () => {
    const patch = sanitizeGraphPreferencePatch({
      displayMode: DisplayModeEnum.Frieze,
      supportCategoryId: 'cat-2',
    });

    expect(patch.displayMode).toBe(DisplayModeEnum.Frieze);
    expect(patch.supportCategoryId).toBeNull();
  });

  it('ne propage pas displayMode aux observables', () => {
    const patch = getObservablePropagationPatch({
      displayMode: DisplayModeEnum.Background,
      supportCategoryId: 'cat-2',
      color: '#ff0000',
      strokeWidth: 4,
      backgroundPattern: BackgroundPatternEnum.Grid,
    });

    expect(patch).toEqual({
      color: '#ff0000',
      strokeWidth: 4,
      backgroundPattern: BackgroundPatternEnum.Grid,
    });
  });

  it('ignore un supportCategoryId devenu invalide', () => {
    const categories = [
      makeCategory({ id: 'cat-bg', graphPreferences: { displayMode: DisplayModeEnum.Background } }),
      makeCategory({ id: 'cat-support', name: 'Support' }),
    ];

    expect(resolveSupportCategoryId('cat-1', 'cat-bg', categories)).toBeNull();
    expect(resolveSupportCategoryId('cat-1', 'cat-support', categories)).toBe('cat-support');
    expect(resolveSupportCategoryId('cat-1', 'cat-1', categories)).toBeNull();
  });

  it('propose un patch de réparation pour un support devenu invalide', () => {
    const categories = [
      makeCategory({
        id: 'cat-bg',
        graphPreferences: {
          displayMode: DisplayModeEnum.Background,
          supportCategoryId: 'cat-support',
        },
      }),
      makeCategory({
        id: 'cat-support',
        graphPreferences: { displayMode: DisplayModeEnum.Background },
      }),
    ];

    expect(getCategoryPreferenceRepairPatch(categories[0], categories)).toEqual({
      supportCategoryId: null,
    });
  });

  it('répare aussi une catégorie dont le type est capitalisé', () => {
    const categories = [
      makeCategory({
        id: 'cat-bg',
        type: 'Category' as IProtocolItem['type'],
        graphPreferences: {
          displayMode: DisplayModeEnum.Background,
          supportCategoryId: 'missing',
        },
      }),
    ];

    expect(collectCategoryPreferenceRepairs(categories)).toEqual([
      {
        categoryId: 'cat-bg',
        patch: { supportCategoryId: null },
      },
    ]);
  });

  it('autorise la correction d\'un mode stocké invalide même si l\'affichage est Normal', () => {
    const category = makeCategory({
      graphPreferences: { displayMode: 'invalid' as DisplayModeEnum },
    });

    expect(shouldApplyDisplayModeUpdate(category, DisplayModeEnum.Normal)).toBe(true);
    expect(shouldApplyDisplayModeUpdate(category, DisplayModeEnum.Frieze)).toBe(true);
  });

  it('ignore la resélection du même mode valide', () => {
    const category = makeCategory({
      graphPreferences: { displayMode: DisplayModeEnum.Frieze },
    });

    expect(shouldApplyDisplayModeUpdate(category, DisplayModeEnum.Frieze)).toBe(false);
    expect(shouldApplyDisplayModeUpdate(category, DisplayModeEnum.Background)).toBe(true);
  });

  it('conserve supportCategoryId quand on passe en arrière-plan', () => {
    const patch = sanitizeGraphPreferencePatch({
      displayMode: DisplayModeEnum.Background,
      supportCategoryId: 'cat-2',
    });

    expect(patch.displayMode).toBe(DisplayModeEnum.Background);
    expect(patch.supportCategoryId).toBe('cat-2');
  });

  it('applique un changement de cible d\'arrière-plan à mode inchangé', () => {
    const category = makeCategory({
      graphPreferences: {
        displayMode: DisplayModeEnum.Background,
        supportCategoryId: 'cat-2',
      },
    });

    expect(shouldApplyDisplayModeUpdate(category, DisplayModeEnum.Background, 'cat-2')).toBe(false);
    expect(shouldApplyDisplayModeUpdate(category, DisplayModeEnum.Background, null)).toBe(true);
    expect(shouldApplyDisplayModeUpdate(category, DisplayModeEnum.Background, 'cat-3')).toBe(true);
  });

  it('garde une seule cible d\'arrière-plan : catégorie ou groupe', () => {
    expect(sanitizeGraphPreferencePatch({
      displayMode: DisplayModeEnum.Background, supportGroupName: ' Emploi ',
    })).toEqual({ displayMode: DisplayModeEnum.Background, supportGroupName: 'Emploi', supportCategoryId: null });
    expect(sanitizeGraphPreferencePatch({
      displayMode: DisplayModeEnum.Background, supportCategoryId: 'cat-2', supportGroupName: null,
    })).toEqual({ displayMode: DisplayModeEnum.Background, supportCategoryId: 'cat-2', supportGroupName: null });
    expect(sanitizeGraphPreferencePatch({ displayMode: DisplayModeEnum.Frieze, supportGroupName: 'Emploi' }))
      .toMatchObject({ supportCategoryId: null, supportGroupName: null });
    expect(sanitizeGraphPreferencePatch({ showLabel: false })).toEqual({ showLabel: false });
  });

  it('lit et compare la cible groupe', () => {
    const category = makeCategory({
      graphPreferences: { displayMode: DisplayModeEnum.Background, supportGroupName: 'Emploi' },
    });
    expect(resolveSupportGroupName(category)).toBe('Emploi');
    expect(resolveSupportGroupName(makeCategory({
      graphPreferences: { displayMode: DisplayModeEnum.Frieze, supportGroupName: 'Emploi' },
    }))).toBeNull();
    expect(shouldApplyDisplayModeUpdate(category, DisplayModeEnum.Background, null, 'Emploi')).toBe(false);
    expect(shouldApplyDisplayModeUpdate(category, DisplayModeEnum.Background, null, 'Santé')).toBe(true);
    expect(shouldApplyDisplayModeUpdate(category, DisplayModeEnum.Background, null, null)).toBe(true);
    expect(shouldApplyDisplayModeUpdate(category, DisplayModeEnum.Background, 'cat-2', null)).toBe(true);
  });

  it('répare une cible groupe hors arrière-plan', () => {
    const category = makeCategory({
      graphPreferences: { displayMode: DisplayModeEnum.Normal, supportGroupName: 'Emploi' },
    });
    expect(getCategoryPreferenceRepairPatch(category, [category])).toMatchObject({ supportGroupName: null });
  });

  it('autorise continu, événement et frise comme cibles d\'arrière-plan', () => {
    const categories = [
      makeCategory({ id: 'source' }),
      makeCategory({ id: 'continuous' }),
      makeCategory({
        id: 'event',
        action: ProtocolItemActionEnum.Discrete,
      }),
      makeCategory({
        id: 'frieze',
        graphPreferences: { displayMode: DisplayModeEnum.Frieze },
      }),
      makeCategory({
        id: 'already-bg',
        graphPreferences: { displayMode: DisplayModeEnum.Background },
      }),
    ];

    expect(listBackgroundSupportCategories('source', categories).map((cat) => cat.id)).toEqual([
      'continuous',
      'event',
      'frieze',
    ]);
  });

  describe('trait vertical (catégorie ponctuelle)', () => {
    const jalons = (prefs: Record<string, unknown> = {}) =>
      makeCategory({
        id: 'jalons',
        action: ProtocolItemActionEnum.Discrete,
        graphPreferences: { displayMode: DisplayModeEnum.VerticalLine, ...prefs },
      });
    const poste = makeCategory({ id: 'poste' });

    it('est le mode effectif d\'une discrète, Normal pour une continue', () => {
      expect(resolveCategoryDisplayMode(jalons())).toBe(DisplayModeEnum.VerticalLine);
      expect(
        resolveCategoryDisplayMode(
          makeCategory({ graphPreferences: { displayMode: DisplayModeEnum.VerticalLine } }),
        ),
      ).toBe(DisplayModeEnum.Normal);
    });

    it('garde sa cible dans un patch, l\'efface en revenant en Normal', () => {
      expect(
        sanitizeGraphPreferencePatch({
          displayMode: DisplayModeEnum.VerticalLine,
          supportGroupName: ' Vie ',
        }),
      ).toEqual({ displayMode: DisplayModeEnum.VerticalLine, supportGroupName: 'Vie', supportCategoryId: null });
      expect(
        sanitizeGraphPreferencePatch({ displayMode: DisplayModeEnum.Normal, supportCategoryId: 'poste' }),
      ).toMatchObject({ supportCategoryId: null, supportGroupName: null });
    });

    it('lit sa cible catégorie ou groupe', () => {
      expect(resolveSupportCategoryIdForDisplay(jalons({ supportCategoryId: 'poste' }))).toBe('poste');
      expect(resolveSupportGroupName(jalons({ supportGroupName: 'Vie' }))).toBe('Vie');
      expect(resolveSupportCategoryIdForDisplay(makeCategory({ graphPreferences: { supportCategoryId: 'x' } })))
        .toBeNull();
    });

    it('construit le patch du sélecteur : tout le graphe, groupe, catégorie', () => {
      const normal = makeCategory({ id: 'jalons', action: ProtocolItemActionEnum.Discrete });
      const categories = [poste, normal];
      expect(
        buildDisplayModeChoicePatch(
          normal,
          { displayMode: DisplayModeEnum.VerticalLine, supportCategoryId: null, supportGroupName: null },
          categories,
        ),
      ).toEqual({ displayMode: DisplayModeEnum.VerticalLine, supportCategoryId: null, supportGroupName: null });
      expect(
        buildDisplayModeChoicePatch(
          normal,
          { displayMode: DisplayModeEnum.VerticalLine, supportCategoryId: null, supportGroupName: 'Vie' },
          categories,
        ),
      ).toEqual({ displayMode: DisplayModeEnum.VerticalLine, supportCategoryId: null, supportGroupName: 'Vie' });
      expect(
        buildDisplayModeChoicePatch(
          normal,
          { displayMode: DisplayModeEnum.VerticalLine, supportCategoryId: 'poste' },
          categories,
        ),
      ).toEqual({ displayMode: DisplayModeEnum.VerticalLine, supportCategoryId: 'poste', supportGroupName: null });
    });

    it('ignore une resélection identique et une cible sans ligne', () => {
      const current = jalons({ supportGroupName: 'Vie' });
      const background = makeCategory({ id: 'fond', graphPreferences: { displayMode: DisplayModeEnum.Background } });
      const categories = [poste, background, current];
      expect(
        buildDisplayModeChoicePatch(
          current,
          { displayMode: DisplayModeEnum.VerticalLine, supportCategoryId: null, supportGroupName: 'Vie' },
          categories,
        ),
      ).toBeNull();
      expect(
        buildDisplayModeChoicePatch(
          current,
          { displayMode: DisplayModeEnum.VerticalLine, supportCategoryId: 'fond' },
          categories,
        ),
      ).toBeNull();
      expect(
        buildDisplayModeChoicePatch(current, { displayMode: DisplayModeEnum.Normal, supportCategoryId: null }, categories),
      ).toEqual({ displayMode: DisplayModeEnum.Normal });
    });

    it('n\'est pas proposée comme cible d\'arrière-plan', () => {
      const categories = [makeCategory({ id: 'source' }), poste, jalons()];
      expect(listBackgroundSupportCategories('source', categories).map((cat) => cat.id)).toEqual(['poste']);
    });

    it('ne demande pas de réparation, mais en demande une sur une continue', () => {
      const valid = jalons({ supportCategoryId: 'poste' });
      expect(getCategoryPreferenceRepairPatch(valid, [poste, valid])).toEqual({});
      const continuous = makeCategory({
        id: 'c',
        graphPreferences: { displayMode: DisplayModeEnum.VerticalLine, supportGroupName: 'Vie' },
      });
      expect(getCategoryPreferenceRepairPatch(continuous, [continuous])).toEqual({
        displayMode: DisplayModeEnum.Normal,
        supportCategoryId: null,
        supportGroupName: null,
      });
      // Discrète en arrière-plan : toujours ramenée en Normal (historique).
      const legacy = makeCategory({
        id: 'd',
        action: ProtocolItemActionEnum.Discrete,
        graphPreferences: { displayMode: DisplayModeEnum.Background, supportCategoryId: 'poste' },
      });
      expect(getCategoryPreferenceRepairPatch(legacy, [poste, legacy])).toMatchObject({
        displayMode: DisplayModeEnum.Normal,
        supportCategoryId: null,
      });
    });

    it('a une colonne Étiquette quand les étiquettes sont actives, sans motif', () => {
      expect(showsObservableLabelColumn(jalons(), true)).toBe(true);
      expect(showsObservableLabelColumn(jalons(), false)).toBe(false);
      expect(showsObservableLabelColumn(poste, true)).toBe(false);
      expect(displayModeUsesPattern(DisplayModeEnum.VerticalLine)).toBe(false);
      expect(displayModeUsesPattern(DisplayModeEnum.Normal)).toBe(false);
      expect(displayModeUsesPattern(DisplayModeEnum.Frieze)).toBe(true);
      expect(displayModeUsesPattern(DisplayModeEnum.Background)).toBe(true);
    });
  });
});
