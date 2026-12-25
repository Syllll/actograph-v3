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
  keepsInterface,
  useChronicleInterface,
} from './index';
import { useChronicleNavigation } from 'src/composables/use-chronicle-navigation';

const mockPush = jest.fn(async (to: { name: string }) => { currentRoute.value = to; });
const mockReplace = jest.fn(async (_to: unknown) => undefined);
const currentRoute = ref({ name: 'user_home' as string });
const mockState = reactive({
  sharedState: {
    currentObservation: null as Record<string, any> | null,
    readOnlyObservation: null as Record<string, any> | null,
    loading: false,
  },
  readings: { sharedState: { currentReadings: [] as unknown[] } },
});

jest.mock('vue-router', () => ({ useRouter: () => ({ push: mockPush, replace: mockReplace, currentRoute }) }));
jest.mock('vue-i18n', () => ({ useI18n: () => ({ t: (key: string) => key, locale: { value: 'fr' } }) }));
jest.mock('src/composables/use-observation', () => ({ useObservation: () => mockState }));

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

  it('page restaurée : celle de l’adresse, sauf si le type ne propose pas son interface', () => {
    for (const observation of OTHER_TYPES) {
      for (const page of ['user_protocol', 'user_observation', 'user_analyse', 'user_statistics']) {
        expect(resolveRestoredRouteName(page, observation)).toBe(page);
      }
      expect(resolveRestoredRouteName('user_atelier', observation)).toBe('user_observation');
    }
    for (const observation of [parcours(), legacyParcours()]) {
      expect(resolveRestoredRouteName('user_protocol', observation)).toBe('user_protocol');
      expect(resolveRestoredRouteName('user_analyse', observation)).toBe('user_analyse');
      expect(resolveRestoredRouteName('user_statistics', observation)).toBe('user_statistics');
      expect(resolveRestoredRouteName('user_atelier', observation)).toBe('user_atelier');
    }
  });

  it('seules les Statistiques gardent l’interface d’où l’on vient', () => {
    expect(keepsInterface('user_statistics')).toBe(true);
    for (const page of ['user_home', 'user_atelier', 'user_protocol', undefined]) expect(keepsInterface(page)).toBe(false);
  });
});

