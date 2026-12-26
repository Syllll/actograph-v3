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
});

describe('menu de la chronique', () => {
  const CLASSIC = ['protocol', 'observation', 'graph', 'statistics'];
  const ATELIER = ['atelier', 'statistics'];
  const COMMON_PAGES = ['user_home', 'user_statistics', 'user_license'];
  const FULL_PAGES = [['user_protocol', 'protocol'], ['user_observation', 'observation'], ['user_analyse', 'graph']];
  const ALL_PAGES = [...COMMON_PAGES, 'user_atelier', ...FULL_PAGES.map(([page]) => page)];
  const menu = () => {
    const nav = navigation();
    return {
      nav,
      keys: () => nav.steps.value.map((step) => step.key),
      /** Page hors du menu : retour, puis pages voisines. */
      detour: () => nav.detour.value && [nav.detour.value.back.key, ...nav.detour.value.steps.map((step) => step.key)],
    };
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

  it('Parcours : le même menu sur toutes les pages, quel que soit le chemin', async () => {
    const { keys } = menu();
    // `full` : valeur laissée par la 3.3.0.
    for (const observation of [parcours(), legacyParcours(), parcours({ interface: 'full' })]) {
      open(observation);
      for (const from of ALL_PAGES) {
        for (const to of ALL_PAGES) {
          await goTo(from);
          await goTo(to);
          expect([from, to, keys()]).toEqual([from, to, ATELIER]);
        }
      }
    }
    expect(mockReplace).not.toHaveBeenCalled();
  });

  it('autres types : le menu habituel sur toutes les pages, sans barre de retour', async () => {
    const { keys, detour } = menu();
    for (const observation of OTHER_TYPES) {
      open(observation);
      for (const page of ALL_PAGES) {
        await goTo(page);
        expect([page, keys(), detour()]).toEqual([page, CLASSIC, null]);
      }
    }
  });

  it('Parcours sur une page complète : retour à l’Atelier et passage entre ces pages', async () => {
    open(parcours());
    mockState.readings.sharedState.currentReadings = [{}];
    const { nav, detour } = menu();
    for (const [page, key] of FULL_PAGES) {
      await goTo(page);
      expect(detour()).toEqual(['atelier', 'protocol', 'observation', 'graph']);
      expect(nav.detour.value!.steps.filter((step) => step.isActive()).map((step) => step.key)).toEqual([key]);
      // Le menu ne prétend pas que l'on est dans l'Atelier.
      expect(nav.steps.value.some((step) => step.isActive())).toBe(false);
    }
    nav.navigateTo(nav.detour.value!.steps[0]);
    expect(mockPush).toHaveBeenLastCalledWith({ name: 'user_protocol' });
    nav.navigateTo(nav.detour.value!.back);
    await nextTick();
    expect(mockPush).toHaveBeenLastCalledWith({ name: 'user_atelier' });
    expect(detour()).toBeNull();
  });

  it('pas de barre de retour sur une page du menu, une page commune ou sans chronique', async () => {
    const { detour } = menu();
    open(parcours());
    for (const page of ['user_atelier', ...COMMON_PAGES]) {
      await goTo(page);
      expect([page, detour()]).toEqual([page, null]);
    }
    open(null);
    await goTo('user_analyse');
    expect(detour()).toBeNull();
  });

  it('conversion sur la page affichée : menu et barre suivent le nouveau type', async () => {
    open(manual());
    const { keys, detour } = menu();
    await goTo('user_analyse');
    expect([keys(), detour()]).toEqual([CLASSIC, null]);
    open(parcours());
    expect([keys(), detour()?.[0]]).toEqual([ATELIER, 'atelier']);
    open(manual());
    expect([keys(), detour()]).toEqual([CLASSIC, null]);
  });

  it('en lecture seule : même menu et même retour, rien n’étant écrit', async () => {
    open(parcours());
    mockState.sharedState.readOnlyObservation = { id: 7 };
    const { nav, keys, detour } = menu();
    await goTo('user_analyse');
    expect(keys()).toEqual(ATELIER);
    nav.navigateTo(nav.steps.value[0]);
    await nextTick();
    expect(mockPush).toHaveBeenCalledWith({ name: 'user_atelier' });
    expect(detour()).toBeNull();
    expect(mockState.sharedState.currentObservation).toEqual(parcours());
  });

  it('ouvrir l’Atelier à un autre type dans le registre suffit : une entrée de plus, sur toutes les pages', async () => {
    const direct = CHRONICLE_TYPES.direct as { interfaces: unknown };
    const before = direct.interfaces;
    direct.interfaces = ['full', 'atelier'];
    try {
      open({ id: 7, name: 'Direct', mode: 'calendar', meta: {} });
      const { nav, keys, detour } = menu();
      for (const page of ALL_PAGES) {
        await goTo(page);
        // Toutes les pages sont au menu : pas de barre.
        expect([page, keys(), detour()]).toEqual([page, ['atelier', ...CLASSIC], null]);
      }
      expect(nav.steps.value.map((step) => !!step.secondary)).toEqual([true, false, false, false, false]);
      nav.navigateTo(nav.steps.value[0]);
      await nextTick();
      expect(mockPush).toHaveBeenLastCalledWith({ name: 'user_atelier' });
    } finally {
      direct.interfaces = before;
    }
  });
});

describe('setChronicleInterface', () => {
  it('interface complète : ouvre le Graphe, le Protocole sans relevé, ou la page demandée', async () => {
    open(parcours());
    mockState.readings.sharedState.currentReadings = [{}];
    const { setChronicleInterface, chronicleInterface: menuOf, pageInterface } = chronicleInterface();
    await setChronicleInterface('full');
    expect(mockPush).toHaveBeenLastCalledWith({ name: 'user_analyse' });
    // La page change d'interface, pas la chronique.
    expect([menuOf.value, pageInterface.value]).toEqual(['atelier', 'full']);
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
  it('flèches du projet : garde une étape disponible ou rejoint la page adaptée au nouveau type', async () => {
    const nav = navigation();
    mockState.readings.sharedState.currentReadings = [{}];
    open(parcours());
    await nav.openFromProject('user_protocol');
    expect(currentRoute.value.name).toBe('user_atelier');
    await nav.openFromProject('user_statistics');
    expect(currentRoute.value.name).toBe('user_statistics');
    for (const other of OTHER_TYPES) {
      open(other);
      await nav.openFromProject('user_atelier');
      expect(currentRoute.value.name).toBe('user_analyse');
      await nav.openFromProject('user_protocol');
      expect(currentRoute.value.name).toBe('user_protocol');
    }
    mockState.readings.sharedState.currentReadings = [];
    await nav.openFromProject('user_statistics');
    expect(currentRoute.value.name).toBe('user_protocol');
  });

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
