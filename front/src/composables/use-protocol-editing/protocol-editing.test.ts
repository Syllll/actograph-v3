/**
 * @jest-environment jsdom
 * @jest-environment-options {"customExportConditions":["node","node-addons"]}
 *
 * `useProtocolEditing` sans écran : par défaut il édite la copie partagée du
 * protocole, et deux instances partagent les mêmes services.
 */
import { reactive } from 'vue';
import { useProtocolEditing } from './index';

const mockNotify = jest.fn();
type Item = Record<string, any>;
const mockObservation = reactive({
  sharedState: { currentObservation: null as Item | null },
  protocol: {
    sharedState: { currentProtocol: null as Item | null },
    methods: { editProtocolItem: jest.fn(), addCategory: jest.fn(), addObservable: jest.fn(), loadProtocol: jest.fn() },
  },
  readings: { methods: { applyServerReadingsRename: jest.fn() } },
});
jest.mock('quasar', () => ({ useQuasar: () => ({ notify: mockNotify }) }));
jest.mock('vue-i18n', () => ({ useI18n: () => ({ t: (key: string) => key }) }));
jest.mock('src/composables/use-observation', () => ({ useObservation: () => mockObservation }));
jest.mock('@services/observations/index.service', () => ({ observationService: { update: jest.fn() } }));
const mockWaitSync = jest.fn(async () => undefined);
jest.mock('src/composables/use-observation/use-readings', () => ({
  waitForPendingReadingSynchronization: () => mockWaitSync(),
}));
jest.mock('@services/observations/protocol.service', () => ({
  ...jest.requireActual('@services/observations/protocol.service'),
  protocolService: {},
}));

const cat = (id: string, children: Item[], meta: Item = {}): Item =>
  ({ id, name: id, type: 'category', action: 'continuous', meta, children });
const obs = (id: string): Item => ({ id, name: id, type: 'observable' });

beforeEach(() => {
  jest.clearAllMocks();
  mockObservation.sharedState.currentObservation = { id: 1, meta: { newCategoryDefaults: { explicitEnd: true } } };
  mockObservation.protocol.sharedState.currentProtocol = {
    id: 9, _items: [cat('a', [obs('a1'), obs('a2')], { group: 'G' }), cat('b', [obs('b1')], { group: 'G' })],
  };
  mockObservation.protocol.methods.editProtocolItem.mockResolvedValue(undefined);
  mockObservation.protocol.methods.addCategory.mockResolvedValue(undefined);
});

it('édite la copie partagée par défaut et prévient l’écran après une écriture', async () => {
  const onChanged = jest.fn();
  const editing = useProtocolEditing({ onChanged });
  expect(editing.defaultExplicitEnd.value).toBe(true);
  expect(editing.categoryGroupNames.value).toEqual(['G']);
  await editing.moveCategory(mockObservation.protocol.sharedState.currentProtocol!._items[0], 1);
  expect(mockObservation.protocol.methods.editProtocolItem).toHaveBeenCalledWith({ id: 'a', protocolId: 9, type: 'category', order: 1 });
  expect(onChanged).toHaveBeenCalledWith({});
  await editing.moveObservable(mockObservation.protocol.sharedState.currentProtocol!._items[0].children[0], 1);
  expect(onChanged).toHaveBeenLastCalledWith({ categoryId: 'a' });
  expect(editing.busy.movingObservable).toBe(false);
});

it('ajoute une catégorie à la fin, avec les réglages de la chronique', async () => {
  const editing = useProtocolEditing();
  await expect(editing.addCategory({ name: 'c', action: 'continuous' as never, group: 'G' })).resolves.toBe(true);
  expect(mockObservation.protocol.methods.addCategory).toHaveBeenCalledWith({
    protocolId: 9, name: 'c', description: undefined, order: 2, action: 'continuous', type: 'category',
    meta: { group: 'G', explicitEnd: false },
  });
});

it('deux instances : verrous séparés, mêmes services', async () => {
  const first = useProtocolEditing();
  const second = useProtocolEditing();
  let release: () => void = () => undefined;
  mockObservation.protocol.methods.editProtocolItem.mockImplementationOnce(() => new Promise<void>((resolve) => { release = resolve; }));
  const pending = first.moveCategory(mockObservation.protocol.sharedState.currentProtocol!._items[1], -1);
  expect(first.busy.movingCategory).toBe(true);
  expect(second.busy.movingCategory).toBe(false);
  release();
  await pending;
  expect(first.busy.movingCategory).toBe(false);
});

it('sans protocole, aucune écriture', async () => {
  mockObservation.protocol.sharedState.currentProtocol = null;
  const editing = useProtocolEditing();
  await expect(editing.addCategory({ name: 'c', action: 'continuous' as never })).resolves.toBe(false);
  await expect(editing.addObservable('a', { name: 'x' })).resolves.toBe(false);
  expect(mockObservation.protocol.methods.addCategory).not.toHaveBeenCalled();
});

it('ajoute une catégorie avec des préférences graphiques (ligne d’événements)', async () => {
  const editing = useProtocolEditing();
  await editing.addCategory({
    name: 'Événements', action: 'discrete' as never, graphPreferences: { displayMode: 'verticalLine' as never },
  });
  expect(mockObservation.protocol.methods.addCategory).toHaveBeenCalledWith(expect.objectContaining({
    name: 'Événements', action: 'discrete', graphPreferences: { displayMode: 'verticalLine' },
  }));
});

