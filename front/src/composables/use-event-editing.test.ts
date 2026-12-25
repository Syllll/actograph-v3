/**
 * @jest-environment jsdom
 * @jest-environment-options {"customExportConditions":["node","node-addons"]}
 */
import { useEventEditing } from './use-event-editing';

const mockAddCategory = jest.fn(async () => true);
const mockAddObservable = jest.fn(async () => true);
const mockApply = jest.fn(async (_operations: unknown) => undefined);
const mockProposeStartMove = jest.fn(async () => undefined);
const mockReadings = [
  { id: 1, type: 'start', name: 'Début', dateTime: new Date('2000-01-01T10:00:00.000Z') },
  { id: 5, type: 'data', name: 'Naissance', dateTime: new Date('2001-03-01T10:00:00.000Z') },
];
const mockProtocol = {
  _items: [
    { id: 'evt', name: 'Événements', type: 'category', action: 'discrete',
      graphPreferences: { displayMode: 'verticalLine' }, children: [{ id: 'n', name: 'Naissance', type: 'observable' }] },
    { id: 'disc', name: 'Ponctuel', type: 'category', action: 'discrete', children: [] },
    { id: 'poste', name: 'Poste', type: 'category', action: 'continuous',
      graphPreferences: { displayMode: 'verticalLine' }, children: [] },
  ],
};
jest.mock('src/composables/graph-tools/use-readings-batch', () => ({
  summarizeBatch: (code: string) => ({ code }),
  useReadingsBatch: () => ({
    commit: async (plan: () => { operations: unknown[] }) => {
      await mockApply(plan().operations);
      return { ok: true, entryId: 'action' };
    },
    withStartMove: jest.fn(),
  }),
}));
jest.mock('src/composables/use-observation', () => ({
  useObservation: () => ({
    sharedState: { currentObservation: { id: 1 } },
    protocol: { sharedState: { currentProtocol: mockProtocol } },
    readings: {
      sharedState: { currentReadings: mockReadings },
    },
  }),
}));
jest.mock('src/composables/use-protocol-editing', () => ({
  useProtocolEditing: () => ({ addCategory: mockAddCategory, addObservable: mockAddObservable }),
}));
const mockAvailable = { value: true };
jest.mock('src/composables/use-plot-editing-availability', () => ({
  usePlotEditingAvailability: () => ({ enabled: mockAvailable }),
}));
jest.mock('src/composables/use-chronicle-start', () => ({
  useChronicleStart: () => ({ proposeStartMove: mockProposeStartMove }),
}));

beforeEach(() => {
  jest.clearAllMocks();
  mockAvailable.value = true;
});
const date = new Date('2015-06-01T10:00:00.000Z');

