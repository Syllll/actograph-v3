/**
 * @jest-environment jsdom
 * @jest-environment-options {"customExportConditions":["node","node-addons"]}
 */
import { useChronicleActions } from './index';

const mockCreateDialog = jest.fn();
const mockCreateObservation = jest.fn();
const mockCloneProtocol = jest.fn();
const mockLoadProtocol = jest.fn();
const mockRouterPush = jest.fn();
const mockStopWatching = jest.fn();
let mockNavigationGuard: (to: { name: string }) => void;
const mockNotify = jest.fn();
const mockImport = jest.fn();
const mockLoadObservation = jest.fn();
const mockObservation = {
  sharedState: { currentObservation: { id: 55 } as Record<string, unknown> },
  methods: { createObservation: mockCreateObservation, loadObservation: mockLoadObservation },
  protocol: { methods: { loadProtocol: mockLoadProtocol } },
};
jest.mock('quasar', () => ({ useQuasar: () => ({ notify: mockNotify }) }));
jest.mock('vue-router', () => ({ useRouter: () => ({
  push: mockRouterPush,
  currentRoute: { value: { name: 'user_home' } },
  beforeEach: (guard: typeof mockNavigationGuard) => { mockNavigationGuard = guard; return mockStopWatching; },
}) }));
jest.mock('vue-i18n', () => ({ useI18n: () => ({ t: (key: string) => key }) }));
jest.mock('src/composables/use-observation', () => ({ useObservation: () => mockObservation }));
jest.mock('src/composables/use-observation/use-readings', () => ({ waitForPendingReadingSynchronization: jest.fn() }));
jest.mock('@services/observations/index.service', () => ({ observationService: {} }));
jest.mock('src/composables/use-cloud', () => ({ useCloud: () => ({}) }));
jest.mock('@lib-improba/utils/dialog.utils', () => ({ createDialog: () => mockCreateDialog() }));
jest.mock('@services/observations/export.service', () => ({ exportService: {} }));
jest.mock('@services/observations/import.service', () => ({ importService: { importFromFile: (path: string) => mockImport(path) } }));
jest.mock('@services/observations/protocol.service', () => ({ protocolService: { cloneProtocol: (...args: unknown[]) => mockCloneProtocol(...args) } }));
jest.mock('@pages/userspace/home/_components/active-chronicle/CreateObservationDialog.vue', () => ({}));
jest.mock('@pages/userspace/home/_components/active-chronicle/SaveAsDialog.vue', () => ({}));
jest.mock('@pages/userspace/home/_components/my-observations/MergeObservationsDialog.vue', () => ({}));
jest.mock('@pages/userspace/home/_components/cloud/CloudLoginDialog.vue', () => ({}));
jest.mock('@pages/userspace/home/_components/cloud/CloudSyncDialog.vue', () => ({}));

beforeEach(() => {
  jest.clearAllMocks();
  mockObservation.sharedState.currentObservation = { id: 55 };
  mockCreateObservation.mockResolvedValue(55);
});