describe('updateCategory', () => {
  it('renomme sans toucher au groupe ni envoyer de meta', async () => {
    const onChanged = jest.fn();
    const editing = useProtocolEditing({ onChanged });
    await expect(editing.updateCategory('a', { name: ' Emploi ' })).resolves.toBe(true);
    expect(mockObservation.protocol.methods.editProtocolItem).toHaveBeenCalledWith({
      id: 'a', protocolId: 9, name: 'Emploi', type: 'category',
    });
    expect(onChanged).toHaveBeenCalledWith({ categoryId: 'a' });
  });

  it('change de groupe en gardant le reste du meta ; null : sans groupe', async () => {
    mockObservation.protocol.sharedState.currentProtocol!._items[0].meta = { group: 'G', explicitEnd: true };
    const editing = useProtocolEditing();
    await editing.updateCategory('a', { group: 'H' });
    expect(mockObservation.protocol.methods.editProtocolItem).toHaveBeenLastCalledWith({
      id: 'a', protocolId: 9, name: 'a', type: 'category', meta: { group: 'H', explicitEnd: true },
    });
    await editing.updateCategory('b', { group: null });
    expect(mockObservation.protocol.methods.editProtocolItem).toHaveBeenLastCalledWith(
      expect.objectContaining({ id: 'b', meta: { group: null } }));
  });

  it('nom vide ou inchangé : aucune écriture', async () => {
    const editing = useProtocolEditing();
    await expect(editing.updateCategory('a', { name: '  ' })).resolves.toBe(false);
    await expect(editing.updateCategory('a', { name: 'a', group: 'G' })).resolves.toBe(false);
    await expect(editing.updateCategory('zz', { name: 'x' })).resolves.toBe(false);
    expect(mockObservation.protocol.methods.editProtocolItem).not.toHaveBeenCalled();
  });

  it('avec un observable de fin : synchronise d’abord, puis reflète le renommage dans les relevés', async () => {
    const end = { id: 'e', name: 'Fin · a', type: 'observable', meta: { role: 'stateEnd' } };
    mockObservation.protocol.sharedState.currentProtocol!._items[0].children.push(end);
    mockObservation.protocol.methods.editProtocolItem.mockImplementationOnce(async () => {
      mockObservation.protocol.sharedState.currentProtocol!._items[0].children[2] = { ...end, name: 'Fin · Emploi' };
    });
    const editing = useProtocolEditing();
    await editing.updateCategory('a', { name: 'Emploi' });
    expect(mockWaitSync).toHaveBeenCalled();
    expect(mockObservation.readings.methods.applyServerReadingsRename).toHaveBeenCalledWith('Fin · a', 'Fin · Emploi');
  });
});

describe('placeCategory', () => {
  const edit = () => mockObservation.protocol.methods.editProtocolItem;
  beforeEach(() => {
    mockObservation.protocol.sharedState.currentProtocol!._items = [
      cat('a', [], { group: 'G' }), cat('b', [], { group: 'G' }),
      cat('c', [], { group: 'H', explicitEnd: true }), cat('d', []),
    ];
  });

  it('même groupe : le rang seul, compté sans la ligne déplacée', async () => {
    const onChanged = jest.fn();
    await expect(useProtocolEditing({ onChanged }).placeCategory('a', 'b', 'after')).resolves.toBe(true);
    expect(edit()).toHaveBeenCalledWith({ id: 'a', protocolId: 9, type: 'category', order: 1 });
    expect(onChanged).toHaveBeenCalledWith({ categoryId: 'a' });
  });

  it('autre groupe : rang et groupe en une écriture, le reste du meta gardé', async () => {
    await useProtocolEditing().placeCategory('c', 'a', 'before');
    expect(edit()).toHaveBeenCalledTimes(1);
    expect(edit()).toHaveBeenCalledWith({
      id: 'c', protocolId: 9, type: 'category', order: 0, meta: { group: 'G', explicitEnd: true },
    });
  });

  it('vers une ligne sans grande catégorie : sans groupe', async () => {
    await useProtocolEditing().placeCategory('a', 'd', 'after');
    expect(edit()).toHaveBeenCalledWith(expect.objectContaining({ id: 'a', order: 3, meta: { group: null } }));
  });

  it('aucun changement : aucune écriture', async () => {
    const editing = useProtocolEditing();
    await expect(editing.placeCategory('a', 'b', 'before')).resolves.toBe(false);
    await expect(editing.placeCategory('b', 'a', 'after')).resolves.toBe(false);
    await expect(editing.placeCategory('a', 'a', 'after')).resolves.toBe(false);
    await expect(editing.placeCategory('a', 'zz', 'after')).resolves.toBe(false);
    expect(edit()).not.toHaveBeenCalled();
  });

  it('écriture refusée : notifiée, et un nouvel essai reste possible', async () => {
    jest.spyOn(console, 'error').mockImplementationOnce(() => undefined);
    edit().mockRejectedValueOnce(new Error('refus'));
    const editing = useProtocolEditing();
    await expect(editing.placeCategory('a', 'd', 'after')).resolves.toBe(false);
    expect(mockNotify).toHaveBeenCalledWith({ type: 'negative', message: 'protocolUi.moveCategoryFailed' });
    expect(editing.busy.movingCategory).toBe(false);
  });
});
