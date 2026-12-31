/**
 * Réglages « Compter les pauses » et « Compter le temps entre les séances » :
 * lus dans la chronique, transmis au calcul, enregistrés dans sa `meta`.
 */
import { effectScope, nextTick, reactive } from 'vue';
import { ReadingTypeEnum } from '@actograph/core';

const mockGeneral = jest.fn().mockResolvedValue({ totalDuration: 0, categories: [] });
const mockCategory = jest.fn().mockResolvedValue({ categoryId: 'c', observables: [] });
const mockConditional = jest.fn().mockResolvedValue({ conditions: [], targetCategory: null, filteredDuration: 0 });
const mockUpdate = jest.fn();

jest.mock('vue-i18n', () => ({ useI18n: () => ({ t: (key: string) => key }) }));
jest.mock('@services/observations/statistics.service', () => ({
  statisticsService: {
    getGeneralStatistics: (...args: unknown[]) => mockGeneral(...args),
    getCategoryStatistics: (...args: unknown[]) => mockCategory(...args),
    getConditionalStatistics: (...args: unknown[]) => mockConditional(...args),
  },
}));
jest.mock('@services/observations/index.service', () => ({
  observationService: { update: (...args: unknown[]) => mockUpdate(...args) },
}));
jest.mock('src/composables/use-observation', () => ({ useObservation: () => mockObservation }));

const mockObservation = {
  sharedState: reactive({
    currentObservation: { id: 7, meta: undefined } as { id: number; meta?: Record<string, unknown> } | null,
  }),
  readings: { sharedState: reactive({ currentReadings: [] as Array<{ type: ReadingTypeEnum; dateTime: Date }> }) },
  protocol: { sharedState: reactive({ currentProtocol: null }) },
};

import { useStatistics } from '../index';

const flush = () => new Promise((resolve) => setTimeout(resolve, 0));

describe('useStatistics : place des pauses', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mockObservation.sharedState.currentObservation = { id: 7, meta: undefined };
    mockObservation.readings.sharedState.currentReadings = [];
    mockUpdate.mockImplementation(async (_id: number, body: { meta: Record<string, unknown> }) => ({
      id: 7, meta: { ...(mockObservation.sharedState.currentObservation?.meta ?? {}), ...body.meta },
    }));
  });

  it('compte les pauses par défaut et le dit au calcul', async () => {
    const statistics = useStatistics();
    expect(statistics.computedState.pausesCounted.value).toBe(true);
    await statistics.methods.loadGeneralStatistics();
    await statistics.methods.loadCategoryStatistics('c');
    expect(mockGeneral).toHaveBeenLastCalledWith(7, true, true);
    expect(mockCategory).toHaveBeenLastCalledWith(7, 'c', true, true);
  });

  it('ne propose le réglage que si la chronique contient une pause', () => {
    const statistics = useStatistics();
    expect(statistics.computedState.hasPauses.value).toBe(false);
    mockObservation.readings.sharedState.currentReadings = [
      { type: ReadingTypeEnum.PAUSE_START, dateTime: new Date(1000) },
    ];
    expect(statistics.computedState.hasPauses.value).toBe(true);
  });

  it('exclure les pauses : enregistré dans la chronique, tout ce qui est affiché est recalculé', async () => {
    const statistics = useStatistics();
    const request = { targetCategoryId: 'c', groupOperator: 'AND', conditionGroups: [] } as never;
    await statistics.methods.loadGeneralStatistics();
    await statistics.methods.loadCategoryStatistics('c');
    await statistics.methods.loadConditionalStatistics(request);
    jest.clearAllMocks();

    await statistics.methods.setPausesCounted(false);
    await flush();

    expect(statistics.computedState.pausesCounted.value).toBe(false);
    expect(mockObservation.sharedState.currentObservation?.meta).toMatchObject({ pausesInStatistics: 'excluded' });
    expect(mockUpdate).toHaveBeenCalledWith(7, { meta: { pausesInStatistics: 'excluded' } });
    expect(mockGeneral).toHaveBeenCalledWith(7, false, true);
    expect(mockCategory).toHaveBeenCalledWith(7, 'c', false, true);
    expect(mockConditional).toHaveBeenCalledWith(7, request, false, true);

    // Revenir au défaut recalcule de nouveau, pauses comptées.
    jest.clearAllMocks();
    await statistics.methods.setPausesCounted(true);
    await flush();
    expect(mockUpdate).toHaveBeenCalledWith(7, { meta: { pausesInStatistics: 'counted' } });
    expect(mockGeneral).toHaveBeenCalledWith(7, true, true);
  });

  it('un choix identique ne fait rien', async () => {
    const statistics = useStatistics();
    await statistics.methods.setPausesCounted(true);
    expect(mockUpdate).not.toHaveBeenCalled();
    expect(mockGeneral).not.toHaveBeenCalled();
  });
});

