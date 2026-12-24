/**
 * @jest-environment jsdom
 * @jest-environment-options {"customExportConditions":["node","node-addons"]}
 */
import { effectScope, nextTick, reactive, ref } from 'vue';
import { CHRONICLE_TYPES, buildChronicleCreation } from '@actograph/core';
import {
  interfaceOfRoute,
  resolveCreationRouteName,
  resolveRestoredRouteName,
  useChronicleInterface,
} from './index';
import { useChronicleNavigation } from 'src/composables/use-chronicle-navigation';
import { observationGraphMetaPersistQueue } from 'src/utils/observation-meta-update';

const mockPush = jest.fn(async (_to: unknown) => undefined);
// L'API fusionne le `meta` reçu avec celui enregistré.
const mockUpdate = jest.fn(async (_id: number, payload: { meta: Record<string, unknown> }) =>
  ({ meta: { ...(mockState.sharedState.currentObservation?.meta ?? {}), ...payload.meta } }));
const mockCanEdit = jest.fn((_id?: number | null) => true);
const mockReplace = jest.fn(async (_to: unknown) => undefined);
const currentRoute = ref({ name: 'user_home' as string });
const mockNotify = jest.fn();
const mockState = reactive({
  sharedState: {
    currentObservation: null as Record<string, any> | null,
    readOnlyObservation: null as Record<string, any> | null,
    loading: false,
  },
  readings: { sharedState: { currentReadings: [] as unknown[] } },
});

jest.mock('quasar', () => ({ Notify: { create: (options: unknown) => mockNotify(options) } }));
jest.mock('vue-router', () => ({ useRouter: () => ({ push: mockPush, replace: mockReplace, currentRoute }) }));
jest.mock('vue-i18n', () => ({ useI18n: () => ({ t: (key: string) => key, locale: { value: 'fr' } }) }));
jest.mock('src/composables/use-observation', () => ({ useObservation: () => mockState }));
jest.mock('src/composables/use-window-sync', () => ({ useWindowSync: () => ({ canEdit: mockCanEdit }) }));
jest.mock('@services/observations/index.service', () => ({
  observationService: { update: (id: number, payload: { meta: Record<string, unknown> }) => mockUpdate(id, payload) },
}));

type Meta = Record<string, unknown>;
const parcours = (meta: Meta = {}) => {
  const creation = buildChronicleCreation('parcours');
  return { id: 7, name: 'Parcours', mode: creation.mode as string, meta: { ...creation.meta, ...meta } };
};
/** Parcours des versions 3.1.12 et 3.1.13, sans type déclaré. */
const legacyParcours = () =>
  ({ id: 7, name: 'Ancien', mode: 'calendar', meta: { entryMode: 'manual', endRequired: true, interface: 'parcours' } });
const manual = (meta: Meta = {}, mode = 'calendar') =>
  ({ id: 7, name: 'Notes', mode, meta: { entryMode: 'manual', endRequired: true, ...meta } });
const OTHER_TYPES = [
  manual(),
  manual({}, 'chronometer'),
  { id: 7, name: 'Direct', mode: 'calendar', meta: {} },
  { id: 7, name: 'Chrono', mode: 'chronometer', meta: null },
  { id: 7, name: 'Vidéo', mode: 'chronometer', videoPath: '/a.mp4', meta: {} },
  // Une préférence que le type ne propose pas est sans effet.
  { id: 7, name: 'Direct', mode: 'calendar', meta: { interface: 'atelier' } },
  { id: 7, name: 'Chrono', mode: 'chronometer', meta: { interface: 'parcours' } },
];

const open = (observation: Record<string, any> | null) => { mockState.sharedState.currentObservation = observation; };
const goTo = async (name: string) => { currentRoute.value = { name }; await nextTick(); };
const currentMeta = () => mockState.sharedState.currentObservation?.meta;

