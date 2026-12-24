/**
 * @jest-environment jsdom
 * @jest-environment-options {"customExportConditions":["node","node-addons"]}
 */
import { flushPromises, mount, type VueWrapper } from '@vue/test-utils';
import { defineComponent, h, ref, type App } from 'vue';
import { Quasar } from 'quasar';
import CreateObservationDialog from './CreateObservationDialog.vue';
import { CHRONICLE_TYPE_ORDER } from 'src/chronicle-types/presentation';

const mockDialogOK = jest.fn();
const mockFindObservations = jest.fn();
jest.mock('vue-i18n', () => ({ useI18n: () => ({ t: (key: string) => key, locale: ref('fr') }) }));
jest.mock('quasar', () => ({
  ...jest.requireActual('quasar'),
  useDialogPluginComponent: Object.assign(() => ({
    dialogRef: ref(null), onDialogHide: jest.fn(), onDialogOK: mockDialogOK, onDialogCancel: jest.fn(),
  }), { emits: ['ok', 'hide'] }),
  useQuasar: () => ({ notify: jest.fn() }),
}));
jest.mock('@lib-improba/components', () => ({
  DDialogCard: defineComponent({ name: 'DDialogCard', setup: (_, { slots }) => () => h('section', slots.default?.()) }),
}));
jest.mock('@services/observations/index.service', () => ({ observationService: { findAllForCurrentUser: () => mockFindObservations() } }));
jest.mock('@services/observations/protocol.service', () => ({ protocolHasAtLeastOneCategory: (protocol: unknown) => Boolean(protocol) }));

let wrapper: VueWrapper;
const vm = () => wrapper.vm as unknown as {
  state: { typeId: string; name: string; description: string; timeBasis: string; protocolChoice: string; sourceObservationId: number | null; videoPath: string | null };
  methods: { isValid: boolean; onOKClick: () => void };
};
const mountDialog = async () => {
  wrapper = mount(CreateObservationDialog, {
    global: { plugins: [{ install: (app: App) => Reflect.apply(Quasar.install, Quasar, [app, { config: {} }, { req: { headers: {} } }]) }], mocks: { $t: (key: string) => key }, stubs: { QDialog: { template: '<div><slot /></div>' } } },
  });
  await flushPromises();
  vm().state.name = '  Notes de la journée  ';
};
const choose = async (values: Partial<ReturnType<typeof vm>['state']>) => {
  Object.assign(vm().state, values);
  await flushPromises();
};
/** Champs propres au type actuellement affichés. */
const shownFields = () => ({
  timeBasis: wrapper.find('[data-testid="manual-time-basis"]').exists(),
  video: wrapper.text().includes('dialogs.createObservation.selectVideo'),
  description: wrapper.find('textarea').exists(),
  protocolChoice: wrapper.find('[data-testid="manual-protocol-choice"]').exists(),
  protocolSource: wrapper.find('[data-testid="protocol-source"]').exists(),
});
const none = { timeBasis: false, video: false, description: false, protocolChoice: false, protocolSource: false };
const live = { ...none, description: true, protocolSource: true };

beforeEach(() => {
  jest.clearAllMocks();
  mockFindObservations.mockResolvedValue([{ id: 7, name: 'Ancien protocole', protocol: {} }, { id: 8, name: 'Sans protocole' }]);
});
afterEach(() => wrapper?.unmount());