describe('useEventEditing', () => {
  it('lignes d’événements : catégories ponctuelles en trait vertical seulement', () => {
    expect(useEventEditing().eventLines.value).toEqual([
      { categoryId: 'evt', categoryName: 'Événements', observableNames: ['Naissance'], acrossGraph: true },
    ]);
  });

  it('acrossGraph : un trait vertical sans cible seulement', () => {
    const vertical = { type: 'category', action: 'discrete', children: [] };
    const added = [
      { ...vertical, id: 'sur-ligne', name: 'Sur une ligne',
        graphPreferences: { displayMode: 'verticalLine', supportCategoryId: 'poste' } },
      { ...vertical, id: 'sur-groupe', name: 'Sur un groupe',
        graphPreferences: { displayMode: 'verticalLine', supportGroupName: 'Emploi' } },
    ];
    mockProtocol._items.push(...(added as never[]));
    try {
      expect(useEventEditing().discreteLines.value.map((line) => [line.categoryId, line.acrossGraph]))
        .toEqual([['evt', true], ['disc', false], ['sur-ligne', false], ['sur-groupe', false]]);
    } finally {
      mockProtocol._items.splice(-added.length);
    }
  });

  it('catégorie ponctuelle sans trait vertical : pas une ligne d’événements, mais ses événements s’éditent', async () => {
    const editing = useEventEditing();
    expect(editing.discreteLines.value.map((line) => line.categoryId)).toEqual(['evt', 'disc']);
    await expect(editing.addEvent({ categoryId: 'disc', name: 'Coup', date })).resolves.toBe(true);
  });

  it('crée une ligne d’événements discrète en trait vertical', async () => {
    await useEventEditing().addEventLine('Événements');
    expect(mockAddCategory).toHaveBeenCalledWith({
      name: 'Événements', action: 'discrete', graphPreferences: { displayMode: 'verticalLine' },
    });
  });

  it('intitulé connu : écrit le relevé et propose de reculer le début', async () => {
    await expect(useEventEditing().addEvent({ categoryId: 'evt', name: ' Naissance ', date })).resolves.toBe(true);
    expect(mockAddObservable).not.toHaveBeenCalled();
    expect(mockApply).toHaveBeenCalledWith([
      { type: 'create', key: 'event', reading: { type: 'data', name: 'Naissance', dateTime: date } },
    ]);
    expect(mockProposeStartMove).toHaveBeenCalledWith(date, expect.any(Function));
  });

  it('intitulé nouveau : crée l’observable d’abord ; refus : rien n’est écrit', async () => {
    await useEventEditing().addEvent({ categoryId: 'evt', name: 'Concours', date });
    expect(mockAddObservable).toHaveBeenCalledWith('evt', { name: 'Concours' });
    expect(mockApply).toHaveBeenCalledTimes(1);
    mockAddObservable.mockResolvedValueOnce(false);
    await expect(useEventEditing().addEvent({ categoryId: 'evt', name: 'Autre', date })).resolves.toBe(false);
    expect(mockApply).toHaveBeenCalledTimes(1);
  });

  it('ligne inconnue, intitulé vide ou date invalide : rien', async () => {
    const editing = useEventEditing();
    await expect(editing.addEvent({ categoryId: 'inconnue', name: 'x', date })).resolves.toBe(false);
    await expect(editing.addEvent({ categoryId: 'evt', name: ' ', date })).resolves.toBe(false);
    await expect(editing.addEvent({ categoryId: 'evt', name: 'x', date: new Date('nope') })).resolves.toBe(false);
    expect(mockApply).not.toHaveBeenCalled();
  });

  it('événements posés : retrouvés par leur relevé, corrigés et supprimés', async () => {
    const editing = useEventEditing();
    expect(editing.eventsOf('evt')).toEqual([
      { readingRef: 'id:5', categoryId: 'evt', name: 'Naissance', date: new Date('2001-03-01T10:00:00.000Z') },
    ]);
    await expect(editing.updateEvent('id:5', { name: 'Naissance', date })).resolves.toBe(true);
    expect(mockApply).toHaveBeenLastCalledWith([{ type: 'update', readingId: 'id:5', patch: { dateTime: date } }]);
    expect(mockProposeStartMove).toHaveBeenCalledWith(date, expect.any(Function));
    await expect(editing.updateEvent('id:5', { name: 'Baptême', date: new Date('2001-03-01T10:00:00.000Z') })).resolves.toBe(true);
    expect(mockAddObservable).toHaveBeenCalledWith('evt', { name: 'Baptême' });
    expect(mockApply).toHaveBeenLastCalledWith([{ type: 'update', readingId: 'id:5', patch: { name: 'Baptême' } }]);
    await expect(editing.deleteEvent('id:5')).resolves.toBe(true);
    expect(mockApply).toHaveBeenLastCalledWith([{ type: 'delete', readingId: 'id:5' }]);
  });

  it('édition indisponible (chronique en direct, lecture seule) : rien n’est écrit', async () => {
    mockAvailable.value = false;
    const editing = useEventEditing();
    await expect(editing.addEventLine('Événements')).resolves.toBe(false);
    await expect(editing.addEvent({ categoryId: 'evt', name: 'Naissance', date })).resolves.toBe(false);
    await expect(editing.updateEvent('id:5', { name: 'Autre', date })).resolves.toBe(false);
    await expect(editing.deleteEvent('id:5')).resolves.toBe(false);
    expect(mockAddCategory).not.toHaveBeenCalled();
    expect(mockApply).not.toHaveBeenCalled();
  });
});
