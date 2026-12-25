/**
 * @jest-environment jsdom
 * @jest-environment-options {"customExportConditions":["node","node-addons"]}
 */
import { flushPromises, mount, type VueWrapper } from '@vue/test-utils';
import { defineComponent, h, reactive, ref } from 'vue';
import {
  buildChronicleCreation,
  CHRONICLE_CONVERSION_BLOCKERS,
  CHRONICLE_CONVERSION_EFFECTS,
  type ChronicleTypeId,
} from '@actograph/core';
import fr from 'src/i18n/fr';
import enUS from 'src/i18n/en-US';
import {
  CONVERSION_BLOCKER_TEXT_KEYS,
  CONVERSION_EFFECT_TEXT_KEYS,
  CONVERSION_LOCKED_TEXT_KEY,
  CONVERSION_NO_EFFECT_TEXT_KEY,
  CONVERSION_NO_RETURN_TEXT_KEYS,
} from 'src/chronicle-types/conversion-texts';
import { observationGraphMetaPersistQueue } from 'src/utils/observation-meta-update';
import ConvertChronicleDialog from './ConvertChronicleDialog.vue';

const mockNotify = jest.fn();
const mockDialogOK = jest.fn();
const mockDialogCancel = jest.fn();
const mockOpenPreferredScreen = jest.fn();
const mockCanEdit = jest.fn(() => true);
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
  methods: {
    updateObservation: (id: number, data: unknown) => mockUpdate(id, data),
    ensureManualStart: jest.fn(),
  },
});

jest.mock('vue-i18n', () => ({ useI18n: () => ({ t: (key: string) => key }) }));
jest.mock('quasar', () => ({
  ...jest.requireActual('quasar'),
  useDialogPluginComponent: Object.assign(() => ({
    dialogRef: ref(null), onDialogHide: jest.fn(), onDialogOK: mockDialogOK, onDialogCancel: mockDialogCancel,
  }), { emits: ['ok', 'hide'] }),
  useQuasar: () => ({ notify: mockNotify }),
}));
jest.mock('@lib-improba/components', () => {
  const button = (name: string) => defineComponent({
    name,
    props: { label: String, disable: Boolean, loading: Boolean },
    setup: (props) => () => h('button', { disabled: props.disable || props.loading }, props.label),
  });
  return {
    DDialogCard: defineComponent({ setup: (_, { slots }) => () => h('section', [slots.default?.(), slots.actions?.()]) }),
    DCancelBtn: button('DCancelBtn'),
    DSubmitBtn: button('DSubmitBtn'),
  };
});
jest.mock('src/composables/use-observation', () => ({ useObservation: () => mockState }));
jest.mock('src/composables/use-window-sync', () => ({ useWindowSync: () => ({ canEdit: mockCanEdit }) }));
jest.mock('src/composables/use-chronicle-navigation', () => ({
  useChronicleNavigation: () => ({ openPreferredScreen: mockOpenPreferredScreen }),
}));

/** Vrais composants Quasar dans leur version navigateur (voir chronicle-type-chip.test.ts). */
Object.assign(window, { Vue: jest.requireActual('vue') });
jest.requireActual('../../../node_modules/quasar/dist/quasar.umd.js');
const { Quasar } = window as unknown as { Quasar: any };
const { QChip, QIcon, QList, QItem, QItemSection, QItemLabel, QAvatar, QOptionGroup, QBtn } = Quasar;

