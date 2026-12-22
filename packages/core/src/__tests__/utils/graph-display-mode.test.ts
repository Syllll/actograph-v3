import {
  DisplayModeEnum,
  ProtocolItemActionEnum,
  ProtocolItemTypeEnum,
} from '../../enums';
import {
  displayModeHasAxisRow,
  displayModeUsesSupportTarget,
  getEffectiveDisplayMode,
  isValidDisplayMode,
  isEligibleBackgroundSupportCategory,
  listEligibleBackgroundSupportCategories,
  resolveSupportCategoryId,
  isGraphCategoryType,
} from '../../utils/graph-display-mode';
import type { GraphDisplayCategory } from '../../utils/graph-display-mode';

const makeCategory = (
  overrides: Partial<GraphDisplayCategory> = {},
): GraphDisplayCategory => ({
  id: 'cat-1',
  type: ProtocolItemTypeEnum.Category,
  action: ProtocolItemActionEnum.Continuous,
  graphPreferences: {},
  ...overrides,
});

describe('graph-display-mode', () => {
  describe('getEffectiveDisplayMode', () => {
    it('force Normal pour une catégorie discrète même si Background est stocké', () => {
      expect(
        getEffectiveDisplayMode(
          makeCategory({
            action: ProtocolItemActionEnum.Discrete,
            graphPreferences: { displayMode: DisplayModeEnum.Background },
          }),
        ),
      ).toBe(DisplayModeEnum.Normal);
    });

    it('conserve Frise et Arrière-plan pour une catégorie continue', () => {
      expect(
        getEffectiveDisplayMode(
          makeCategory({ graphPreferences: { displayMode: DisplayModeEnum.Frieze } }),
        ),
      ).toBe(DisplayModeEnum.Frieze);
      expect(
        getEffectiveDisplayMode(
          makeCategory({ graphPreferences: { displayMode: DisplayModeEnum.Background } }),
        ),
      ).toBe(DisplayModeEnum.Background);
    });

    it('retombe sur Normal si le mode stocké est invalide', () => {
      expect(
        getEffectiveDisplayMode(
          makeCategory({ graphPreferences: { displayMode: 'invalid' as DisplayModeEnum } }),
        ),
      ).toBe(DisplayModeEnum.Normal);
    });

    it('force Normal pour une action Discrete capitalisée', () => {
      expect(
        getEffectiveDisplayMode(
          makeCategory({
            action: 'Discrete',
            graphPreferences: { displayMode: DisplayModeEnum.Background },
          }),
        ),
      ).toBe(DisplayModeEnum.Normal);
    });
  });

  describe('cibles d\'arrière-plan', () => {
    const source = makeCategory({ id: 'source' });
    const continuous = makeCategory({ id: 'continuous', graphPreferences: { displayMode: DisplayModeEnum.Normal } });
    const discrete = makeCategory({
      id: 'event',
      action: ProtocolItemActionEnum.Discrete,
    });
    const frieze = makeCategory({
      id: 'frieze',
      graphPreferences: { displayMode: DisplayModeEnum.Frieze },
    });
    const background = makeCategory({
      id: 'already-bg',
      graphPreferences: { displayMode: DisplayModeEnum.Background },
    });

    it('autorise continu, événement et frise, pas soi-même ni un autre arrière-plan', () => {
      const categories = [source, continuous, discrete, frieze, background];
      const eligible = listEligibleBackgroundSupportCategories('source', categories);

      expect(eligible.map((category) => category.id)).toEqual([
        'continuous',
        'event',
        'frieze',
      ]);
    });

    it('refuse un support déjà en arrière-plan ou égal à la source', () => {
      expect(isEligibleBackgroundSupportCategory('source', source)).toBe(false);
      expect(isEligibleBackgroundSupportCategory('source', background)).toBe(false);
      expect(isEligibleBackgroundSupportCategory('source', continuous)).toBe(true);
      expect(isEligibleBackgroundSupportCategory('source', discrete)).toBe(true);
      expect(isEligibleBackgroundSupportCategory('source', frieze)).toBe(true);
    });

    it('accepte un type Category capitalisé et refuse un observable', () => {
      expect(
        isEligibleBackgroundSupportCategory(
          'source',
          makeCategory({ id: 'legacy', type: 'Category' }),
        ),
      ).toBe(true);
      expect(
        isEligibleBackgroundSupportCategory(
          'source',
          makeCategory({ id: 'obs', type: ProtocolItemTypeEnum.Observable }),
        ),
      ).toBe(false);
      expect(isGraphCategoryType('Category')).toBe(true);
      expect(isGraphCategoryType(ProtocolItemTypeEnum.Observable)).toBe(false);
    });

    it('ignore un supportCategoryId devenu invalide', () => {
      const categories = [source, continuous, background];
      expect(resolveSupportCategoryId('source', 'already-bg', categories)).toBeNull();
      expect(resolveSupportCategoryId('source', 'continuous', categories)).toBe('continuous');
      expect(resolveSupportCategoryId('source', 'source', categories)).toBeNull();
      expect(resolveSupportCategoryId('source', null, categories)).toBeNull();
    });
  });

  describe('trait vertical', () => {
    const discrete = (displayMode?: string) =>
      makeCategory({
        id: 'jalon',
        action: ProtocolItemActionEnum.Discrete,
        graphPreferences: { displayMode: displayMode as DisplayModeEnum },
      });

    it('est un mode valide', () => {
      expect(isValidDisplayMode('verticalLine')).toBe(true);
      expect(DisplayModeEnum.VerticalLine).toBe('verticalLine');
    });

    it('est conservé pour une catégorie discrète, y compris en action capitalisée', () => {
      expect(getEffectiveDisplayMode(discrete(DisplayModeEnum.VerticalLine))).toBe(
        DisplayModeEnum.VerticalLine,
      );
      expect(
        getEffectiveDisplayMode(
          makeCategory({
            action: 'Discrete',
            graphPreferences: { displayMode: DisplayModeEnum.VerticalLine },
          }),
        ),
      ).toBe(DisplayModeEnum.VerticalLine);
    });

    it('retombe en Normal pour une catégorie continue', () => {
      expect(
        getEffectiveDisplayMode(
          makeCategory({ graphPreferences: { displayMode: DisplayModeEnum.VerticalLine } }),
        ),
      ).toBe(DisplayModeEnum.Normal);
    });

    it('laisse une discrète en Arrière-plan, Frise ou sans mode en Normal', () => {
      expect(getEffectiveDisplayMode(discrete(DisplayModeEnum.Background))).toBe(DisplayModeEnum.Normal);
      expect(getEffectiveDisplayMode(discrete(DisplayModeEnum.Frieze))).toBe(DisplayModeEnum.Normal);
      expect(getEffectiveDisplayMode(discrete())).toBe(DisplayModeEnum.Normal);
    });

    it('n\'a pas de ligne sur l\'axe Y et utilise une cible, comme l\'arrière-plan', () => {
      expect(displayModeHasAxisRow(DisplayModeEnum.VerticalLine)).toBe(false);
      expect(displayModeHasAxisRow(DisplayModeEnum.Background)).toBe(false);
      expect(displayModeHasAxisRow(DisplayModeEnum.Normal)).toBe(true);
      expect(displayModeHasAxisRow(DisplayModeEnum.Frieze)).toBe(true);
      expect(displayModeUsesSupportTarget(DisplayModeEnum.VerticalLine)).toBe(true);
      expect(displayModeUsesSupportTarget(DisplayModeEnum.Background)).toBe(true);
      expect(displayModeUsesSupportTarget(DisplayModeEnum.Normal)).toBe(false);
      expect(displayModeUsesSupportTarget(DisplayModeEnum.Frieze)).toBe(false);
    });

    it('n\'est pas une cible d\'arrière-plan ni de trait vertical', () => {
      const line = discrete(DisplayModeEnum.VerticalLine);
      expect(isEligibleBackgroundSupportCategory('source', line)).toBe(false);
      expect(resolveSupportCategoryId('source', 'jalon', [line])).toBeNull();
      // Une discrète avec un mode stocké incohérent reste une ligne normale.
      expect(isEligibleBackgroundSupportCategory('source', discrete(DisplayModeEnum.Background))).toBe(true);
    });
  });
});
