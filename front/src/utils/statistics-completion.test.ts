/**
 * @jest-environment jsdom
 * @jest-environment-options {"customExportConditions":["node","node-addons"]}
 */
import { mount } from '@vue/test-utils';
import { reactive, ref, nextTick } from 'vue';
import { ReadingTypeEnum, type IReading } from '@actograph/core';
import { askDialog } from 'src/utils/dialog-promise';
import StatisticsPage from '../pages/userspace/statistics/Index.vue';

const mockNotify = jest.fn();
jest.mock('quasar', () => ({ ...jest.requireActual('quasar'), useQuasar: () => ({ notify: mockNotify }) }));
jest.mock('vue-i18n', () => ({ useI18n: () => ({ t: (key: string) => key }) }));
jest.mock('src/utils/dialog-promise', () => ({ askDialog: jest.fn() }));
jest.mock('src/composables/use-window-sync', () => ({ useWindowSync: () => ({ canEdit: () => true }) }));
jest.mock('src/composables/use-observation/use-readings', () => ({ waitForPendingReadingSynchronization: jest.fn().mockResolvedValue(undefined) }));
jest.mock('src/pages/userspace/observation/_components/readings-side/EditReadingDialog.vue', () => ({ name: 'EditReadingDialog' }));
jest.mock('src/composables/use-observation', () => ({ useObservation: () => mockObservation }));
jest.mock('src/composables/use-statistics', () => ({ useStatistics: () => ({
  computedState: { canCalculateStatistics: ref(true), hasPauses: mockHasPauses, pausesCounted: mockPausesCounted, hasSessionGaps: mockHasSessionGaps, sessionGapsCounted: ref(true) },
  sharedState: mockStatistics,
  methods: { loadGeneralStatistics: mockLoad, setPausesCounted: mockSetPausesCounted, setSessionGapsCounted: mockSetSessionGapsCounted },
}) }));
jest.mock('src/composables/use-statistics/use-statistics-export', () => ({ useStatisticsExport: () => ({}) }));
jest.mock('src/composables/use-license', () => ({ useLicense: () => ({ isStudentAccess: ref(false) }) }));
jest.mock('src/composables/use-app-resume', () => ({ emitChartsRefresh: jest.fn() }));
jest.mock('@lib-improba/components', () => ({ DPage: { template: '<main><slot /></main>' } }));
jest.mock('../pages/userspace/statistics/_components/GeneralStatisticsView.vue', () => ({ render: () => null }));
jest.mock('../pages/userspace/statistics/_components/CategoryStatisticsView.vue', () => ({ render: () => null }));
jest.mock('../pages/userspace/statistics/_components/ConditionalStatisticsView.vue', () => ({ render: () => null }));
jest.mock('../pages/userspace/_components/ReadingsAfterLastStopBanner.vue', () => ({ render: () => null }));
jest.mock('../pages/userspace/_components/UnmatchedReadingsBanner.vue', () => ({ render: () => null }));