describe('manual creation navigation and payload', () => {
  it('persists manual metadata and opens the protocol editor for a new protocol', async () => {
    mockCreateDialog.mockResolvedValue({ name: 'Notes', mode: 'calendar', meta: { entryMode: 'manual' } });
    await useChronicleActions().createObservation();
    expect(mockCreateObservation).toHaveBeenCalledWith({ name: 'Notes', description: undefined, mode: 'calendar', meta: { entryMode: 'manual' } });
    expect(mockCloneProtocol).not.toHaveBeenCalled();
    expect(mockRouterPush).toHaveBeenCalledWith({ name: 'user_protocol' });
  });

  it('copies the chosen protocol, reloads it and opens manual observation', async () => {
    mockCreateDialog.mockResolvedValue({ name: 'Notes', mode: 'chronometer', sourceObservationId: 12, meta: { entryMode: 'manual' } });
    await useChronicleActions().createObservation();
    expect(mockCloneProtocol).toHaveBeenCalledWith(12, 55);
    expect(mockLoadProtocol).toHaveBeenCalledWith(mockObservation.sharedState.currentObservation);
    expect(mockRouterPush).toHaveBeenCalledWith({ name: 'user_observation' });
    expect(mockCreateObservation.mock.invocationCallOrder[0]).toBeLessThan(mockCloneProtocol.mock.invocationCallOrder[0]);
    expect(mockCloneProtocol.mock.invocationCallOrder[0]).toBeLessThan(mockRouterPush.mock.invocationCallOrder[0]);
  });

  it('preserves the live creation destination', async () => {
    mockCreateDialog.mockResolvedValue({ name: 'Direct', mode: 'calendar' });
    await useChronicleActions().createObservation();
    expect(mockCreateObservation.mock.calls[0][0]).not.toHaveProperty('meta');
    expect(mockRouterPush).toHaveBeenCalledWith({ name: 'user_observation' });
  });

  it('opens the Atelier for a chronicle whose type opens there', async () => {
    mockCreateDialog.mockResolvedValue({ name: 'Parcours', mode: 'calendar',
      meta: { entryMode: 'manual', chronicleType: 'parcours' } });
    await useChronicleActions().createObservation();
    expect(mockRouterPush).toHaveBeenCalledWith({ name: 'user_atelier' });
  });

  it('keeps the usual page when the type does not offer the Atelier', async () => {
    mockCreateDialog.mockResolvedValue({ name: 'Notes', mode: 'chronometer',
      meta: { entryMode: 'manual', interface: 'atelier' } });
    await useChronicleActions().createObservation();
    expect(mockRouterPush).toHaveBeenCalledWith({ name: 'user_protocol' });
  });

  it('keeps the page opened by the user while the chronicle was being created', async () => {
    mockCreateDialog.mockResolvedValue({ name: 'Direct', mode: 'calendar' });
    mockCreateObservation.mockImplementationOnce(async () => { mockNavigationGuard({ name: 'user_protocol' }); return 55; });
    await useChronicleActions().createObservation();
    expect(mockRouterPush).not.toHaveBeenCalled();
    expect(mockStopWatching).toHaveBeenCalledTimes(1);
  });

  it('still opens the arrival page after the automatic redirect to the usual page', async () => {
    mockCreateDialog.mockResolvedValue({ name: 'Notes', mode: 'calendar', meta: { entryMode: 'manual' } });
    mockCreateObservation.mockImplementationOnce(async () => { mockNavigationGuard({ name: 'user_observation' }); return 55; });
    await useChronicleActions().createObservation();
    expect(mockRouterPush).toHaveBeenCalledWith({ name: 'user_protocol' });
  });

  it('never applies the selected protocol to the previous chronicle when it could not close', async () => {
    mockCreateDialog.mockResolvedValue({ name: 'Notes', mode: 'calendar', sourceObservationId: 12 });
    mockCreateObservation.mockResolvedValueOnce(56);
    await useChronicleActions().createObservation();
    expect(mockCloneProtocol).not.toHaveBeenCalled();
    expect(mockRouterPush).not.toHaveBeenCalled();
    expect(mockNotify).toHaveBeenCalledWith(expect.objectContaining({ message: 'chronicleActions.createdNotOpened' }));
  });

  it('stops watching navigation when the creation fails', async () => {
    jest.spyOn(console, 'error').mockImplementationOnce(() => undefined);
    mockCreateDialog.mockResolvedValue({ name: 'Direct', mode: 'calendar' });
    mockCreateObservation.mockRejectedValueOnce(new Error('offline'));
    await useChronicleActions().createObservation();
    expect(mockNotify).toHaveBeenCalled();
    expect(mockStopWatching).toHaveBeenCalledTimes(1);
  });

  it('has no side effects when cancelled', async () => {
    mockCreateDialog.mockResolvedValue(false);
    await useChronicleActions().createObservation();
    expect(mockCreateObservation).not.toHaveBeenCalled();
    expect(mockRouterPush).not.toHaveBeenCalled();
  });
});

it('importer un Parcours ouvre l’Atelier', async () => {
  const imported = { id: 77, name: 'Importé', mode: 'calendar', meta: { chronicleType: 'parcours', entryMode: 'manual' } };
  Object.assign(window, { api: {
    showOpenDialog: async () => ({ canceled: false, filePaths: ['/p.jchronic'] }),
    readFile: jest.fn(),
  } });
  mockImport.mockResolvedValue(imported);
  mockLoadObservation.mockImplementation(async () => { mockObservation.sharedState.currentObservation = imported; });
  await useChronicleActions().importObservation();
  expect(mockImport).toHaveBeenCalledWith('/p.jchronic');
  expect(mockRouterPush).toHaveBeenCalledWith({ name: 'user_atelier' });
});
