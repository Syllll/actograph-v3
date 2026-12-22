/** @jest-environment jsdom */
import { reactive } from 'vue';
import { useProtocol } from '../composables/use-observation/use-protocol';
import { protocolService, ProtocolItemActionEnum, ProtocolItemTypeEnum } from '@services/observations/protocol.service';

jest.mock('@services/observations/protocol.service', () => ({
  ...jest.requireActual('@services/observations/protocol.service'),
  protocolService: {
    addCategory: jest.fn().mockResolvedValue({ id: 'c1' }),
    addObservable: jest.fn().mockResolvedValue({}),
    findOneFromObservationId: jest.fn().mockResolvedValue({ id: 3, _items: [] }),
  },
}));

const setup = (meta: Record<string, unknown> | null) => {
  const shared = reactive({ currentObservation: { id: 9, name: 'Chronique inventée', meta } });
  const protocol = useProtocol({ sharedStateFromObservation: shared });
  protocol.sharedState.currentProtocol = { id: 3, _items: [] } as never;
  return protocol;
};

beforeEach(() => jest.clearAllMocks());

describe('nouvelle catégorie et profil de la chronique', () => {
  it('ne change rien dans une chronique classique', async () => {
    await setup({ entryMode: 'manual' }).methods.addCategory({
      protocolId: 3, name: 'Poste', action: ProtocolItemActionEnum.Continuous, type: ProtocolItemTypeEnum.Category,
    });
    expect(protocolService.addCategory).toHaveBeenCalledWith({ protocolId: 3, name: 'Poste', action: 'continuous' });
  });

  it('pose frise et fin explicite sur une catégorie continue d’une chronique Parcours', async () => {
    await setup({ profile: 'parcours' }).methods.addCategory({
      protocolId: 3, name: 'Poste', action: ProtocolItemActionEnum.Continuous, type: ProtocolItemTypeEnum.Category, meta: { group: 'Emploi' },
    });
    expect(protocolService.addCategory).toHaveBeenCalledWith({
      protocolId: 3, name: 'Poste', action: 'continuous',
      meta: { explicitEnd: true, group: 'Emploi' },
      graphPreferences: { displayMode: 'frieze', color: '#0072b2' },
    });
  });

  it('garde le choix fait à la création et ne touche pas une catégorie discrète', async () => {
    const protocol = setup({ profile: 'parcours' });
    await protocol.methods.addCategory({
      protocolId: 3, name: 'Poste', type: ProtocolItemTypeEnum.Category, meta: { explicitEnd: false },
    });
    expect(protocolService.addCategory).toHaveBeenLastCalledWith(expect.objectContaining({ meta: { explicitEnd: false } }));
    await protocol.methods.addCategory({
      protocolId: 3, name: 'Faits', action: ProtocolItemActionEnum.Discrete, type: ProtocolItemTypeEnum.Category,
    });
    expect(protocolService.addCategory).toHaveBeenLastCalledWith({
      protocolId: 3, name: 'Faits', action: 'discrete', graphPreferences: { color: '#0072b2' },
    });
  });
});

describe('couleurs des nouveaux éléments', () => {
  it('donne une couleur libre de la palette dans une chronique Parcours, sans toucher aux existantes', async () => {
    const protocol = setup({ profile: 'parcours' });
    const items = [
      { id: 'c1', name: 'Poste', type: 'category', graphPreferences: { color: '#0072b2' }, children: [
        { id: 'o1', name: 'Cheffe', type: 'observable', graphPreferences: { color: '#e69f00' } },
      ] },
    ];
    protocol.sharedState.currentProtocol = { id: 3, _items: items } as never;
    await protocol.methods.addObservable({
      protocolId: 3, parentId: 'c1', name: 'Adjointe', type: ProtocolItemTypeEnum.Observable,
    });
    expect(protocolService.addObservable).toHaveBeenLastCalledWith(expect.objectContaining({
      name: 'Adjointe', graphPreferences: { color: '#009e73' },
    }));
    expect(items[0].children[0].graphPreferences.color).toBe('#e69f00');
    // Couleur choisie par l'utilisatrice : gardée.
    await protocol.methods.addObservable({
      protocolId: 3, parentId: 'c1', name: 'Stagiaire', type: ProtocolItemTypeEnum.Observable,
      graphPreferences: { color: '#123456' },
    });
    expect(protocolService.addObservable).toHaveBeenLastCalledWith(expect.objectContaining({
      graphPreferences: { color: '#123456' },
    }));
  });

  it('ne colore rien dans une chronique classique', async () => {
    await setup({ entryMode: 'manual' }).methods.addObservable({
      protocolId: 3, parentId: 'c1', name: 'Adjointe', type: ProtocolItemTypeEnum.Observable,
    });
    expect(protocolService.addObservable).toHaveBeenLastCalledWith({
      protocolId: 3, parentId: 'c1', name: 'Adjointe', type: 'observable',
    });
  });
});
