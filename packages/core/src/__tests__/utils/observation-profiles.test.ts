import { DisplayModeEnum, ProtocolItemActionEnum, ReadingTypeEnum } from '../../enums';
import {
  buildApplyProfileMeta,
  buildApplyProfileMetaPatch,
  buildRemoveProfileMeta,
  isLiveRecordingInProgress,
  buildManualChronicleMeta,
  buildRemoveProfileMetaPatch,
  getNewCategoryDefaults,
  getNewItemColor,
  getObservationProfile,
  getProfileDefaults,
  isStateEndLikeName,
  isWhiteGraphColor,
  suggestStateEndObservable,
  withProfileDefaults,
} from '../../utils/observation-profiles';

describe('observation-profiles', () => {
  it('décrit le préréglage Parcours', () => {
    expect(getProfileDefaults('parcours')).toEqual({
      observationMeta: {
        profile: 'parcours',
        entryMode: 'manual',
        timeDisplayFormat: 'dateOnly',
        graphAxisUnit: 'year',
        graphFriezeLabels: 'auto',
        graphFriezeHeight: 26,
        readingsView: 'ranges',
        readingBounds: 'readings',
      },
      continuousCategory: {
        meta: { explicitEnd: true },
        graphPreferences: { displayMode: DisplayModeEnum.Frieze },
      },
      autoColorNewItems: true,
    });
  });

  describe('getNewItemColor', () => {
    const items = [
      { type: 'category', graphPreferences: { color: '#0072b2' }, children: [
        { type: 'observable', graphPreferences: { color: '#e69f00' } },
        { type: 'observable', meta: { role: 'stateEnd' }, graphPreferences: { color: '#009e73' } },
      ] },
    ];

    it('donne une couleur de la palette encore libre dans une chronique Parcours', () => {
      // La couleur d'un observable de fin ne compte pas : le vert reste libre.
      expect(getNewItemColor({ profile: 'parcours' }, items)).toBe('#009e73');
      expect(getNewItemColor({ profile: 'parcours' }, [])).toBe('#0072b2');
    });

    it('ne fait rien hors profil ni quand une couleur est déjà choisie', () => {
      expect(getNewItemColor({}, items)).toBeNull();
      expect(getNewItemColor({ profile: 'parcours' }, items, { color: '#123456' })).toBeNull();
    });
  });

  it('ne connaît pas les autres profils et renvoie une copie', () => {
    expect(getProfileDefaults(undefined)).toBeNull();
    expect(getProfileDefaults('autre')).toBeNull();
    const a = getProfileDefaults('parcours');
    if (a) a.observationMeta.graphFriezeHeight = 99;
    expect(getProfileDefaults('parcours')?.observationMeta.graphFriezeHeight).toBe(26);
  });

  it('lit le profil d’une chronique', () => {
    expect(getObservationProfile({ profile: 'parcours' })).toBe('parcours');
    expect(getObservationProfile({ profile: null })).toBeNull();
    expect(getObservationProfile(null)).toBeNull();
  });

  it('complète la meta de création sans écraser ce qui est fourni', () => {
    expect(withProfileDefaults({ entryMode: 'manual', graphFriezeHeight: 50 }, 'parcours')).toEqual({
      profile: 'parcours',
      entryMode: 'manual',
      timeDisplayFormat: 'dateOnly',
      graphAxisUnit: 'year',
      graphFriezeLabels: 'auto',
      graphFriezeHeight: 50,
      readingsView: 'ranges',
      readingBounds: 'readings',
    });
    expect(withProfileDefaults({ entryMode: 'manual' }, null)).toEqual({ entryMode: 'manual' });
  });

  it('écrit readingBounds = readings à la création de toute chronique manuelle', () => {
    expect(buildManualChronicleMeta()).toEqual({ entryMode: 'manual', readingBounds: 'readings' });
    expect(buildManualChronicleMeta('parcours')).toMatchObject({
      profile: 'parcours',
      entryMode: 'manual',
      readingBounds: 'readings',
    });
  });

  describe('getNewCategoryDefaults', () => {
    it('pose frise et fin explicite sur une catégorie continue d’une chronique Parcours', () => {
      expect(getNewCategoryDefaults({ profile: 'parcours' }, { action: ProtocolItemActionEnum.Continuous, meta: { group: 'Emploi' } }))
        .toEqual({
          meta: { explicitEnd: true, group: 'Emploi' },
          graphPreferences: { displayMode: DisplayModeEnum.Frieze },
        });
    });

    it('garde un réglage déjà fait', () => {
      expect(getNewCategoryDefaults({ profile: 'parcours' }, {
        meta: { explicitEnd: false },
        graphPreferences: { displayMode: DisplayModeEnum.Normal },
      })).toEqual({ meta: { explicitEnd: false }, graphPreferences: { displayMode: DisplayModeEnum.Normal } });
    });

    it('ne pose rien sur une catégorie discrète ni hors profil', () => {
      expect(getNewCategoryDefaults({ profile: 'parcours' }, { action: ProtocolItemActionEnum.Discrete })).toEqual({});
      expect(getNewCategoryDefaults({}, { action: ProtocolItemActionEnum.Continuous, meta: { group: 'A' } }))
        .toEqual({ meta: { group: 'A' } });
    });
  });

  it('applique explicitement ou retire le profil', () => {
    expect(buildApplyProfileMetaPatch('parcours')).toEqual(getProfileDefaults('parcours')?.observationMeta);
    expect(buildApplyProfileMetaPatch('inconnu')).toBeNull();
    expect(buildRemoveProfileMetaPatch()).toEqual({ profile: null });
  });

  describe('profilePrevious', () => {
    const before = {
      entryMode: 'chronometer',
      timeDisplayFormat: 'full',
      graphFriezeHeight: 60,
      uiScale: 1.2,
    };

    it('sauvegarde la valeur précédente de chaque clé écrasée, null si absente', () => {
      const applied = buildApplyProfileMeta(before, 'parcours');
      expect(applied).toMatchObject({
        profile: 'parcours',
        entryMode: 'manual',
        readingBounds: 'readings',
        uiScale: 1.2,
        profilePrevious: {
          profile: null,
          entryMode: 'chronometer',
          timeDisplayFormat: 'full',
          graphAxisUnit: null,
          graphFriezeLabels: null,
          graphFriezeHeight: 60,
          readingsView: null,
          readingBounds: null,
        },
      });
      expect(buildApplyProfileMeta(before, 'inconnu')).toBeNull();
    });

    it('rétablit au retrait les valeurs sauvegardées et retire profilePrevious', () => {
      const restored = buildRemoveProfileMeta(buildApplyProfileMeta(before, 'parcours'));
      expect(restored).toEqual({ ...before, profile: null });
    });

    it('sans sauvegarde, ne remet que le profil à vide', () => {
      expect(buildRemoveProfileMeta({ profile: 'parcours', entryMode: 'manual', graphAxisUnit: 'year' }))
        .toEqual({ profile: null, entryMode: 'manual', graphAxisUnit: 'year' });
    });
  });

  it('repère un enregistrement en direct en cours, jamais en saisie manuelle', () => {
    const open = [{ type: ReadingTypeEnum.START, dateTime: new Date('2026-01-01T10:00:00Z'), name: 'Début' }];
    const closed = [...open, { type: ReadingTypeEnum.STOP, dateTime: new Date('2026-01-01T11:00:00Z'), name: 'Fin' }];
    expect(isLiveRecordingInProgress({}, open)).toBe(true);
    expect(isLiveRecordingInProgress({}, closed)).toBe(false);
    expect(isLiveRecordingInProgress({ entryMode: 'manual' }, open)).toBe(false);
  });

  describe('suggestStateEndObservable', () => {
    it.each(['Fin', 'fin de contrat', 'Vide', 'Aucun poste', 'aucune', 'Fin·X', 'End'])('reconnaît le nom %p', (name) => {
      expect(isStateEndLikeName(name)).toBe(true);
    });

    it.each(['Finance', 'Infirmière', 'Vidéo', '', null])('ignore le nom %p', (name) => {
      expect(isStateEndLikeName(name)).toBe(false);
    });

    it.each(['#fff', '#FFFFFF', 'white', 'rgb(255, 255, 255)'])('reconnaît le blanc %p', (color) => {
      expect(isWhiteGraphColor(color)).toBe(true);
    });

    it.each(['#fafafa', '#000', '', undefined])('ignore la couleur %p', (color) => {
      expect(isWhiteGraphColor(color)).toBe(false);
    });

    it('préfère le nom, puis la couleur blanche', () => {
      const white = { name: 'Pause', graphPreferences: { color: '#ffffff' } };
      const named = { name: 'Aucun' };
      expect(suggestStateEndObservable({ children: [white, named, { name: 'Poste' }] })).toBe(named);
      expect(suggestStateEndObservable({ children: [{ name: 'Poste' }, white] })).toBe(white);
      expect(suggestStateEndObservable({ children: [{ name: 'Poste' }] })).toBeNull();
    });

    it('ne propose rien si la catégorie a déjà une fin ou est discrète', () => {
      expect(suggestStateEndObservable({ children: [{ name: 'Fin · A', meta: { role: 'stateEnd' } }, { name: 'Vide' }] })).toBeNull();
      expect(suggestStateEndObservable({ action: 'discrete', children: [{ name: 'Vide' }] })).toBeNull();
    });
  });
});