let wrapper: VueWrapper;
const mountDialog = () => {
  wrapper = mount(ConvertChronicleDialog, {
    attachTo: document.body,
    global: {
      plugins: [[Quasar, { components: { QChip, QIcon, QList, QItem, QItemSection, QItemLabel, QAvatar, QOptionGroup, QBtn } }]],
      mocks: { $t: (key: string) => key },
      stubs: { QDialog: { template: '<div><slot /></div>' }, QTooltip: true },
    },
  });
};
const testId = (id: string) => wrapper.find(`[data-testid="${id}"]`);
const option = (id: ChronicleTypeId) => testId(`convert-type-${id}`);
const isEnabled = (id: ChronicleTypeId) => option(id).attributes('aria-disabled') !== 'true';
const confirm = () => testId('convert-type-confirm');
const openAs = (type: ChronicleTypeId, readings = 0, creation = {}) => {
  mockState.sharedState.currentObservation = { id: 7, name: 'Notes', ...buildChronicleCreation(type, creation) };
  mockState.readings.sharedState.currentReadings = Array.from({ length: readings }, () => ({}));
  mountDialog();
};
const pickFile = (...paths: string[]) => {
  const showOpenDialog = jest.fn();
  for (const path of paths) showOpenDialog.mockResolvedValueOnce({ canceled: false, filePaths: [path] });
  const discardMediaFile = jest.fn();
  window.api = { showOpenDialog, discardMediaFile } as unknown as typeof window.api;
  return { showOpenDialog, discardMediaFile };
};
const chooseVideo = async () => {
  await testId('convert-type-video-file').find('button').trigger('click');
  await flushPromises();
};

beforeEach(() => {
  jest.clearAllMocks();
  mockCanEdit.mockReturnValue(true);
  mockUpdate.mockImplementation(async (_id: number, data: Record<string, any>) => {
    const current = mockState.sharedState.currentObservation;
    mockState.sharedState.currentObservation = { ...current, ...data, meta: { ...current?.meta, ...data.meta } };
  });
  Object.assign(mockState.sharedState, { isPlaying: false, startTime: null, elapsedTime: 0 });
});
afterEach(() => {
  wrapper?.unmount();
  delete (window as { api?: unknown }).api;
});

describe('textes de conversion', () => {
  const text = (messages: unknown, key: string): unknown =>
    key.split('.').reduce<unknown>((node, part) => (node as Record<string, unknown> | undefined)?.[part], messages);

  it('chaque blocage et chaque effet a son texte, en français et en anglais', () => {
    expect(Object.keys(CONVERSION_BLOCKER_TEXT_KEYS).sort()).toEqual([...CHRONICLE_CONVERSION_BLOCKERS].sort());
    expect(Object.keys(CONVERSION_EFFECT_TEXT_KEYS).sort()).toEqual([...CHRONICLE_CONVERSION_EFFECTS].sort());
    const keys = [
      ...Object.values(CONVERSION_BLOCKER_TEXT_KEYS), ...Object.values(CONVERSION_EFFECT_TEXT_KEYS),
      CONVERSION_LOCKED_TEXT_KEY, CONVERSION_NO_EFFECT_TEXT_KEY, ...Object.values(CONVERSION_NO_RETURN_TEXT_KEYS),
      ...['title', 'currentType', 'choose', 'submit', 'success', 'error', 'refused', 'videoRequired',
        'intro', 'dataUnchanged', 'dataKept', 'changesTitle', 'reversible', 'irreversible']
        .map((key) => `chronicleTypes.convert.${key}`),
    ];
    for (const messages of [fr, enUS]) {
      for (const key of keys) expect([key, text(messages, key)]).toEqual([key, expect.any(String)]);
    }
  });
});

