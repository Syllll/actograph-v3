/**
 * @jest-environment jsdom
 * @jest-environment-options {"customExportConditions":["node","node-addons"]}
 */
import { reactive } from 'vue';
import { useAttachVideo } from './use-attach-video';

const mockNotify = jest.fn();
const mockUpdate = jest.fn();
const mockState = reactive({
  sharedState: {
    currentObservation: null as Record<string, any> | null,
    readOnlyObservation: null,
    isPlaying: false,
    startTime: null as number | null,
    elapsedTime: 0,
  },
  readings: { sharedState: { currentReadings: [] as unknown[] } },
  methods: { updateObservation: (id: number, data: unknown) => mockUpdate(id, data), ensureManualStart: jest.fn() },
});
jest.mock('vue-i18n', () => ({ useI18n: () => ({ t: (key: string) => key }) }));
jest.mock('quasar', () => ({ useQuasar: () => ({ notify: mockNotify }) }));
jest.mock('src/composables/use-observation', () => ({ useObservation: () => mockState }));
jest.mock('src/composables/use-window-sync', () => ({ useWindowSync: () => ({ canEdit: () => true }) }));

const showOpenDialog = jest.fn();
const discardMediaFile = jest.fn();
beforeEach(() => {
  jest.clearAllMocks();
  mockUpdate.mockResolvedValue({});
  showOpenDialog.mockResolvedValue({ canceled: false, filePaths: ['/a.mp4'] });
  window.api = { showOpenDialog, discardMediaFile } as unknown as typeof window.api;
  Object.assign(mockState.sharedState, {
    currentObservation: { id: 7, mode: 'chronometer', meta: {} }, isPlaying: false, startTime: null, elapsedTime: 0,
  });
});
afterEach(() => { delete (window as { api?: unknown }).api; });

it('joint le fichier par la conversion vers le type vidéo', async () => {
  const onBusy = jest.fn();
  await useAttachVideo().attachVideo(onBusy);
  expect(mockUpdate).toHaveBeenCalledWith(7, {
    videoPath: '/a.mp4', meta: { chronicleType: 'video', interface: null, entryMode: null },
  });
  expect(onBusy.mock.calls).toEqual([[true], [false]]);
  expect(mockNotify).not.toHaveBeenCalled();
});

it('refuse une fois l’enregistrement commencé, avant même de choisir un fichier', async () => {
  mockState.sharedState.elapsedTime = 3;
  const { canAttachVideo, attachVideo } = useAttachVideo();
  expect(canAttachVideo.value).toBe(false);
  await attachVideo();
  expect(showOpenDialog).not.toHaveBeenCalled();
  expect(mockNotify).toHaveBeenCalledWith(expect.objectContaining({
    caption: 'chronicleTypes.convert.blockers.videoRecordingStarted',
  }));
});

it('l’enregistrement démarre pendant le choix : refus, fichier rendu', async () => {
  showOpenDialog.mockImplementation(async () => {
    mockState.sharedState.isPlaying = true;
    return { canceled: false, filePaths: ['/a.mp4'] };
  });
  await useAttachVideo().attachVideo();
  expect(mockUpdate).not.toHaveBeenCalled();
  expect(mockNotify).toHaveBeenCalledWith(expect.objectContaining({ type: 'warning' }));
  expect(discardMediaFile).toHaveBeenCalledWith('/a.mp4');
});

it('une autre chronique est ouverte pendant le choix : rien n’est joint', async () => {
  showOpenDialog.mockImplementation(async () => {
    mockState.sharedState.currentObservation = { id: 8, mode: 'chronometer', meta: {} };
    return { canceled: false, filePaths: ['/a.mp4'] };
  });
  await useAttachVideo().attachVideo();
  expect(mockUpdate).not.toHaveBeenCalled();
  expect(discardMediaFile).toHaveBeenCalledWith('/a.mp4');
});

it('erreur d’enregistrement : notifiée, fichier rendu', async () => {
  jest.spyOn(console, 'error').mockImplementationOnce(() => undefined);
  mockUpdate.mockRejectedValue(new Error('Réseau'));
  await useAttachVideo().attachVideo();
  expect(mockNotify).toHaveBeenCalledWith(expect.objectContaining({ type: 'negative', caption: 'Réseau' }));
  expect(discardMediaFile).toHaveBeenCalledWith('/a.mp4');
});
