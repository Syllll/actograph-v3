/**
 * Réglage « Compter les pauses » : lu dans la chronique, transmis au calcul,
 * enregistré dans sa `meta`.
 */
import { reactive } from 'vue';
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
    expect(mockGeneral).toHaveBeenLastCalledWith(7, true);
    expect(mockCategory).toHaveBeenLastCalledWith(7, 'c', true);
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
    expect(mockGeneral).toHaveBeenCalledWith(7, false);
    expect(mockCategory).toHaveBeenCalledWith(7, 'c', false);
    expect(mockConditional).toHaveBeenCalledWith(7, request, false);

    // Revenir au défaut recalcule de nouveau, pauses comptées.
    jest.clearAllMocks();
    await statistics.methods.setPausesCounted(true);
    await flush();
    expect(mockUpdate).toHaveBeenCalledWith(7, { meta: { pausesInStatistics: 'counted' } });
    expect(mockGeneral).toHaveBeenCalledWith(7, true);
  });

  it('un choix identique ne fait rien', async () => {
    const statistics = useStatistics();
    await statistics.methods.setPausesCounted(true);
    expect(mockUpdate).not.toHaveBeenCalled();
    expect(mockGeneral).not.toHaveBeenCalled();
  });
});