const mockStatistics = reactive({ loading: false, conditionalStatistics: null as unknown });
const mockLoad = jest.fn().mockResolvedValue(undefined);
const mockHasPauses = ref(false);
const mockPausesCounted = ref(true);
const mockSetPausesCounted = jest.fn().mockResolvedValue(undefined);
const mockHasSessionGaps = ref(false);
const mockSetSessionGapsCounted = jest.fn().mockResolvedValue(undefined);
const mockSync = jest.fn().mockResolvedValue(undefined);
const mockReadings = reactive({ currentReadings: [] as IReading[] });
const mockObservation = {
  sharedState: reactive({ currentObservation: { id: 1, meta: undefined as Record<string, unknown> | undefined }, readOnlyObservation: null }),
  readings: { sharedState: mockReadings, methods: {
    addReading: (added: IReading) => { mockReadings.currentReadings.push(added); }, synchronizeReadings: mockSync,
  } },
};
const slot = { template: '<div><slot /></div>' };
const mountPage = () => mount(StatisticsPage, { global: { directives: { 'close-popup': {} }, stubs: {
  DPage: slot, QTabs: true, QTab: true, QBtn: true, QSeparator: true, QBanner: slot,
  QIcon: true, QTabPanels: true, QTabPanel: true, QMenu: true, QTooltip: true,
  QToggle: {
    props: ['modelValue', 'label'], emits: ['update:modelValue'],
    template: '<button role="switch" :aria-checked="String(modelValue)" @click="$emit(\'update:modelValue\', !modelValue)">{{ label }}</button>',
  },
} } });
const marker = (type: ReadingTypeEnum, ms: number) => ({ type, dateTime: new Date(ms), name: String(type) });
it.each([false, true])('warns without FIN with START=%p and clears the warning when FIN is added', async (hasStart) => {
  mockObservation.readings.sharedState.currentReadings = [
    ...(hasStart ? [marker(ReadingTypeEnum.START, 1000)] : []),
    marker(ReadingTypeEnum.DATA, 2000),
  ];
  const wrapper = mountPage();
  expect(wrapper.get('[role="alert"]').text()).toContain('statisticsUi.missingStopWarning');
  mockObservation.readings.sharedState.currentReadings.push(marker(ReadingTypeEnum.STOP, 3000));
  await nextTick();
  expect(wrapper.find('[role="alert"]').exists()).toBe(false);
  mockObservation.readings.sharedState.currentReadings.push(marker(ReadingTypeEnum.START, 4000));
  await nextTick();
  expect(wrapper.get('[role="alert"]').text()).toContain('statisticsUi.missingStopWarning');
  wrapper.unmount();
});

describe('réglage « Compter les pauses »', () => {
  beforeEach(() => {
    mockSetPausesCounted.mockClear();
    mockObservation.sharedState.currentObservation = { id: 1, meta: undefined };
    mockReadings.currentReadings = [marker(ReadingTypeEnum.START, 1000), marker(ReadingTypeEnum.DATA, 2000), marker(ReadingTypeEnum.STOP, 3000)];
  });
  afterEach(() => { mockHasPauses.value = false; mockPausesCounted.value = true; mockHasSessionGaps.value = false; });

  it('n’est proposé que si la chronique contient des pauses', () => {
    const wrapper = mountPage();
    expect(wrapper.find('[data-test="pauses-counted-toggle"]').exists()).toBe(false);
    wrapper.unmount();
  });

  it('est activé par défaut et transmet le nouveau choix', async () => {
    mockHasPauses.value = true;
    const wrapper = mountPage();
    const toggle = wrapper.get('[data-test="pauses-counted-toggle"]');
    expect(toggle.attributes('aria-checked')).toBe('true');
    expect(toggle.text()).toContain('statisticsUi.pausesToggleLabel');
    await toggle.trigger('click');
    expect(mockSetPausesCounted).toHaveBeenCalledWith(false);
    wrapper.unmount();
  });

  it('le temps entre les séances a sa propre bascule, seulement s’il y en a', async () => {
    let wrapper = mountPage();
    expect(wrapper.find('[data-test="session-gaps-counted-toggle"]').exists()).toBe(false);
    wrapper.unmount();
    mockHasSessionGaps.value = true;
    wrapper = mountPage();
    const toggle = wrapper.get('[data-test="session-gaps-counted-toggle"]');
    expect(toggle.attributes('aria-checked')).toBe('true');
    await toggle.trigger('click');
    expect(mockSetSessionGapsCounted).toHaveBeenCalledWith(false);
    wrapper.unmount();
  });
});