describe('cibles proposées', () => {
  it('les quatre autres types dans l’ordre des menus, et le type actuel en tête, non cliquable', () => {
    openAs('parcours', 1);
    expect(wrapper.findAll('[role="radio"]').map((item) => item.attributes('data-testid'))).toEqual([
      'convert-type-direct', 'convert-type-chronometer', 'convert-type-video', 'convert-type-manual',
    ]);
    expect(wrapper.find('.chronicle-type-chip').text()).toContain('chronicleTypes.parcours.label');
    expect(wrapper.find('.chronicle-type-chip').attributes('role')).toBeUndefined();
    expect(confirm().attributes('disabled')).toBeDefined();
  });

  it('un type impossible est grisé, donne sa raison et ne se sélectionne pas', async () => {
    openAs('parcours', 1);
    expect(isEnabled('manual')).toBe(true);
    expect(isEnabled('chronometer')).toBe(false);
    expect(option('chronometer').attributes('aria-disabled')).toBe('true');
    expect(option('chronometer').text()).toContain('chronicleTypes.convert.blockers.timeBasisHasReadings');
    await option('chronometer').trigger('click');
    expect(testId('convert-type-effects').exists()).toBe(false);
    expect(confirm().attributes('disabled')).toBeDefined();
  });

  it('saisie à la main avec des relevés : l’enregistrement en direct est grisé, avec la raison', async () => {
    openAs('parcours', 1);
    for (const id of ['direct', 'chronometer', 'video'] as const) expect(isEnabled(id)).toBe(false);
    expect(option('direct').text()).toContain('chronicleTypes.convert.blockers.entryToLiveHasReadings');
    await option('direct').trigger('click');
    expect(option('direct').attributes('aria-checked')).toBe('false');
    expect(confirm().attributes('disabled')).toBeDefined();
  });

  it('saisie à la main vide : l’enregistrement en direct reste possible', () => {
    openAs('parcours');
    for (const id of ['direct', 'chronometer', 'video', 'manual'] as const) expect(isEnabled(id)).toBe(true);
  });

  it('vers la saisie manuelle avec des relevés : sans retour, et la raison est dite', async () => {
    openAs('direct', 1);
    await option('manual').trigger('click');
    expect(testId('convert-type-reversible').text()).toBe('chronicleTypes.convert.irreversibleReadings');
  });

  it('une vidéo jointe ne se retire pas', () => {
    mockState.sharedState.currentObservation = { id: 7, mode: 'chronometer', videoPath: '/a.mp4', meta: {} };
    mockState.readings.sharedState.currentReadings = [];
    mountDialog();
    expect(isEnabled('manual')).toBe(true);
    expect(option('chronometer').text()).toContain('chronicleTypes.convert.blockers.videoCannotBeRemoved');
  });

  it('enregistrement en cours : tout est impossible, avec les raisons', () => {
    mockState.sharedState.startTime = 1;
    openAs('chronometer', 1);
    for (const id of ['direct', 'video', 'manual', 'parcours'] as const) {
      expect(isEnabled(id)).toBe(false);
      expect(option(id).text()).toContain('chronicleTypes.convert.blockers.');
    }
    expect(option('manual').text()).toContain('blockers.entryWhileRecording');
    expect(option('video').text()).toContain('blockers.videoRecordingStarted');
  });

  it('chronique non modifiable ici : le dialogue s’ouvre et l’explique une fois', () => {
    mockCanEdit.mockReturnValue(false);
    openAs('direct');
    expect(testId('convert-type-locked').text()).toBe(CONVERSION_LOCKED_TEXT_KEY);
    expect(wrapper.findAll('[role="radio"]').every((item) => item.attributes('aria-disabled') === 'true')).toBe(true);
    // La liste reste atteignable au clavier.
    expect(wrapper.findAll('[role="radio"][tabindex="0"]')).toHaveLength(1);
    expect(wrapper.text()).not.toContain('blockers.');
  });

  it('au clavier : un arrêt de tabulation, flèches, Entrée', async () => {
    openAs('direct', 1);
    expect(wrapper.findAll('[role="radio"][tabindex="0"]').map((item) => item.attributes('data-testid')))
      .toEqual(['convert-type-manual']);
    await option('manual').trigger('keyup', { keyCode: 13 });
    expect(option('manual').attributes('aria-checked')).toBe('true');
    await option('manual').trigger('keydown', { key: 'ArrowDown' });
    await flushPromises();
    expect(option('parcours').attributes('aria-checked')).toBe('true');
    // Un type impossible est mis au point, pour lire sa raison, sans être sélectionné.
    await option('parcours').trigger('keydown', { key: 'ArrowDown' });
    await flushPromises();
    expect(document.activeElement).toBe(option('chronometer').element);
    expect(option('chronometer').attributes('tabindex')).toBe('0');
    expect(option('chronometer').text()).toContain('blockers.timeBasisHasReadings');
    await option('chronometer').trigger('keyup', { keyCode: 13 });
    expect(option('chronometer').attributes('aria-checked')).toBe('false');
    expect(option('parcours').attributes('aria-checked')).toBe('true');
    await option('chronometer').trigger('keydown', { key: 'ArrowDown' });
    await option('video').trigger('keydown', { key: 'ArrowDown' });
    await flushPromises();
    expect(option('manual').attributes('aria-checked')).toBe('true');
    expect(document.activeElement).toBe(option('manual').element);
  });
});

