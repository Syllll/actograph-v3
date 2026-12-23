/**
 * @jest-environment jsdom
 * @jest-environment-options {"customExportConditions":["node","node-addons"]}
 */
import { reactive } from 'vue';
import {
  isAtelierEligible,
  resolveChronicleInterface,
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
const currentRoute = { value: { name: 'user_home' as string } };
const mockState = reactive({
  sharedState: {
    currentObservation: null as Record<string, any> | null,
    readOnlyObservation: null as Record<string, any> | null,
  },
  readings: { sharedState: { currentReadings: [] as unknown[] } },
});

jest.mock('vue-router', () => ({ useRouter: () => ({ push: mockPush, currentRoute }) }));
jest.mock('vue-i18n', () => ({ useI18n: () => ({ t: (key: string) => key, locale: { value: 'fr' } }) }));
jest.mock('src/composables/use-observation', () => ({ useObservation: () => mockState }));
jest.mock('src/composables/use-window-sync', () => ({ useWindowSync: () => ({ canEdit: mockCanEdit }) }));
jest.mock('@services/observations/index.service', () => ({
  observationService: { update: (id: number, payload: { meta: Record<string, unknown> }) => mockUpdate(id, payload) },
}));

const manual = (meta: Record<string, unknown> = {}, mode = 'calendar') =>
  ({ id: 7, name: 'Parcours', mode, meta: { entryMode: 'manual', endRequired: true, ...meta } });

beforeEach(() => {
  jest.clearAllMocks();
  mockState.sharedState.currentObservation = null;
  mockState.sharedState.readOnlyObservation = null;
  mockState.readings.sharedState.currentReadings = [];
});

describe('lecture de la préférence', () => {
  it('éligible : saisie manuelle en mode calendrier seulement', () => {
    expect(isAtelierEligible(manual())).toBe(true);
    expect(isAtelierEligible(manual({}, 'chronometer'))).toBe(false);
    expect(isAtelierEligible({ mode: 'calendar', meta: {} })).toBe(false);
    expect(isAtelierEligible(null)).toBe(false);
  });

  it('ignore la préférence pour une chronique non éligible ou une valeur inconnue', () => {
    expect(resolveChronicleInterface(manual({ interface: 'parcours' }))).toBe('parcours');
    expect(resolveChronicleInterface(manual({ interface: 'parcours' }, 'chronometer'))).toBeNull();
    expect(resolveChronicleInterface(manual({ interface: 'autre' }))).toBeNull();
    expect(resolveChronicleInterface(manual({ interface: null }))).toBeNull();
  });

  it('destination après création : Atelier seulement avec la préférence', () => {
    expect(resolveCreationRouteName({ mode: 'calendar', meta: { entryMode: 'manual', interface: 'parcours' } },
      'user_protocol')).toBe('user_atelier');
    expect(resolveCreationRouteName({ mode: 'calendar', meta: { entryMode: 'manual' } }, 'user_protocol'))
      .toBe('user_protocol');
    expect(resolveCreationRouteName({ mode: 'calendar' }, 'user_observation')).toBe('user_observation');
  });

  it('page restaurée : inchangée sans la préférence, Atelier pour les étapes remplacées', () => {
    for (const page of ['user_protocol', 'user_observation', 'user_analyse', 'user_statistics']) {
      expect(resolveRestoredRouteName(page, manual())).toBe(page);
      expect(resolveRestoredRouteName(page, manual({}, 'chronometer'))).toBe(page);
    }
    expect(resolveRestoredRouteName('user_atelier', manual())).toBe('user_observation');
    const parcours = manual({ interface: 'parcours' });
    expect(resolveRestoredRouteName('user_protocol', parcours)).toBe('user_atelier');
    expect(resolveRestoredRouteName('user_analyse', parcours)).toBe('user_atelier');
    expect(resolveRestoredRouteName('user_statistics', parcours)).toBe('user_statistics');
    expect(resolveRestoredRouteName('user_atelier', parcours)).toBe('user_atelier');
  });
});

describe('menu de la chronique', () => {
  const keys = () => useChronicleNavigation().steps.value.map((step) => step.key);
  const CLASSIC = ['protocol', 'observation', 'graph', 'statistics'];

  it('sans chronique ou chronique non éligible : le menu habituel', () => {
    expect(keys()).toEqual(CLASSIC);
    mockState.sharedState.currentObservation = { id: 3, name: 'Live', mode: 'calendar', meta: {} };
    expect(keys()).toEqual(CLASSIC);
    mockState.sharedState.currentObservation = manual({ interface: 'parcours' }, 'chronometer');
    expect(keys()).toEqual(CLASSIC);
  });

  it('chronique éligible sans la clé : le menu habituel et une entrée discrète « Atelier »', () => {
    mockState.sharedState.currentObservation = manual();
    const steps = useChronicleNavigation().steps.value;
    expect(steps.map((step) => step.key)).toEqual([...CLASSIC, 'atelier']);
    expect(steps.slice(0, 4).every((step) => !step.secondary && !step.run)).toBe(true);
    expect(steps[4].secondary).toBe(true);
  });

  it('en lecture seule ou non modifiable ici : pas d’entrée « Atelier »', () => {
    mockState.sharedState.currentObservation = manual();
    mockState.sharedState.readOnlyObservation = { id: 7 };
    expect(keys()).toEqual(CLASSIC);
    mockState.sharedState.readOnlyObservation = null;
    mockCanEdit.mockReturnValueOnce(false);
    expect(keys()).toEqual(CLASSIC);
  });

  it('avec la préférence : Atelier et Statistiques à la place des étapes', () => {
    mockState.sharedState.currentObservation = manual({ interface: 'parcours' });
    const steps = useChronicleNavigation().steps.value;
    expect(steps.map((step) => [step.key, step.route.name, step.disabled])).toEqual([
      ['atelier', 'user_atelier', false],
      ['statistics', 'user_statistics', true],
    ]);
  });

  it('l’entrée discrète pose la préférence puis ouvre l’Atelier', async () => {
    mockState.sharedState.currentObservation = manual({ readingsView: 'ranges' });
    const nav = useChronicleNavigation();
    nav.navigateTo(nav.steps.value[4]);
    await observationGraphMetaPersistQueue.whenIdle(7);
    expect(mockState.sharedState.currentObservation?.meta).toEqual({
      entryMode: 'manual', endRequired: true, readingsView: 'ranges', interface: 'parcours',
    });
    expect(mockUpdate).toHaveBeenCalledWith(7, { meta: { interface: 'parcours' } });
    expect(mockPush).toHaveBeenCalledWith({ name: 'user_atelier' });
  });
});

describe('setChronicleInterface', () => {
  it('interface complète : retire la préférence et ouvre le Graphe, ou la page demandée', async () => {
    mockState.sharedState.currentObservation = manual({ interface: 'parcours' });
    mockState.readings.sharedState.currentReadings = [{}];
    const { setChronicleInterface, chronicleInterface } = useChronicleInterface();
    await setChronicleInterface(null);
    await observationGraphMetaPersistQueue.whenIdle(7);
    expect(chronicleInterface.value).toBeNull();
    expect(mockUpdate).toHaveBeenCalledWith(7, { meta: { interface: null } });
    expect(mockPush).toHaveBeenLastCalledWith({ name: 'user_analyse' });
    mockState.readings.sharedState.currentReadings = [];
    await setChronicleInterface(null);
    expect(mockPush).toHaveBeenLastCalledWith({ name: 'user_protocol' });
    await setChronicleInterface(null, 'user_statistics');
    expect(mockPush).toHaveBeenLastCalledWith({ name: 'user_statistics' });
    expect(mockUpdate).toHaveBeenCalledTimes(1);
  });

  it("ne pose pas la préférence sur une chronique qui ne peut pas l'utiliser", async () => {
    mockState.sharedState.currentObservation = manual({}, 'chronometer');
    await useChronicleInterface().setChronicleInterface('parcours');
    expect(mockUpdate).not.toHaveBeenCalled();
    expect(mockPush).not.toHaveBeenCalled();
  });
});