describe('chronique manuelle qui exige un relevé Fin', () => {
  const ask = askDialog as jest.Mock;
  beforeEach(() => {
    mockLoad.mockClear();
    mockObservation.sharedState.currentObservation = { id: 1, meta: { entryMode: 'manual', endRequired: true } };
    mockReadings.currentReadings = [marker(ReadingTypeEnum.START, 1000), marker(ReadingTypeEnum.DATA, 2000)];
  });

  it('n’affiche aucun chiffre, puis les charge une fois la fin ajoutée et enregistrée', async () => {
    const wrapper = mountPage();
    expect(wrapper.get('[role="alert"]').text()).toContain('statisticsUi.endRequiredTitle');
    expect(wrapper.find('.statistics-workspace').exists()).toBe(false);
    expect(mockLoad).not.toHaveBeenCalled();

    let saved: () => void = () => undefined;
    mockSync.mockReturnValueOnce(new Promise<void>((resolve) => { saved = resolve; }));
    ask.mockResolvedValueOnce({ type: ReadingTypeEnum.STOP, name: 'Fin', dateTime: new Date(9000) });
    await wrapper.get('[data-test="add-end"]').trigger('click');
    await new Promise(process.nextTick);
    expect(ask.mock.calls[0][0].componentProps.minDateTime).toEqual(new Date(2000));
    // Pas encore enregistrée : l'API donnerait des chiffres sans la fin.
    expect(wrapper.find('.statistics-workspace').exists()).toBe(false);
    expect(mockLoad).not.toHaveBeenCalled();
    saved();
    await new Promise(process.nextTick);
    await nextTick();
    expect(mockReadings.currentReadings.at(-1)).toMatchObject({ type: ReadingTypeEnum.STOP, dateTime: new Date(9000) });
    expect(wrapper.find('.statistics-workspace').exists()).toBe(true);
    expect(mockLoad).toHaveBeenCalledTimes(1);
    wrapper.unmount();
  });

  it('après un échec, garde les chiffres masqués et réessaie sans redemander ni doubler la fin', async () => {
    const wrapper = mountPage();
    mockStatistics.conditionalStatistics = { ancien: true };
    const log = jest.spyOn(console, 'error').mockImplementation(() => undefined);
    ask.mockClear();
    ask.mockResolvedValueOnce({ type: ReadingTypeEnum.STOP, name: 'Fin', dateTime: new Date(9000) });
    mockSync.mockRejectedValueOnce(new Error('réseau'));
    await wrapper.get('[data-test="add-end"]').trigger('click');
    await new Promise(process.nextTick);
    expect(mockNotify).toHaveBeenCalledWith(expect.objectContaining({ type: 'negative' }));
    expect(wrapper.find('.statistics-workspace').exists()).toBe(false);
    await wrapper.get('[data-test="add-end"]').trigger('click');
    await new Promise(process.nextTick);
    await nextTick();
    expect(ask).toHaveBeenCalledTimes(1);
    expect(mockReadings.currentReadings.filter((r) => r.type === ReadingTypeEnum.STOP)).toHaveLength(1);
    expect(wrapper.find('.statistics-workspace').exists()).toBe(true);
    // Un calcul avancé fait avec une autre fin n'est pas conservé.
    expect(mockStatistics.conditionalStatistics).toBeNull();
    log.mockRestore();
    wrapper.unmount();
  });

  it('ne masque pas une autre chronique ouverte pendant l’enregistrement', async () => {
    const wrapper = mountPage();
    let saved: () => void = () => undefined;
    mockSync.mockReturnValueOnce(new Promise<void>((resolve) => { saved = resolve; }));
    ask.mockResolvedValueOnce({ type: ReadingTypeEnum.STOP, name: 'Fin', dateTime: new Date(9000) });
    await wrapper.get('[data-test="add-end"]').trigger('click');
    await new Promise(process.nextTick);
    mockObservation.sharedState.currentObservation = { id: 2, meta: {} };
    await nextTick();
    expect(wrapper.find('.statistics-workspace').exists()).toBe(true);
    saved();
    await new Promise(process.nextTick);
    wrapper.unmount();
  });

  it('n’ajoute rien si la personne annule', async () => {
    const wrapper = mountPage();
    ask.mockResolvedValueOnce(null);
    await wrapper.get('[data-test="add-end"]').trigger('click');
    await nextTick();
    expect(mockReadings.currentReadings).toHaveLength(2);
    expect(wrapper.find('.statistics-workspace').exists()).toBe(false);
    wrapper.unmount();
  });
});