/** Les veilles de la navigation s'arrêtent avec chaque test. */
let scope = effectScope();
const navigation = () => scope.run(() => useChronicleNavigation())!;
const chronicleInterface = () => scope.run(() => useChronicleInterface())!;

beforeEach(() => {
  jest.clearAllMocks();
  scope = effectScope();
  open(null);
  mockState.sharedState.readOnlyObservation = null;
  mockState.sharedState.loading = false;
  mockState.readings.sharedState.currentReadings = [];
  currentRoute.value = { name: 'user_home' };
});
afterEach(() => scope.stop());

describe('pages des interfaces', () => {
  it('chaque page propre appartient à une seule interface ; les autres sont communes', () => {
    expect(interfaceOfRoute('user_atelier')).toBe('atelier');
    for (const page of ['user_protocol', 'user_observation', 'user_analyse']) expect(interfaceOfRoute(page)).toBe('full');
    for (const page of ['user_home', 'user_statistics', undefined, null]) expect(interfaceOfRoute(page)).toBeNull();
  });

  it('après création : l’Atelier pour un Parcours, la page habituelle sinon', () => {
    expect(resolveCreationRouteName(buildChronicleCreation('parcours'), 'user_protocol')).toBe('user_atelier');
    expect(resolveCreationRouteName(buildChronicleCreation('manual'), 'user_protocol')).toBe('user_protocol');
    expect(resolveCreationRouteName({ mode: 'calendar' }, 'user_observation')).toBe('user_observation');
  });

  it('page restaurée : celle de l’adresse, sauf si elle est d’une autre interface', () => {
    for (const observation of OTHER_TYPES) {
      for (const page of ['user_protocol', 'user_observation', 'user_analyse', 'user_statistics']) {
        expect(resolveRestoredRouteName(page, observation)).toBe(page);
      }
      expect(resolveRestoredRouteName('user_atelier', observation)).toBe('user_observation');
    }
    for (const observation of [parcours(), legacyParcours()]) {
      expect(resolveRestoredRouteName('user_protocol', observation)).toBe('user_atelier');
      expect(resolveRestoredRouteName('user_analyse', observation)).toBe('user_atelier');
      expect(resolveRestoredRouteName('user_statistics', observation)).toBe('user_statistics');
      expect(resolveRestoredRouteName('user_atelier', observation)).toBe('user_atelier');
    }
    expect(resolveRestoredRouteName('user_analyse', parcours({ interface: 'full' }))).toBe('user_analyse');
  });
});