describe('menu de la chronique', () => {
  const CLASSIC = ['protocol', 'observation', 'graph', 'statistics'];
  const DETOUR = ['atelier', ...CLASSIC];
  const ATELIER = ['atelier', 'statistics'];
  const menu = () => {
    const nav = navigation();
    return { nav, keys: () => nav.steps.value.map((step) => step.key) };
  };

  it('sans chronique, ou avec un type sans Atelier : le menu habituel', () => {
    const { keys } = menu();
    expect(keys()).toEqual(CLASSIC);
    for (const observation of OTHER_TYPES) {
      open(observation);
      expect(keys()).toEqual(CLASSIC);
    }
  });

  it('Parcours : Atelier et Statistiques', () => {
    const { nav } = menu();
    for (const observation of [parcours(), legacyParcours()]) {
      open(observation);
      expect(nav.steps.value.map((step) => [step.key, step.route.name, step.disabled, !!step.secondary])).toEqual([
        ['atelier', 'user_atelier', false, false],
        ['statistics', 'user_statistics', true, false],
      ]);
    }
  });

  it('Parcours laissé en « full » par la 3.3.0 : le menu de l’Atelier', () => {
    open(parcours({ interface: 'full' }));
    expect(menu().keys()).toEqual(ATELIER);
  });

  it('suit la page affichée : « Atelier » en tête des étapes sur les pages complètes', async () => {
    open(parcours());
    const { nav, keys } = menu();
    for (const page of ['user_protocol', 'user_observation', 'user_analyse']) {
      await goTo(page);
      expect(keys()).toEqual(DETOUR);
    }
    const steps = nav.steps.value;
    expect(steps[0].secondary).toBe(true);
    expect(steps.slice(1).every((step) => !step.secondary && !step.run)).toBe(true);
    await goTo('user_atelier');
    expect(keys()).toEqual(ATELIER);
    expect(mockPush).not.toHaveBeenCalled();
    expect(mockReplace).not.toHaveBeenCalled();
  });

  it('Statistiques gardent le détour ; l’accueil y met fin', async () => {
    open(parcours());
    const { keys } = menu();
    await goTo('user_analyse');
    await goTo('user_statistics');
    expect(keys()).toEqual(DETOUR);
    await goTo('user_home');
    expect(keys()).toEqual(ATELIER);
    await goTo('user_statistics');
    expect(keys()).toEqual(ATELIER);
  });

  it('rouvrir la chronique met fin au détour', async () => {
    open(parcours());
    const { nav, keys } = menu();
    await goTo('user_analyse');
    await goTo('user_statistics');
    await nav.openPreferredScreen();
    await nextTick();
    await goTo('user_statistics');
    expect(keys()).toEqual(ATELIER);
  });

  it('une autre chronique ouverte ne reprend pas le détour', async () => {
    open(parcours());
    const { keys } = menu();
    await goTo('user_analyse');
    await goTo('user_statistics');
    open({ ...parcours(), id: 8 });
    await nextTick();
    expect(keys()).toEqual(ATELIER);
  });

  it('en lecture seule : l’entrée « Atelier » reste, rien n’étant écrit', async () => {
    open(parcours());
    mockState.sharedState.readOnlyObservation = { id: 7 };
    const { keys } = menu();
    await goTo('user_analyse');
    expect(keys()).toEqual(DETOUR);
  });

  it('l’entrée « Atelier » ouvre l’Atelier sans toucher à meta', async () => {
    open(parcours({ interface: 'full' }));
    const { nav, keys } = menu();
    await goTo('user_analyse');
    nav.navigateTo(nav.steps.value[0]);
    await nextTick();
    expect(mockPush).toHaveBeenCalledWith({ name: 'user_atelier' });
    expect(keys()).toEqual(ATELIER);
    expect(mockState.sharedState.currentObservation).toEqual(parcours({ interface: 'full' }));
  });

  it('ouvrir l’Atelier à un autre type dans le registre suffit : menu et bascule suivent', async () => {
    const direct = CHRONICLE_TYPES.direct as { interfaces: unknown };
    const before = direct.interfaces;
    direct.interfaces = ['full', 'atelier'];
    try {
      open({ id: 7, name: 'Direct', mode: 'calendar', meta: {} });
      const { keys } = menu();
      expect(keys()).toEqual(DETOUR);
      await chronicleInterface().setChronicleInterface('atelier');
      await nextTick();
      expect(mockPush).toHaveBeenLastCalledWith({ name: 'user_atelier' });
      expect(keys()).toEqual(ATELIER);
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
    expect(mockPush).toHaveBeenLastCalledWith({ name: 'user_analyse' });
    expect(current.value).toBe('full');
    mockState.readings.sharedState.currentReadings = [];
    await setChronicleInterface('full');
    expect(mockPush).toHaveBeenLastCalledWith({ name: 'user_protocol' });
    await setChronicleInterface('full', 'user_statistics');
    expect(mockPush).toHaveBeenLastCalledWith({ name: 'user_statistics' });
    expect(mockState.sharedState.currentObservation).toEqual(parcours());
  });

  it('refusé si le type ne propose pas l’interface', async () => {
    for (const observation of [null, ...OTHER_TYPES]) {
      open(observation);
      await chronicleInterface().setChronicleInterface('atelier');
    }
    expect(mockPush).not.toHaveBeenCalled();
  });
});

describe('page et chronique', () => {
  it('type sans Atelier : retour à la page habituelle', async () => {
    navigation();
    for (const observation of OTHER_TYPES) {
      await goTo('user_home');
      open(observation);
      await goTo('user_atelier');
      expect(mockReplace).toHaveBeenLastCalledWith({ name: 'user_observation' });
    }
    expect(mockReplace).toHaveBeenCalledTimes(OTHER_TYPES.length);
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
    const { openPreferredScreen } = chronicleInterface();
    for (const observation of [null, ...OTHER_TYPES]) {
      open(observation);
      await openPreferredScreen();
    }
    expect(mockPush).not.toHaveBeenCalled();
    for (const observation of [legacyParcours(), parcours({ interface: 'full' })]) {
      await goTo('user_home');
      open(observation);
      await openPreferredScreen();
    }
    expect(mockPush.mock.calls).toEqual([[{ name: 'user_atelier' }], [{ name: 'user_atelier' }]]);
  });
});