describe('ce que la conversion garde et change', () => {
  it('la zone annoncée existe avant le choix, puis reçoit le plan', async () => {
    openAs('direct', 1);
    const live = testId('convert-type-live').element;
    expect(live.getAttribute('aria-live')).toBe('polite');
    expect(live.textContent).toBe('');
    await option('manual').trigger('click');
    expect(testId('convert-type-live').element).toBe(live);
    expect(live.getAttribute('aria-atomic')).toBe('true');
    expect(live.textContent).toContain('effects.entryToManual');
    // Le message est en tête, avant ce qui change.
    expect(live.textContent!.trim().startsWith('chronicleTypes.convert.intro')).toBe(true);
  });

  it('un Parcours déjà en interface complète n’annonce pas de changement d’écran', async () => {
    openAs('parcours', 1);
    mockState.sharedState.currentObservation!.meta.interface = 'full';
    await flushPromises();
    await option('manual').trigger('click');
    expect(testId('convert-type-effects').text()).not.toContain('effects.');
    expect(testId('convert-type-effects').text()).toContain(CONVERSION_NO_EFFECT_TEXT_KEY);
  });

  it('les effets du plan, et ce qui est conservé', async () => {
    openAs('direct', 1);
    await option('parcours').trigger('click');
    expect(testId('convert-type-effects').text()).toContain('effects.interfaceToAtelier');
    expect(testId('convert-type-effects').text()).toContain('effects.entryToManual');
    expect(testId('convert-type-effects').text()).not.toContain('effects.timeBasis');
    expect(testId('convert-type-data').text()).toBe('chronicleTypes.convert.dataUnchanged');
    expect(testId('convert-type-reversible').text()).toBe('chronicleTypes.convert.irreversibleReadings');
    expect(confirm().attributes('disabled')).toBeUndefined();
  });

  it('sans relevé, la saisie manuelle laisse le choix de la base de temps', async () => {
    openAs('direct');
    await option('manual').trigger('click');
    const group = wrapper.findComponent(QOptionGroup);
    expect(group.props('modelValue')).toBe('calendar');
    group.vm.$emit('update:modelValue', 'chronometer');
    await flushPromises();
    expect(testId('convert-type-effects').text()).toContain('effects.timeBasisToChronometer');
    await confirm().trigger('click');
    await flushPromises();
    expect(mockUpdate).toHaveBeenCalledWith(7, expect.objectContaining({ mode: 'chronometer' }));
  });

  it('des durées restent des durées : pas de choix avec des relevés, base actuelle par défaut', async () => {
    openAs('chronometer', 1);
    await option('manual').trigger('click');
    expect(testId('convert-type-time-basis').exists()).toBe(false);
    expect(testId('convert-type-effects').text()).not.toContain('effects.timeBasis');
    await confirm().trigger('click');
    await flushPromises();
    expect(mockUpdate.mock.calls[0][1]).not.toHaveProperty('mode');
  });
});