describe('menu de la chronique', () => {
  const keys = () => navigation().steps.value.map((step) => step.key);
  const CLASSIC = ['protocol', 'observation', 'graph', 'statistics'];

  it('sans chronique, ou avec un type sans Atelier : le menu habituel', () => {
    expect(keys()).toEqual(CLASSIC);
    for (const observation of OTHER_TYPES) {
      open(observation);
      expect(keys()).toEqual(CLASSIC);
    }
  });

  it('Parcours : Atelier et Statistiques', () => {
    for (const observation of [parcours(), legacyParcours()]) {
      open(observation);
      expect(navigation().steps.value.map((step) => [step.key, step.route.name, step.disabled, !!step.secondary])).toEqual([
        ['atelier', 'user_atelier', false, false],
        ['statistics', 'user_statistics', true, false],
      ]);
    }
  });

  it('Parcours en interface complète : « Atelier » en tête, puis les étapes', () => {
    open(parcours({ interface: 'full' }));
    const steps = navigation().steps.value;
    expect(steps.map((step) => step.key)).toEqual(['atelier', ...CLASSIC]);
    expect(steps[0].secondary).toBe(true);
    expect(steps[0].run).toBeDefined();
    expect(steps.slice(1).every((step) => !step.secondary && !step.run)).toBe(true);
  });

  it('en lecture seule ou non modifiable ici : pas d’entrée « Atelier »', () => {
    open(parcours({ interface: 'full' }));
    mockState.sharedState.readOnlyObservation = { id: 7 };
    expect(keys()).toEqual(CLASSIC);
    mockState.sharedState.readOnlyObservation = null;
    mockCanEdit.mockReturnValueOnce(false);
    expect(keys()).toEqual(CLASSIC);
  });

  it('l’entrée « Atelier » pose la préférence puis ouvre l’Atelier', async () => {
    open(parcours({ interface: 'full' }));
    const nav = navigation();
    nav.navigateTo(nav.steps.value[0]);
    await observationGraphMetaPersistQueue.whenIdle(7);
    expect(currentMeta()).toEqual(parcours({ interface: 'atelier' }).meta);
    expect(mockUpdate).toHaveBeenCalledWith(7, { meta: { interface: 'atelier' } });
    expect(mockPush).toHaveBeenCalledWith({ name: 'user_atelier' });
  });

  it('ouvrir l’Atelier à un autre type dans le registre suffit : menu et bascule suivent', async () => {
    const direct = CHRONICLE_TYPES.direct as { interfaces: unknown };
    const before = direct.interfaces;
    direct.interfaces = ['full', 'atelier'];
    try {
      open({ id: 7, name: 'Direct', mode: 'calendar', meta: {} });
      expect(keys()).toEqual(['atelier', ...CLASSIC]);
      await chronicleInterface().setChronicleInterface('atelier');
      await observationGraphMetaPersistQueue.whenIdle(7);
      expect(mockPush).toHaveBeenLastCalledWith({ name: 'user_atelier' });
      expect(keys()).toEqual(['atelier', 'statistics']);
    } finally {
      direct.interfaces = before;
    }
  });
});

describe('setChronicleInterface', () => {
  it('interface complète : ouvre le Graphe, le Protocole sans relevé, ou la page demandée', async () => {
    open(parcours());
    mockState.readings.sharedState.currentReadings = [{}];
    const { setChronicleInterface, chronicleInterface: current } = chronicleInterface();
    await setChronicleInterface('full');
    await observationGraphMetaPersistQueue.whenIdle(7);
    expect(current.value).toBe('full');
    expect(mockUpdate).toHaveBeenCalledWith(7, { meta: { interface: 'full' } });
    expect(mockPush).toHaveBeenLastCalledWith({ name: 'user_analyse' });
    mockState.readings.sharedState.currentReadings = [];
    await setChronicleInterface('full');
    expect(mockPush).toHaveBeenLastCalledWith({ name: 'user_protocol' });
    await setChronicleInterface('full', 'user_statistics');
    expect(mockPush).toHaveBeenLastCalledWith({ name: 'user_statistics' });
    expect(mockUpdate).toHaveBeenCalledTimes(1);
  });

  it('ancien Parcours : le type est déclaré en même temps, pour ne pas le perdre', async () => {
    open(legacyParcours());
    await chronicleInterface().setChronicleInterface('full');
    await observationGraphMetaPersistQueue.whenIdle(7);
    expect(mockUpdate).toHaveBeenCalledWith(7, { meta: { interface: 'full', chronicleType: 'parcours' } });
    expect(navigation().steps.value[0].key).toBe('atelier');
  });

  it('refusé en lecture seule, ou si le type ne propose pas l’interface', async () => {
    open(parcours({ interface: 'full' }));
    mockState.sharedState.readOnlyObservation = { id: 7 };
    await chronicleInterface().setChronicleInterface('atelier');
    mockState.sharedState.readOnlyObservation = null;
    for (const observation of OTHER_TYPES) {
      open(observation);
      await chronicleInterface().setChronicleInterface('atelier');
    }
    expect(mockUpdate).not.toHaveBeenCalled();
    expect(mockPush).not.toHaveBeenCalled();
  });

  it('refusé pendant un changement de type', async () => {
    open(legacyParcours());
    const { setChronicleInterface } = chronicleInterface();
    await observationGraphMetaPersistQueue.runExclusive(7, () => setChronicleInterface('full'));
    expect(mockUpdate).not.toHaveBeenCalled();
    await setChronicleInterface('full');
    await observationGraphMetaPersistQueue.whenIdle(7);
    expect(mockUpdate).toHaveBeenCalledTimes(1);
  });

  it('aller-retour : seul `interface` change dans meta', async () => {
    open(parcours({ categoryGroups: [{ name: 'A', showTitle: true }] }));
    const { meta } = mockState.sharedState.currentObservation!;
    const { setChronicleInterface } = chronicleInterface();
    await setChronicleInterface('full');
    await observationGraphMetaPersistQueue.whenIdle(7);
    await setChronicleInterface('atelier');
    await observationGraphMetaPersistQueue.whenIdle(7);
    expect(currentMeta()).toEqual({ ...meta, interface: 'atelier' });
    expect(mockUpdate.mock.calls.map(([, payload]) => payload)).toEqual([
      { meta: { interface: 'full' } },
      { meta: { interface: 'atelier' } },
    ]);
  });

  it('enregistrement refusé : notification et état local rétabli', async () => {
    open(legacyParcours());
    mockUpdate.mockRejectedValueOnce(new Error('réseau'));
    jest.spyOn(console, 'error').mockImplementationOnce(() => undefined);
    const { setChronicleInterface, chronicleInterface: current } = chronicleInterface();
    await setChronicleInterface('full');
    await observationGraphMetaPersistQueue.whenIdle(7);
    expect(mockNotify).toHaveBeenCalledWith(expect.objectContaining({ type: 'negative' }));
    expect(currentMeta()).toEqual({ ...legacyParcours().meta, chronicleType: null });
    expect(current.value).toBe('atelier');
  });
});

