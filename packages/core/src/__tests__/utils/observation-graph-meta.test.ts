import {
  DEFAULT_GRAPH_FRIEZE_HEIGHT,
  getCategoryGroup,
  getStateEndObservable,
  hasExplicitStateEnd,
  isStateEndObservable,
  normalizeCategoryGroups,
  normalizeGraphAxisOrigin,
  normalizeGraphAxisUnit,
  normalizeGraphFriezeHeight,
  normalizeGraphFriezeLabels,
  normalizeGraphTimeRange,
  normalizeObservationGraphOptions,
  normalizeObservationProfile,
  serializeGraphTimeRange,
} from '../../utils/observation-graph-meta';

describe('observation-graph-meta', () => {
  describe('normalizeObservationGraphOptions', () => {
    it('renvoie les valeurs historiques pour une chronique sans option', () => {
      const expected = {
        profile: null,
        graphTimeRange: null,
        graphAxisUnit: 'auto',
        graphAxisOrigin: null,
        graphFriezeHeight: 40,
        graphFriezeLabels: 'off',
        categoryGroups: [],
      };
      expect(normalizeObservationGraphOptions(undefined)).toEqual(expected);
      expect(normalizeObservationGraphOptions(null)).toEqual(expected);
      expect(normalizeObservationGraphOptions({})).toEqual(expected);
      expect(
        normalizeObservationGraphOptions({ timeDisplayFormat: 'hms', graphXStretch: 2 }),
      ).toEqual(expected);
    });

    it('lit des options valides', () => {
      const options = normalizeObservationGraphOptions({
        profile: 'parcours',
        graphTimeRange: { start: '2010-01-01T00:00:00.000Z', end: '2020-01-01T00:00:00.000Z' },
        graphAxisUnit: 'year',
        graphAxisOrigin: '2006-01-01',
        graphFriezeHeight: 26,
        graphFriezeLabels: 'auto',
        categoryGroups: [{ name: 'Groupe A', showTitle: false }],
      });
      expect(options.profile).toBe('parcours');
      expect(options.graphTimeRange?.start.toISOString()).toBe('2010-01-01T00:00:00.000Z');
      expect(options.graphTimeRange?.end.toISOString()).toBe('2020-01-01T00:00:00.000Z');
      expect(options.graphAxisUnit).toBe('year');
      expect(options.graphAxisOrigin).toBe('2006-01-01');
      expect(options.graphFriezeHeight).toBe(26);
      expect(options.graphFriezeLabels).toBe('auto');
      expect(options.categoryGroups).toEqual([{ name: 'Groupe A', showTitle: false }]);
    });
  });

  it('ignore un profil inconnu', () => {
    expect(normalizeObservationProfile('autre')).toBeNull();
    expect(normalizeObservationProfile(1)).toBeNull();
  });

  describe('graphTimeRange', () => {
    it('rejette les plages invalides, nulles ou inversées', () => {
      expect(normalizeGraphTimeRange(null)).toBeNull();
      expect(normalizeGraphTimeRange([])).toBeNull();
      expect(normalizeGraphTimeRange({ start: 'x', end: '2020-01-01' })).toBeNull();
      expect(
        normalizeGraphTimeRange({ start: '2020-01-01T00:00:00Z', end: '2020-01-01T00:00:00Z' }),
      ).toBeNull();
      expect(
        normalizeGraphTimeRange({ start: '2021-01-01T00:00:00Z', end: '2020-01-01T00:00:00Z' }),
      ).toBeNull();
    });

    it('sérialise en ISO et revient à null pour tout afficher', () => {
      expect(
        serializeGraphTimeRange({ start: new Date(0), end: new Date(1000) }),
      ).toEqual({ start: '1970-01-01T00:00:00.000Z', end: '1970-01-01T00:00:01.000Z' });
      expect(serializeGraphTimeRange(null)).toBeNull();
      expect(serializeGraphTimeRange({ start: new Date(5), end: new Date(5) })).toBeNull();
    });
  });

  it('normalise unité, origine, hauteur et étiquettes', () => {
    expect(normalizeGraphAxisUnit('isoWeek')).toBe('isoWeek');
    expect(normalizeGraphAxisUnit('century')).toBe('auto');
    expect(normalizeGraphAxisOrigin('2006-02-30')).toBeNull();
    expect(normalizeGraphAxisOrigin('hier')).toBeNull();
    expect(normalizeGraphAxisOrigin('2006-01-01T12:00:00.000Z')).toBe('2006-01-01T12:00:00.000Z');
    expect(normalizeGraphFriezeHeight('26')).toBe(DEFAULT_GRAPH_FRIEZE_HEIGHT);
    expect(normalizeGraphFriezeHeight(Number.NaN)).toBe(DEFAULT_GRAPH_FRIEZE_HEIGHT);
    expect(normalizeGraphFriezeHeight(4)).toBe(12);
    expect(normalizeGraphFriezeHeight(200)).toBe(80);
    expect(normalizeGraphFriezeLabels('inside')).toBe('inside');
    expect(normalizeGraphFriezeLabels(true)).toBe('off');
  });

  it('normalise les groupes de catégories', () => {
    expect(normalizeCategoryGroups('Groupe')).toEqual([]);
    expect(
      normalizeCategoryGroups([
        { name: ' Groupe A ' },
        { name: 'Groupe A', showTitle: false },
        { name: '' },
        null,
        { name: 'Groupe B', showTitle: false },
      ]),
    ).toEqual([
      { name: 'Groupe A', showTitle: true },
      { name: 'Groupe B', showTitle: false },
    ]);
  });

  describe('helpers de protocole', () => {
    const category = {
      name: 'Catégorie',
      meta: { group: ' Groupe A ', explicitEnd: true },
      children: [
        { name: 'Obs 1', meta: null },
        { name: 'Fin · Catégorie', meta: { role: 'stateEnd' } },
      ],
    };

    it('repère l’observable de fin', () => {
      expect(isStateEndObservable(category.children[1])).toBe(true);
      expect(isStateEndObservable(category.children[0])).toBe(false);
      expect(isStateEndObservable(undefined)).toBe(false);
      expect(getStateEndObservable(category)?.name).toBe('Fin · Catégorie');
      expect(getStateEndObservable({ children: [{ meta: {} }] })).toBeNull();
      expect(getStateEndObservable({})).toBeNull();
    });

    it('lit le groupe et la fin explicite', () => {
      expect(getCategoryGroup(category)).toBe('Groupe A');
      expect(getCategoryGroup({ meta: { group: '  ' } })).toBeNull();
      expect(getCategoryGroup({ meta: null })).toBeNull();
      expect(hasExplicitStateEnd(category)).toBe(true);
      expect(hasExplicitStateEnd({ meta: { explicitEnd: 'true' } })).toBe(false);
    });
  });
});
