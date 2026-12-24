/** Avertissement avant le premier ajustement : accepter, ou travailler sur une copie. */
import { reactive } from 'vue';
import { useAdjustConsent } from './use-adjust-consent';

const mockState = reactive({
  sharedState: { currentObservation: null as Record<string, unknown> | null },
  readings: { methods: { settleReadings: jest.fn(async () => undefined) } },
  methods: { loadObservation: jest.fn() },
});
const mockAsk = jest.fn();
const mockSaveAs = jest.fn();
const mockPatch = jest.fn();
const mockNotify = jest.fn();
jest.mock('vue-i18n', () => ({ useI18n: () => ({ t: (key: string) => key }) }));
jest.mock('quasar', () => ({ Notify: { create: (options: { message: string }) => mockNotify(options.message) } }));
jest.mock('src/composables/use-observation', () => ({ useObservation: () => mockState }));
jest.mock('src/components/graph-tools/AdjustConsentDialog.vue', () => ({ __esModule: true, default: {} }));
jest.mock('src/utils/dialog-promise', () => ({ askDialog: () => mockAsk() }));
jest.mock('src/utils/observation-meta-update', () => ({
  observationGraphMetaPersistQueue: { whenIdle: async () => undefined },
}));
jest.mock('@services/observations/export.service', () => ({
  exportService: { saveAsObservation: (...args: unknown[]) => mockSaveAs(...args) },
}));
jest.mock('./meta-patch', () => ({ applyObservationMetaPatch: (patch: unknown) => mockPatch(patch), bindObservationMeta: () => undefined }));

let id = 0;
const open = (observationId: number) => { mockState.sharedState.currentObservation = { id: observationId, name: 'C', meta: {} }; };
const messages = () => mockNotify.mock.calls.map(([message]) => message);

beforeEach(() => {
  jest.resetAllMocks();
  jest.spyOn(console, 'error').mockImplementation(() => undefined);
  id += 100;
  open(id);
  mockSaveAs.mockImplementation(async () => ({ id: id + 1, name: 'Copie' }));
  mockState.methods.loadObservation.mockImplementation(async (copyId: number) => open(copyId));
});

it('accepter : enregistré sur la chronique ouverte, dont l’identifiant est rendu', async () => {
  mockAsk.mockResolvedValue('accept');
  expect(await useAdjustConsent().request()).toBe(id);
  expect(mockPatch).toHaveBeenCalledWith({ readingsAdjustment: expect.anything() });
  mockPatch.mockRejectedValueOnce(new Error('hors ligne'));
  expect(await useAdjustConsent().request()).toBeNull();
});

it('chronique changée pendant la question : rien n’est enregistré', async () => {
  mockAsk.mockImplementation(async () => { open(id + 50); return 'accept'; });
  expect(await useAdjustConsent().request()).toBeNull();
  expect(mockPatch).not.toHaveBeenCalled();
});

it('copie : créée, ouverte, puis acceptée', async () => {
  mockAsk.mockResolvedValue('copy');
  expect(await useAdjustConsent().request()).toBe(id + 1);
  expect(messages()).toEqual(['graphTools.consent.copyOpened']);
  expect(mockPatch).toHaveBeenCalledTimes(1);
});

it('copie impossible à créer : le dit, et un nouvel essai en crée une', async () => {
  mockAsk.mockResolvedValue('copy');
  mockSaveAs.mockRejectedValueOnce(new Error('hors ligne'));
  expect(await useAdjustConsent().request()).toBeNull();
  expect(messages()).toEqual(['graphTools.consent.copyFailed']);
  expect(await useAdjustConsent().request()).toBe(id + 1);
  expect(mockSaveAs).toHaveBeenCalledTimes(2);
});

it('copie créée mais pas ouverte : un nouvel essai l’ouvre sans en créer une autre', async () => {
  mockAsk.mockResolvedValue('copy');
  mockState.methods.loadObservation.mockRejectedValueOnce(new Error('hors ligne'));
  expect(await useAdjustConsent().request()).toBeNull();
  expect(messages()).toEqual(['graphTools.consent.copyNotOpened']);
  expect(mockPatch).not.toHaveBeenCalled();
  expect(await useAdjustConsent().request()).toBe(id + 1);
  expect(mockSaveAs).toHaveBeenCalledTimes(1);
});

it('copie supprimée avant d’être ouverte : l’essai suivant en crée une autre', async () => {
  mockAsk.mockResolvedValue('copy');
  mockState.methods.loadObservation.mockRejectedValueOnce({ response: { status: 404 } });
  await useAdjustConsent().request();
  expect(await useAdjustConsent().request()).toBe(id + 1);
  expect(mockSaveAs).toHaveBeenCalledTimes(2);
});

it('autre chronique ouverte pendant la copie : elle reste à l’écran, sans acceptation', async () => {
  mockAsk.mockResolvedValue('copy');
  mockSaveAs.mockImplementationOnce(async () => { open(id + 50); return { id: id + 1, name: 'Copie' }; });
  expect(await useAdjustConsent().request()).toBeNull();
  expect(mockState.methods.loadObservation).not.toHaveBeenCalled();
  expect(messages()).toEqual(['graphTools.consent.copyNotOpened']);
  expect(mockPatch).not.toHaveBeenCalled();
});