describe('création d’une chronique par type', () => {
  it('propose les cinq types dans un seul menu, « En direct » présélectionné', async () => {
    await mountDialog();
    const select = wrapper.findAllComponents({ name: 'QSelect' })[0];
    expect((select.props('options') as { value: string }[]).map((option) => option.value)).toEqual(CHRONICLE_TYPE_ORDER);
    expect(select.props('modelValue')).toBe('direct');
    expect(wrapper.find('[data-testid="creation-type-hint"]').text())
      .toBe('chronicleTypes.direct.description. dialogs.createObservation.typeChangeHint');
  });

  it.each([
    ['direct', live, 'calendar', { chronicleType: 'direct' }],
    ['chronometer', live, 'chronometer', { chronicleType: 'chronometer' }],
    ['video', { ...live, video: true }, 'chronometer', { chronicleType: 'video' }],
    ['manual', { ...none, timeBasis: true, description: true, protocolChoice: true }, 'calendar',
      { chronicleType: 'manual', entryMode: 'manual', endRequired: true }],
    ['parcours', none, 'calendar', {
      chronicleType: 'parcours',
      entryMode: 'manual',
      endRequired: true,
      timeDisplayFormat: 'dateOnly',
      graphFriezeLabels: 'auto',
      graphFriezeHeight: 26,
      readingsView: 'ranges',
      newCategoryDefaults: { explicitEnd: true, displayMode: 'frieze' },
    }],
  ])('%s : champs affichés, mode et meta', async (typeId, fields, mode, meta) => {
    await mountDialog();
    await choose({ typeId });
    expect(shownFields()).toEqual(fields);
    if (fields.video) await choose({ videoPath: '/tmp/movie.mp4' });
    vm().methods.onOKClick();
    expect(mockDialogOK).toHaveBeenCalledWith({
      name: 'Notes de la journée',
      description: undefined,
      mode,
      meta,
      ...(fields.video ? { videoPath: '/tmp/movie.mp4' } : {}),
    });
  });

  it('exige un fichier pour une observation sur une vidéo', async () => {
    await mountDialog();
    await choose({ typeId: 'video' });
    expect(vm().methods.isValid).toBe(false);
  });

  it('n’envoie que le nom d’un Parcours, même après des saisies pour un autre type', async () => {
    await mountDialog();
    await choose({ typeId: 'manual', description: 'Notes', timeBasis: 'chronometer', protocolChoice: 'copy', sourceObservationId: 7 });
    await choose({ typeId: 'parcours' });
    vm().methods.onOKClick();
    const result = mockDialogOK.mock.calls[0][0];
    expect(result.mode).toBe('calendar');
    expect(result.description).toBeUndefined();
    expect(result).not.toHaveProperty('sourceObservationId');
  });

  it('saisie manuelle en durées avec un protocole copié', async () => {
    await mountDialog();
    await choose({ typeId: 'manual', timeBasis: 'chronometer', protocolChoice: 'copy', sourceObservationId: 7 });
    expect(wrapper.findAllComponents({ name: 'QSelect' })[2].props('options')).toEqual([{ label: 'Ancien protocole', value: 7 }]);
    vm().methods.onOKClick();
    expect(mockDialogOK).toHaveBeenCalledWith(expect.objectContaining({ mode: 'chronometer', sourceObservationId: 7 }));
  });

  it.each([null, 8, 999])('requires a valid available protocol before copying, source %p', async (sourceObservationId) => {
    await mountDialog();
    await choose({ typeId: 'manual', protocolChoice: 'copy', sourceObservationId });
    expect(vm().methods.isValid).toBe(false);
    vm().methods.onOKClick();
    expect(mockDialogOK).not.toHaveBeenCalled();
  });

  it('ignores the previous source when new protocol is chosen', async () => {
    await mountDialog();
    await choose({ typeId: 'manual', protocolChoice: 'new', sourceObservationId: 7 });
    vm().methods.onOKClick();
    expect(mockDialogOK.mock.calls[0][0]).not.toHaveProperty('sourceObservationId');
  });

  it('propose la copie facultative aux autres types, avec « Aucun »', async () => {
    await mountDialog();
    await choose({ sourceObservationId: 7 });
    expect(wrapper.findAllComponents({ name: 'QSelect' })[1].props('options')).toEqual([
      { label: 'dialogs.createObservation.protocolNone', value: null },
      { label: 'Ancien protocole', value: 7 },
    ]);
    vm().methods.onOKClick();
    expect(mockDialogOK.mock.calls[0][0].sourceObservationId).toBe(7);
  });

  it('abandonne la vidéo en changeant de type et ne s’envoie qu’une fois', async () => {
    const discardMediaFile = jest.fn();
    window.api = { discardMediaFile } as unknown as typeof window.api;
    await mountDialog();
    await choose({ typeId: 'video' });
    await choose({ videoPath: '/tmp/movie.mp4' });
    await choose({ typeId: 'manual' });
    expect(vm().state.videoPath).toBe(null);
    expect(discardMediaFile).toHaveBeenCalledWith('/tmp/movie.mp4');
    vm().methods.onOKClick();
    vm().methods.onOKClick();
    expect(mockDialogOK).toHaveBeenCalledTimes(1);
    expect(mockDialogOK.mock.calls[0][0]).not.toHaveProperty('videoPath');
    delete (window as { api?: unknown }).api;
  });
});
