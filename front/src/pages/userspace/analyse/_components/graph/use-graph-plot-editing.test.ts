/**
 * @jest-environment jsdom
 * @jest-environment-options {"customExportConditions":["node","node-addons"]}
 */
import { defineComponent, h, nextTick, ref } from 'vue';
import { mount } from '@vue/test-utils';
import { useGraphPlotEditing } from './use-graph-plot-editing';

const mockEditRange = jest.fn(async () => true);
const mockOpenEditor = jest.fn(async () => true);
const range = { id: 'id:1', categoryId: 'c', observableName: 'A', start: new Date(0), end: null, endKind: 'next' };

const mockTool = ref('adjust');
const mockEnabled = ref(true);
jest.mock('src/composables/graph-tools/use-graph-tools', () => ({
  useGraphTools: () => ({ tool: mockTool, availability: { enabled: mockEnabled } }),
}));
jest.mock('src/composables/use-plot-editing-availability', () => ({ usePlotEditingAvailability: jest.fn() }));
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
  return {
    click: (...args: unknown[]) => listeners.get('plotClick')?.(...args),
    listening: () => listeners.has('plotClick'),
    interaction: pixiApp.setPlotInteraction,
  };
}

beforeEach(() => {
  jest.clearAllMocks();
  mockTool.value = 'adjust';
  mockEnabled.value = true;
});

describe('useGraphPlotEditing : position du clic', () => {
  it("transmet la position du clic à l'éditeur (création)", async () => {
    const { click } = setup();
    click({ categoryId: 'c', continuous: true, observableName: null, timeMs: 5000, range: null }, { clientX: 30, clientY: 40 });
    await Promise.resolve();
    expect(mockOpenEditor).toHaveBeenCalledWith(
      expect.objectContaining({ categoryId: 'c' }), { anchor: { clientX: 30, clientY: 40 } });
  });

  it('modification ; sans position, anchor vaut null', async () => {
    const { click } = setup();
    click({ categoryId: 'c', continuous: true, observableName: 'A', timeMs: 0,
      range: { observableName: 'A', startReadingId: 1, startReadingTempId: null, startMs: 0, endMs: 1, endKind: 'next' } });
    await Promise.resolve();
    expect(mockEditRange).toHaveBeenCalledWith(range, { anchor: null });
  });
});

describe('useGraphPlotEditing : outil', () => {
  it("n'écoute le tracé qu'avec Ajuster, et quand l'écriture est possible", async () => {
    mockTool.value = 'view';
    expect(setup().listening()).toBe(false);
    mockTool.value = 'adjust';
    mockEnabled.value = false;
    const { listening, interaction } = setup();
    expect(listening()).toBe(false);
    mockEnabled.value = true;
    await nextTick();
    expect(listening()).toBe(true);
    expect(interaction).toHaveBeenLastCalledWith(true);
    mockTool.value = 'annotate';
    await nextTick();
    expect(listening()).toBe(false);
    expect(interaction).toHaveBeenLastCalledWith(false);
  });
});
