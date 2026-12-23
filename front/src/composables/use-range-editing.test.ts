/**
 * @jest-environment jsdom
 * @jest-environment-options {"customExportConditions":["node","node-addons"]}
 */
import { defineComponent, h, provide } from 'vue';
import { mount } from '@vue/test-utils';
import {
  dialogRangeEditingPresenter,
  RANGE_EDITING_PRESENTER,
  useRangeEditing,
  type RangeEditingPresenter,
} from './use-range-editing';

const DAY = 86_400_000;
const T0 = Date.parse('2020-01-01T12:00:00.000Z');
const at = (day: number) => new Date(T0 + day * DAY);

const mockApply = jest.fn(async (_operations: unknown[]) => undefined);
const mockAskDialog = jest.fn();
const mockConfirmDialog = jest.fn();
const mockNotify = jest.fn();
const mockProposeStartMove = jest.fn(async () => undefined);

const mockObservation = {
  sharedState: { currentObservation: { id: 1, mode: 'calendar', meta: { entryMode: 'manual' } } },
  isChronometerMode: { value: false },
  chronometerMethods: { getT0: () => null },
  protocol: {
    sharedState: {
      currentProtocol: {
        id: 9,
        _items: [
          {
            id: 'poste', name: 'Poste', type: 'category', action: 'continuous',
            children: [{ id: 'o-a', name: 'A', type: 'observable' }, { id: 'o-b', name: 'B', type: 'observable' }],
          },
          { id: 'vide', name: 'Vide', type: 'category', action: 'continuous', children: [] },
        ],
      },
    },
    methods: { editProtocolItem: jest.fn() },
  },
  readings: {
    sharedState: {
      currentReadings: [
        { id: 1, type: 'data', name: 'A', dateTime: at(0) },
        { id: 2, type: 'data', name: 'B', dateTime: at(10) },
      ],
    },
    methods: { applyRangeOperations: (operations: unknown[]) => mockApply(operations) },
  },
};

jest.mock('vue-i18n', () => ({ useI18n: () => ({ t: (key: string) => key }) }));
jest.mock('quasar', () => ({ Notify: { create: (options: unknown) => mockNotify(options) } }));
jest.mock('src/composables/use-observation', () => ({ useObservation: () => mockObservation }));
jest.mock('src/composables/use-chronicle-start', () => ({
  useChronicleStart: () => ({ proposeStartMove: mockProposeStartMove }),
}));
jest.mock('src/utils/dialog-promise', () => ({
  askDialog: (options: unknown) => mockAskDialog(options),
  confirmDialog: (options: unknown) => mockConfirmDialog(options),
}));
jest.mock('src/pages/userspace/observation/_components/readings-side/RangeEditDialog.vue', () => ({ name: 'RangeEditDialog' }));
jest.mock('src/pages/userspace/observation/_components/readings-side/RangeConflictDialog.vue', () => ({ name: 'RangeConflictDialog' }));
jest.mock('src/pages/userspace/observation/_components/readings-side/ReadingsConfirmDialog.vue', () => ({ name: 'ReadingsConfirmDialog' }));

const fakePresenter = (overrides: Partial<RangeEditingPresenter> = {}): RangeEditingPresenter => ({
  editRange: jest.fn(async () => null),
  chooseAdjustment: jest.fn(async () => null),
  confirm: jest.fn(async () => true),
  close: jest.fn(),
  ...overrides,
});

beforeEach(() => jest.clearAllMocks());

