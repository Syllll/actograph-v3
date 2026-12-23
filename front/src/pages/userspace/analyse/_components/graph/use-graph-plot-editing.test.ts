/**
 * @jest-environment jsdom
 * @jest-environment-options {"customExportConditions":["node","node-addons"]}
 */
import { defineComponent, h } from 'vue';
import { mount } from '@vue/test-utils';
import { useGraphPlotEditing, usePlotEditingAvailability } from './use-graph-plot-editing';

const mockEditRange = jest.fn(async () => true);
const mockOpenEditor = jest.fn(async () => true);
const range = { id: 'id:1', categoryId: 'c', observableName: 'A', start: new Date(0), end: null, endKind: 'next' };

const mockShared: { currentObservation: Record<string, unknown> | null; readOnlyObservation: unknown } = {
  currentObservation: { id: 1, meta: { entryMode: 'manual' } }, readOnlyObservation: null,
};
jest.mock('src/composables/use-observation', () => ({
  useObservation: () => ({ sharedState: mockShared }),
}));
jest.mock('src/composables/use-range-editing', () => ({
  useRangeEditing: () => ({
    stateRanges: { value: { categories: [{ categoryId: 'c', observableNames: ['A'], ranges: [range] }] } },
    timeKind: { value: 'calendar' },
    timeZone: { value: 'UTC' },
    durationOrigin: { value: null },
    editRange: mockEditRange,
    openEditor: mockOpenEditor,
  }),
}));
jest.mock('src/composables/use-window-sync', () => ({ useWindowSync: () => ({ canEdit: () => true }) }));
jest.mock('src/platform/runtime', () => ({ isWeb: false }));
jest.mock('@utils/observation-mutation-guard', () => ({ isObservationMutationBlocked: () => false }));

function setup() {
  const listeners = new Map<string, (...args: unknown[]) => void>();
  const pixiApp = {
    events: {
      on: (event: string, fn: (...args: unknown[]) => void) => listeners.set(event, fn),
      off: (event: string) => listeners.delete(event),
    },
    setPlotInteraction: jest.fn(),
  };
  mount(defineComponent({
    setup() {
      useGraphPlotEditing(() => pixiApp as never);
      return () => h('div');
    },
  }));
  return (...args: unknown[]) => listeners.get('plotClick')?.(...args);
}

beforeEach(() => jest.clearAllMocks());

describe('useGraphPlotEditing : position du clic', () => {
  it("transmet la position du clic à l'éditeur (création)", async () => {
    const click = setup();
    click({ categoryId: 'c', continuous: true, observableName: null, timeMs: 5000, range: null }, { clientX: 30, clientY: 40 });
    await Promise.resolve();
    expect(mockOpenEditor).toHaveBeenCalledWith(
      expect.objectContaining({ categoryId: 'c' }), { anchor: { clientX: 30, clientY: 40 } });
  });

  it('modification ; sans position, anchor vaut null', async () => {
    const click = setup();
    click({ categoryId: 'c', continuous: true, observableName: 'A', timeMs: 0,
      range: { observableName: 'A', startReadingId: 1, startReadingTempId: null, startMs: 0, endMs: 1, endKind: 'next' } });
    await Promise.resolve();
    expect(mockEditRange).toHaveBeenCalledWith(range, { anchor: null });
  });
});

describe('usePlotEditingAvailability', () => {
  afterEach(() => {
    mockShared.currentObservation = { id: 1, meta: { entryMode: 'manual' } };
    mockShared.readOnlyObservation = null;
  });

  it('active en saisie manuelle ; dit pourquoi sinon', () => {
    expect(usePlotEditingAvailability().block.value).toBeNull();
    mockShared.currentObservation = { id: 1, meta: {} };
    expect(usePlotEditingAvailability().block.value).toBe('live');
    mockShared.currentObservation = { id: 1, meta: { entryMode: 'manual' } };
    mockShared.readOnlyObservation = { id: 1 };
    expect(usePlotEditingAvailability().block.value).toBe('locked');
    expect(usePlotEditingAvailability().enabled.value).toBe(false);
    mockShared.currentObservation = null;
    expect(usePlotEditingAvailability().block.value).toBe('none');
  });
});
