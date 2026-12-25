import { ref } from 'vue';
import { eventPreview, useEventPanel } from './use-event-panel';

const mockEvents = {
  available: ref(true),
  discreteLines: ref([
    { categoryId: 'evt', categoryName: 'Événements', acrossGraph: true },
    { categoryId: 'pts', categoryName: 'Points', acrossGraph: false },
  ]),
  eventLines: ref<{ categoryId: string; categoryName: string }[]>([]),
  addEventLine: jest.fn(async (name: string) => {
    mockEvents.eventLines.value = [{ categoryId: 'new', categoryName: name }];
    return true;
  }),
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

beforeEach(() => {
  jest.clearAllMocks();
  mockEvents.available.value = true;
  mockEvents.eventLines.value = [];
});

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

describe('premier événement', () => {
  const event = { categoryId: '', name: 'Rire', date: DATE };

  it('annulé : rien n’est écrit', () => {
    const panel = useEventPanel();
    panel.createFirst('Événements', null);
    expect(panel.state.line).toMatchObject({ categoryId: '', categoryName: 'Événements', acrossGraph: true });
    panel.close();
    expect(mockEvents.addEventLine).not.toHaveBeenCalled();
    expect(mockEvents.addEvent).not.toHaveBeenCalled();
  });

  it('validé : la ligne d’abord, puis l’événement dans cette ligne', async () => {
    const panel = useEventPanel();
    panel.createFirst('Événements', null);
    await panel.submit(event);
    expect(mockEvents.addEventLine).toHaveBeenCalledWith('Événements');
    expect(mockEvents.addEvent).toHaveBeenCalledWith({ ...event, categoryId: 'new' });
    expect(mockEvents.addEventLine.mock.invocationCallOrder[0])
      .toBeLessThan(mockEvents.addEvent.mock.invocationCallOrder[0]);
    expect(panel.state.line).toBeNull();
  });

  it('ligne refusée : pas d’événement, le panneau reste', async () => {
    const panel = useEventPanel();
    panel.createFirst('Événements', null);
    mockEvents.addEventLine.mockResolvedValueOnce(false);
    await panel.submit(event);
    expect(mockEvents.addEvent).not.toHaveBeenCalled();
    expect(panel.state.line).not.toBeNull();
    panel.close();
  });

  it('événement refusé : le nouvel essai va dans la ligne déjà créée', async () => {
    const panel = useEventPanel();
    panel.createFirst('Événements', null);
    mockEvents.addEvent.mockResolvedValueOnce(false);
    await panel.submit(event);
    expect(panel.state.line?.categoryId).toBe('new');
    // Le panneau rend alors la catégorie de sa ligne.
    await panel.submit({ ...event, categoryId: 'new' });
    expect(mockEvents.addEventLine).toHaveBeenCalledTimes(1);
    expect(mockEvents.addEvent).toHaveBeenLastCalledWith({ ...event, categoryId: 'new' });
    expect(panel.state.line).toBeNull();
  });
});

describe('aperçu sur le graphe', () => {
  it('la date saisie, puis rien après la fermeture', () => {
    const panel = useEventPanel();
    panel.create('evt', null, null);
    panel.setPreview(DATE);
    expect(eventPreview.value).toEqual(DATE);
    panel.close();
    expect(eventPreview.value).toBeNull();
    panel.setPreview(DATE);
    expect(eventPreview.value).toBeNull();
  });

  it('nul si l’événement n’est pas un trait sur tout le graphe', () => {
    const panel = useEventPanel();
    panel.create('evt', null, null);
    panel.setPreview(DATE);
    panel.create('pts', null, null);
    panel.setPreview(DATE);
    expect(eventPreview.value).toBeNull();
    panel.close();
  });

  it('fermer un panneau déjà remplacé garde l’aperçu du suivant', () => {
    const first = useEventPanel();
    const second = useEventPanel();
    first.create('evt', null, null);
    second.create('evt', null, null);
    second.setPreview(DATE);
    first.close();
    expect(eventPreview.value).toEqual(DATE);
    second.close();
  });
});