describe('useRangeEditing : présentation par défaut (dialogues)', () => {
  it('ouvre RangeEditDialog sans position, puis écrit le plan', async () => {
    mockAskDialog.mockResolvedValueOnce({
      action: 'save', edit: { categoryId: 'poste', observableName: 'A', start: at(20), end: null },
    });
    const editing = useRangeEditing();
    expect(await editing.openEditor({ categoryId: 'poste', start: at(20) }, { anchor: { clientX: 4, clientY: 5 } })).toBe(true);
    const options = mockAskDialog.mock.calls[0][0];
    expect(options.component).toEqual({ name: 'RangeEditDialog' });
    expect(options.componentProps).not.toHaveProperty('anchor');
    expect(options.componentProps.categories.map((c: { categoryId: string }) => c.categoryId)).toEqual(['poste']);
    expect(mockApply).toHaveBeenCalledTimes(1);
  });

  it('un chevauchement passe par RangeConflictDialog', async () => {
    mockAskDialog
      .mockResolvedValueOnce({ action: 'save', edit: { categoryId: 'poste', observableName: 'B', start: at(5), end: at(12) } })
      .mockResolvedValueOnce(null);
    expect(await useRangeEditing().openEditor()).toBe(false);
    expect(mockAskDialog.mock.calls[1][0].component).toEqual({ name: 'RangeConflictDialog' });
    expect(mockApply).not.toHaveBeenCalled();
  });

  it('est la présentation par défaut injectée', () => {
    expect(dialogRangeEditingPresenter.createsObservables).toBeFalsy();
  });
});

describe('useRangeEditing : présentation fournie', () => {
  it('transmet la position et le même enchaînement (conflit, accord, fermeture)', async () => {
    const presenter = fakePresenter({
      editRange: jest.fn(async () => ({
        action: 'save' as const, edit: { categoryId: 'poste', observableName: 'B', start: at(5), end: at(12) },
      })),
      chooseAdjustment: jest.fn(async (request) => request.adjustment),
    });
    const editing = useRangeEditing({ presenter });
    expect(await editing.openEditor({ categoryId: 'poste' }, { anchor: { clientX: 4, clientY: 5 } })).toBe(true);
    expect(presenter.editRange).toHaveBeenCalledWith(expect.objectContaining({
      anchor: { clientX: 4, clientY: 5 }, timeKind: 'calendar',
    }));
    expect(presenter.chooseAdjustment).toHaveBeenCalledTimes(1);
    expect(mockApply).toHaveBeenCalledTimes(1);
    expect(presenter.close).toHaveBeenCalledTimes(1);
    expect(mockAskDialog).not.toHaveBeenCalled();
  });

  it('suppression : confirmation par la présentation', async () => {
    const presenter = fakePresenter({
      editRange: jest.fn(async () => ({ action: 'delete' as const, rangeId: 'id:1' })),
      confirm: jest.fn(async () => false),
    });
    const editing = useRangeEditing({ presenter });
    const range = editing.stateRanges.value.categories[0].ranges[0];
    expect(await editing.editRange(range)).toBe(false);
    expect(presenter.confirm).toHaveBeenCalledWith(expect.objectContaining({ destructive: true }));
    expect(mockConfirmDialog).not.toHaveBeenCalled();
    expect(presenter.close).toHaveBeenCalledTimes(1);
  });

  it('createsObservables : les catégories sans observable sont proposées', async () => {
    const presenter = fakePresenter({ createsObservables: true });
    const editing = useRangeEditing({ presenter });
    expect(editing.categoryOptions.value.map((c) => c.categoryId)).toEqual(['poste', 'vide']);
    expect(useRangeEditing().categoryOptions.value.map((c) => c.categoryId)).toEqual(['poste']);
  });

  it('un écran la fournit à ses descendants par provide', () => {
    const presenter = fakePresenter({ createsObservables: true });
    let ids: string[] = [];
    const Child = defineComponent({
      setup() {
        ids = useRangeEditing().categoryOptions.value.map((c) => c.categoryId);
        return () => h('div');
      },
    });
    const Parent = defineComponent({
      setup() {
        provide(RANGE_EDITING_PRESENTER, presenter);
        return () => h(Child);
      },
    });
    mount(Parent);
    expect(ids).toEqual(['poste', 'vide']);
  });
});
