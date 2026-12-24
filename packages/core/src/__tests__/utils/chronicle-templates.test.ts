import { DisplayModeEnum, ProtocolItemActionEnum } from '../../enums';
import { buildManualChronicleMeta, getNewCategoryDefaults, getNewItemColor } from '../../utils/chronicle-templates';

describe('buildManualChronicleMeta', () => {
  it('chronique classique : saisie manuelle et fin d’axe seulement', () => {
    expect(buildManualChronicleMeta()).toEqual({
      chronicleType: 'manual', entryMode: 'manual', endRequired: true,
    });
  });

  it('modèle Parcours : type déclaré et options générales, sans interface', () => {
    expect(buildManualChronicleMeta('parcours')).toEqual({
      chronicleType: 'parcours',
      entryMode: 'manual',
      endRequired: true,
      timeDisplayFormat: 'dateOnly',
      graphFriezeLabels: 'auto',
      graphFriezeHeight: 26,
      readingsView: 'ranges',
      newCategoryDefaults: { explicitEnd: true, displayMode: 'frieze' },
    });
  });
});

describe('getNewCategoryDefaults', () => {
  const parcours = buildManualChronicleMeta('parcours');

  it('pose les réglages de la chronique sur une catégorie continue', () => {
    expect(getNewCategoryDefaults(parcours, { meta: { group: 'Emploi' } })).toEqual({
      meta: { explicitEnd: true, group: 'Emploi' },
      graphPreferences: { displayMode: DisplayModeEnum.Frieze },
    });
  });

  it('garde un choix déjà fait', () => {
    const chosen = { meta: { explicitEnd: false }, graphPreferences: { displayMode: DisplayModeEnum.Normal } };
    expect(getNewCategoryDefaults(parcours, chosen)).toEqual(chosen);
  });

  it('ne pose rien sur une catégorie discrète, sans réglage ou avec un réglage invalide', () => {
    expect(getNewCategoryDefaults(parcours, { action: ProtocolItemActionEnum.Discrete })).toEqual({});
    expect(getNewCategoryDefaults({}, { meta: { group: 'A' } })).toEqual({ meta: { group: 'A' } });
    expect(getNewCategoryDefaults({ newCategoryDefaults: { explicitEnd: 'oui', displayMode: 'background' } }, {})).toEqual({});
  });
});

describe('getNewItemColor', () => {
  const items = [
    { type: 'category', graphPreferences: { color: '#0072b2' }, children: [
      { type: 'observable', graphPreferences: { color: '#e69f00' } },
      { type: 'observable', meta: { role: 'stateEnd' }, graphPreferences: { color: '#009e73' } },
    ] },
  ];

  it('donne une couleur de la palette encore libre', () => {
    // La couleur d'un observable de fin ne compte pas : le vert reste libre.
    expect(getNewItemColor(items)).toBe('#009e73');
    expect(getNewItemColor([])).toBe('#0072b2');
  });

  it('ne remplace pas une couleur choisie et ne colore pas un observable de fin', () => {
    expect(getNewItemColor(items, { graphPreferences: { color: '#123456' } })).toBeNull();
    expect(getNewItemColor(items, { meta: { role: 'stateEnd' } })).toBeNull();
  });
});