describe('arriver sur une page vaut choix de l’interface', () => {
  it('Parcours : la préférence suit la page, une page commune ne change rien', async () => {
    open(parcours());
    navigation();
    await goTo('user_analyse');
    expect(currentMeta().interface).toBe('full');
    await goTo('user_statistics');
    expect(currentMeta().interface).toBe('full');
    await goTo('user_atelier');
    expect(currentMeta().interface).toBe('atelier');
    await observationGraphMetaPersistQueue.whenIdle(7);
    expect(mockPush).not.toHaveBeenCalled();
    expect(mockReplace).not.toHaveBeenCalled();
  });

  it('type sans Atelier : retour à la page habituelle, sans rien écrire', async () => {
    navigation();
    for (const observation of OTHER_TYPES) {
      await goTo('user_home');
      open(observation);
      await goTo('user_atelier');
      expect(mockReplace).toHaveBeenLastCalledWith({ name: 'user_observation' });
    }
    expect(mockReplace).toHaveBeenCalledTimes(OTHER_TYPES.length);
    expect(mockUpdate).not.toHaveBeenCalled();
  });

  it('chronique ouverte ou convertie depuis l’Atelier : redirigée une fois le chargement fini', async () => {
    open(parcours());
    navigation();
    await goTo('user_atelier');
    mockState.sharedState.loading = true;
    open(manual());
    await nextTick();
    expect(mockReplace).not.toHaveBeenCalled();
    mockState.sharedState.loading = false;
    await nextTick();
    expect(mockReplace).toHaveBeenCalledWith({ name: 'user_observation' });
  });

  it('openPreferredScreen : l’Atelier pour un Parcours, sinon la page en cours', async () => {
    const { openPreferredScreen } = navigation();
    for (const observation of [null, ...OTHER_TYPES, parcours({ interface: 'full' })]) {
      open(observation);
      await openPreferredScreen();
    }
    expect(mockPush).not.toHaveBeenCalled();
    open(legacyParcours());
    await openPreferredScreen();
    expect(mockPush).toHaveBeenCalledWith({ name: 'user_atelier' });
  });
});
