/** @jest-environment jsdom */
import { useChronicleActions } from './index';

const mockCreateDialog = jest.fn();
const mockSaveAs = jest.fn();
const mockNotify = jest.fn();
const mockSettle = jest.fn();
const mockMetaIdle = jest.fn();
const mockLeave = jest.fn();
const mockObservation = {
  sharedState: {
    currentObservation: null as { id: number; name: string } | null,
    isPlaying: false,
    startTime: null as number | null,
  },
  methods: { loadObservation: jest.fn(), cloneExampleObservationByKey: jest.fn() },
  readings: { methods: { settleReadings: () => mockSettle() } },
};
jest.mock('quasar', () => ({ useQuasar: () => ({ notify: mockNotify }) }));
jest.mock('vue-router', () => ({ useRouter: () => ({  push: jest.fn() , currentRoute: { value: { name: 'user_home' } } }) }));
jest.mock('vue-i18n', () => ({ useI18n: () => ({ t: (key: string) => key }) }));
jest.mock('src/composables/use-observation', () => ({ useObservation: () => mockObservation }));
jest.mock('src/composables/use-leave-recording', () => ({
  useLeaveRecording: () => ({ isRecording: () => false, leaveRecording: () => mockLeave() }),
}));
jest.mock('src/composables/use-observation/use-readings', () => ({ waitForPendingReadingSynchronization: jest.fn() }));
jest.mock('src/utils/observation-meta-update', () => ({ observationGraphMetaPersistQueue: { whenIdle: (id: number) => mockMetaIdle(id) } }));
jest.mock('src/composables/use-cloud', () => ({ useCloud: () => ({}) }));
jest.mock('@lib-improba/utils/dialog.utils', () => ({ createDialog: (options: unknown) => mockCreateDialog(options) }));
jest.mock('@services/observations/index.service', () => ({ observationService: {} }));
jest.mock('@services/observations/export.service', () => ({ exportService: { saveAsObservation: (...args: unknown[]) => mockSaveAs(...args) } }));
jest.mock('@services/observations/import.service', () => ({ importService: {} }));
jest.mock('@services/observations/protocol.service', () => ({ protocolService: {} }));
jest.mock('@pages/userspace/home/_components/active-chronicle/CreateObservationDialog.vue', () => ({}));
jest.mock('@pages/userspace/home/_components/active-chronicle/SaveAsDialog.vue', () => ({}));
jest.mock('@pages/userspace/home/_components/my-observations/MergeObservationsDialog.vue', () => ({}));
jest.mock('@pages/userspace/home/_components/cloud/CloudLoginDialog.vue', () => ({}));
jest.mock('@pages/userspace/home/_components/cloud/CloudSyncDialog.vue', () => ({}));

const opened = { id: 1, name: 'Ouverte' };
const other = { id: 2, name: 'Autre' };
const copy = { id: 3, name: 'Copie' };
const messages = () => mockNotify.mock.calls.map(([options]) => options.message);

beforeEach(() => {
  jest.resetAllMocks();
  mockObservation.sharedState.currentObservation = opened;
  mockObservation.sharedState.isPlaying = false;
  mockObservation.sharedState.startTime = null;
  mockCreateDialog.mockResolvedValue('Copie');
  mockSaveAs.mockResolvedValue(copy);
  mockLeave.mockResolvedValue(true);
  mockObservation.methods.loadObservation.mockImplementation(async (id: number) => {
    mockObservation.sharedState.currentObservation = { id, name: 'Copie' };
  });
});

it('saves pending work before copying the open chronicle, then opens the copy', async () => {
  expect(await useChronicleActions().saveAsObservation()).toBe(true);
  expect(mockSaveAs).toHaveBeenCalledWith(opened, 'Copie');
  expect(mockSettle.mock.invocationCallOrder[0]).toBeLessThan(mockSaveAs.mock.invocationCallOrder[0]);
  expect(mockMetaIdle.mock.invocationCallOrder[0]).toBeLessThan(mockSaveAs.mock.invocationCallOrder[0]);
  expect(mockObservation.methods.loadObservation).toHaveBeenCalledWith(3);
  expect(messages()).toEqual(['chronicleActions.saveAsSuccess']);
});

it('copies a chronicle of the list that is not open', async () => {
  expect(await useChronicleActions().saveAsObservation(other)).toBe(true);
  expect(mockCreateDialog).toHaveBeenCalledWith(expect.objectContaining({ componentProps: { currentName: 'Autre' } }));
  expect(mockSaveAs).toHaveBeenCalledWith(other, 'Copie');
  expect(mockSettle).not.toHaveBeenCalled();
});

it('creates nothing when pending readings cannot be saved', async () => {
  mockSettle.mockRejectedValue(new Error('offline'));
  jest.spyOn(console, 'error').mockImplementation(() => undefined);
  expect(await useChronicleActions().saveAsObservation()).toBe(false);
  expect(mockSaveAs).not.toHaveBeenCalled();
  expect(messages()).toEqual(['chronicleActions.saveAsError']);
});

it('asks to end a recording before copying, and copies nothing when it goes on', async () => {
  expect(await useChronicleActions().saveAsObservation()).toBe(true);
  expect(mockLeave.mock.invocationCallOrder[0]).toBeLessThan(mockSaveAs.mock.invocationCallOrder[0]);
  mockSaveAs.mockClear();
  mockLeave.mockResolvedValue(false);
  expect(await useChronicleActions().saveAsObservation(other)).toBe(false);
  expect(mockSaveAs).not.toHaveBeenCalled();
});

it('keeps the recording when an example, a merge or a new chronicle is declined', async () => {
  mockLeave.mockResolvedValue(false);
  mockCreateDialog.mockResolvedValue({ name: 'Nouvelle', mode: 'calendar' });
  const actions = useChronicleActions();
  await actions.loadNamedExample('faire-le-cafe');
  await actions.mergeObservations();
  expect(mockCreateDialog).not.toHaveBeenCalled();
  await actions.createObservation();
  expect(mockObservation.methods.cloneExampleObservationByKey).not.toHaveBeenCalled();
  expect(mockObservation.methods.loadObservation).not.toHaveBeenCalled();
  expect(messages()).toEqual([]);
});

it('says the copy exists when it could not be opened', async () => {
  mockObservation.methods.loadObservation.mockResolvedValue(undefined);
  expect(await useChronicleActions().saveAsObservation()).toBe(false);
  expect(messages()).toEqual(['chronicleActions.saveAsNotOpened']);
});

it('does nothing when the dialog is cancelled', async () => {
  mockCreateDialog.mockResolvedValue(false);
  expect(await useChronicleActions().saveAsObservation()).toBe(false);
  expect(mockSaveAs).not.toHaveBeenCalled();
});

it('tells that an example opens as an editable copy', async () => {
  mockObservation.methods.cloneExampleObservationByKey.mockResolvedValue({ id: 9 });
  await useChronicleActions().loadNamedExample('faire-le-cafe');
  expect(messages()).toEqual(['chronicleActions.exampleOpened']);
});