describe('useStatistics : temps entre les séances', () => {
  const reading = (type: ReadingTypeEnum, time: number) => ({ type, dateTime: new Date(time) });
  const { START, STOP } = ReadingTypeEnum;

  beforeEach(() => {
    jest.clearAllMocks();
    mockObservation.sharedState.currentObservation = { id: 7, meta: undefined };
    mockObservation.readings.sharedState.currentReadings = [];
    mockUpdate.mockImplementation(async (_id: number, body: { meta: Record<string, unknown> }) => ({ id: 7, meta: body.meta }));
  });

  it('ne propose le réglage que s’il y a du temps entre deux séances', () => {
    const { hasSessionGaps } = useStatistics().computedState;
    const first = [reading(START, 1000), reading(STOP, 2000)];
    mockObservation.readings.sharedState.currentReadings = first;
    expect(hasSessionGaps.value).toBe(false);
    mockObservation.readings.sharedState.currentReadings = [...first, reading(START, 2000), reading(STOP, 3000)];
    expect(hasSessionGaps.value).toBe(false);
    mockObservation.readings.sharedState.currentReadings = [...first, reading(START, 5000), reading(STOP, 6000)];
    expect(hasSessionGaps.value).toBe(true);
  });

  it('exclure ce temps : enregistré à part des pauses, puis recalculé', async () => {
    const statistics = useStatistics();
    const category = { pauseDuration: 60_000, sessionGapDuration: 60_000 };
    expect(statistics.computedState.sessionGapsCounted.value).toBe(true);
    expect(statistics.methods.describeSetAsideTime(category))
      .toEqual(['statisticsUi.pausesCountedCaption', 'statisticsUi.sessionGapsCountedCaption']);

    await statistics.methods.setSessionGapsCounted(false);
    await flush();

    expect(mockUpdate).toHaveBeenCalledWith(7, { meta: { sessionGapsInStatistics: 'excluded' } });
    expect(mockGeneral).toHaveBeenLastCalledWith(7, true, false);
    expect(statistics.methods.describeSetAsideTime(category))
      .toEqual(['statisticsUi.pausesCountedCaption', 'statisticsUi.sessionGapsExcludedCaption']);
    expect(statistics.methods.describeSetAsideTime({ pauseDuration: 0 })).toEqual([]);
  });
});

describe('useStatistics : réponses en retard', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mockObservation.sharedState.currentObservation = { id: 7, meta: undefined };
  });
  const later = () => {
    let send: (value: unknown) => void = () => undefined;
    const answer = new Promise((resolve) => { send = resolve; });
    return { answer, send };
  };

  it('garde la dernière catégorie demandée, quel que soit l’ordre des réponses', async () => {
    const { methods, sharedState } = useStatistics();
    const [first, second] = [later(), later()];
    mockCategory.mockReturnValueOnce(first.answer).mockReturnValueOnce(second.answer);
    const loads = [methods.loadCategoryStatistics('a'), methods.loadCategoryStatistics('b')];
    second.send({ categoryId: 'b', observables: [] });
    await loads[1];
    expect(sharedState.loading).toBe(true);
    first.send({ categoryId: 'a', observables: [] });
    await loads[0];
    expect(sharedState.loading).toBe(false);
    expect(sharedState.categoryStatistics?.categoryId).toBe('b');
  });

  it('oublie la chronique précédente, même après la fermeture de la page qui surveillait', async () => {
    const scope = effectScope();
    const { methods, sharedState } = scope.run(() => useStatistics())!;
    await methods.loadCategoryStatistics('c');
    const slow = later();
    mockGeneral.mockReturnValueOnce(slow.answer);
    const load = methods.loadGeneralStatistics();
    scope.stop();
    mockObservation.sharedState.currentObservation = { id: 8, meta: undefined };
    await nextTick();
    slow.send({ totalDuration: 1, categories: [] });
    await load;
    expect(sharedState.categoryStatistics).toBeNull();
    expect(sharedState.generalStatistics).toBeNull();
  });
});