describe('vidéo exigée', () => {
  it('demande un fichier, puis le joint', async () => {
    const { showOpenDialog } = pickFile('/films/a.mp4');
    openAs('chronometer');
    await option('video').trigger('click');
    expect(testId('convert-type-reversible').text()).toBe('chronicleTypes.convert.irreversible');
    expect(confirm().attributes('disabled')).toBeDefined();
    await chooseVideo();
    expect(showOpenDialog).toHaveBeenCalledWith(expect.objectContaining({ purpose: 'video' }));
    expect(testId('convert-type-video-file').text()).toContain('a.mp4');
    await confirm().trigger('click');
    await flushPromises();
    expect(mockUpdate).toHaveBeenCalledWith(7, expect.objectContaining({ videoPath: '/films/a.mp4' }));
    expect(mockDialogOK).toHaveBeenCalledTimes(1);
  });

  it('rend chaque fichier inutilisé : remplacé, autre type, dialogue fermé', async () => {
    const { discardMediaFile } = pickFile('/a.mp4', '/b.mp4', '/c.mp4');
    openAs('chronometer');
    await option('video').trigger('click');
    await chooseVideo();
    await chooseVideo();
    expect(discardMediaFile).toHaveBeenLastCalledWith('/a.mp4');
    await option('manual').trigger('click');
    expect(discardMediaFile).toHaveBeenLastCalledWith('/b.mp4');
    await option('video').trigger('click');
    await chooseVideo();
    wrapper.unmount();
    expect(discardMediaFile).toHaveBeenLastCalledWith('/c.mp4');
  });

  it('rend un fichier choisi après la fermeture du dialogue', async () => {
    const { showOpenDialog, discardMediaFile } = pickFile();
    let resolve: (value: unknown) => void = () => undefined;
    showOpenDialog.mockReturnValue(new Promise((done) => { resolve = done; }));
    openAs('chronometer');
    await option('video').trigger('click');
    await testId('convert-type-video-file').find('button').trigger('click');
    wrapper.unmount();
    resolve({ canceled: false, filePaths: ['/tard.mp4'] });
    await flushPromises();
    expect(discardMediaFile).toHaveBeenCalledWith('/tard.mp4');
  });
});

describe('résultat', () => {
  it('done : notifie, ferme, puis ouvre l’écran du nouveau type', async () => {
    openAs('manual', 1);
    await option('parcours').trigger('click');
    await confirm().trigger('click');
    await flushPromises();
    expect(mockUpdate).toHaveBeenCalledTimes(1);
    expect(mockNotify).toHaveBeenCalledWith(expect.objectContaining({ type: 'positive' }));
    expect(mockDialogOK.mock.invocationCallOrder[0]).toBeLessThan(mockOpenPreferredScreen.mock.invocationCallOrder[0]);
  });

  it('refused : garde le dialogue ouvert et dit pourquoi', async () => {
    openAs('direct');
    await option('manual').trigger('click');
    // L'enregistrement démarre pendant l'attente de la file d'écriture.
    let release: () => void = () => undefined;
    void observationGraphMetaPersistQueue.runExclusive(7, () => new Promise<void>((resolve) => { release = resolve; }));
    await confirm().trigger('click');
    mockState.sharedState.startTime = 1;
    release();
    await flushPromises();
    expect(mockUpdate).not.toHaveBeenCalled();
    expect(testId('convert-type-refusal').text()).toContain('blockers.entryWhileRecording');
    expect(mockDialogOK).not.toHaveBeenCalled();
    expect(mockOpenPreferredScreen).not.toHaveBeenCalled();
  });

  it('error : notifie, reste ouvert et permet de réessayer', async () => {
    jest.spyOn(console, 'error').mockImplementationOnce(() => undefined);
    mockUpdate.mockRejectedValueOnce(new Error('Réseau'));
    openAs('manual', 1);
    await option('parcours').trigger('click');
    await confirm().trigger('click');
    await flushPromises();
    expect(mockNotify).toHaveBeenCalledWith(expect.objectContaining({ type: 'negative', caption: 'Réseau' }));
    expect(mockDialogOK).not.toHaveBeenCalled();
    expect(confirm().attributes('disabled')).toBeUndefined();
  });

  it('se ferme si la chronique ouverte change', async () => {
    openAs('manual');
    mockState.sharedState.currentObservation = null;
    await flushPromises();
    expect(mockDialogCancel).toHaveBeenCalled();
  });
});
