import { ref } from 'vue';
import { useEventPanel } from './use-event-panel';

const mockEvents = {
  available: ref(true),
  discreteLines: ref([{ categoryId: 'evt', name: 'Événements' }]),
  eventsOf: jest.fn(() => [{ readingRef: 'id:5', categoryId: 'evt', name: 'Appel', date: new Date(5) }]),
  findEvent: (ref: string) => mockEvents.eventsOf().find(({ readingRef }) => readingRef === ref),
  addEvent: jest.fn(async () => true),
  updateEvent: jest.fn(async () => true),
  deleteEvent: jest.fn(async () => true),
};
jest.mock('src/composables/use-event-editing', () => ({ useEventEditing: () => mockEvents }));
jest.mock('src/composables/use-observation', () => ({
  useObservation: () => ({
    sharedState: { currentObservation: { meta: {} } },
    protocol: { sharedState: { currentProtocol: null } },
    isChronometerMode: { value: false },
  }),
}));

const DATE = new Date(1000);

beforeEach(() => { jest.clearAllMocks(); mockEvents.available.value = true; });

it('ajout : se ferme seulement après l’écriture', async () => {
  const panel = useEventPanel();
  panel.create('evt', DATE, null, 'Rire');
  expect(panel.state).toMatchObject({ initialName: 'Rire', initialDate: DATE, readingRef: null });
  mockEvents.addEvent.mockResolvedValueOnce(false);
  await panel.submit({ categoryId: 'evt', name: 'Rire', date: DATE });
  expect(panel.state.line).not.toBeNull();
  expect(panel.state.busy).toBe(false);
  await panel.submit({ categoryId: 'evt', name: 'Rire', date: DATE });
  expect(panel.state.line).toBeNull();
});

it('correction et suppression d’un événement posé', async () => {
  const panel = useEventPanel();
  panel.edit('evt', 'id:5', null);
  expect(panel.state).toMatchObject({ initialName: 'Appel', readingRef: 'id:5' });
  await panel.submit({ categoryId: 'evt', name: 'Rire', date: DATE });
  expect(mockEvents.updateEvent).toHaveBeenCalledWith('id:5', { name: 'Rire', date: DATE });
  panel.edit('evt', 'id:5', null);
  await panel.remove();
  expect(mockEvents.deleteEvent).toHaveBeenCalledWith('id:5');
});

it('un seul panneau ouvert, tous écrans confondus', () => {
  const first = useEventPanel();
  const second = useEventPanel();
  first.create('evt', DATE, null);
  second.create('evt', DATE, null);
  expect(first.state.line).toBeNull();
  expect(second.state.line).not.toBeNull();
  second.close();
});

it('ligne ou relevé inconnu, ou écriture indisponible : ne s’ouvre pas', () => {
  const panel = useEventPanel();
  panel.create('autre', DATE, null);
  panel.edit('evt', 'id:9', null);
  mockEvents.available.value = false;
  panel.create('evt', DATE, null);
  expect(panel.state.line).toBeNull();
});
