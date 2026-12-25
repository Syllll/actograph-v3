/**
 * @jest-environment jsdom
 * @jest-environment-options {"customExportConditions":["node","node-addons"]}
 */
import { useGraphPalette } from './use-graph-palette';

const mockNotify = jest.fn();
const mockDialog = jest.fn();
const mockUpdate = jest.fn(async () => undefined);
const mockLoad = jest.fn(async () => undefined);
const mockObservation = {
  sharedState: { currentObservation: { id: 1, meta: { categoryGroups: [{ name: 'G', showTitle: true }] } } },
  protocol: {
    methods: { loadProtocol: (...args: unknown[]) => mockLoad(...(args as [])) },
    sharedState: {
      currentProtocol: { id: 9, _items: [{ id: 'a', name: 'a', meta: { group: 'G' }, children: [] }] } as Record<string, unknown>,
    },
  },
};

jest.mock('quasar', () => ({ useQuasar: () => ({ notify: mockNotify, dialog: mockDialog }) }));
jest.mock('vue-i18n', () => ({ useI18n: () => ({ t: (key: string) => key }) }));
jest.mock('src/composables/use-observation', () => ({ useObservation: () => mockObservation }));
jest.mock('src/pages/userspace/analyse/_components/graph/use-graph', () => ({ useGraph: () => ({ requestRedraw: jest.fn() }) }));
jest.mock('src/pages/userspace/analyse/_components/graph-customization-drawer/ApplyPaletteDialog.vue', () => ({ name: 'ApplyPaletteDialog' }));
jest.mock('@services/observations/protocol.service', () => ({
  protocolService: {
    updateItemGraphPreferences: (...args: unknown[]) => mockUpdate(...(args as [])),
  },
}));

const dialogAnswering = (value: unknown) => {
  const chain = {
    onOk: (fn: (v: unknown) => void) => { if (value) fn(value); return chain; },
    onCancel: (fn: () => void) => { if (!value) fn(); return chain; },
    onDismiss: () => chain,
  };
  return chain;
};

beforeEach(() => jest.clearAllMocks());

describe('useGraphPalette', () => {
  it('ouvre ApplyPaletteDialog avec les catégories et les groupes, puis écrit et recharge', async () => {
    mockDialog.mockReturnValue(dialogAnswering([
      { observableId: 'o1', observableName: 'A', categoryId: 'a', categoryName: 'a', currentColor: '#000', newColor: '#123456', changed: true, inherited: false },
    ]));
    await useGraphPalette().openPaletteDialog();
    expect(mockDialog.mock.calls[0][0]).toMatchObject({
      component: { name: 'ApplyPaletteDialog' },
      componentProps: { groupNames: ['G'] },
    });
    expect(mockUpdate.mock.calls).toEqual([
      [9, 'o1', { color: '#123456' }],
      [9, 'a', { color: '#123456' }],
    ]);
    expect(mockLoad).toHaveBeenCalledTimes(1);
    expect(mockLoad).toHaveBeenCalledWith(expect.objectContaining({ id: 1 }));
    expect(mockNotify).toHaveBeenCalledWith(expect.objectContaining({ type: 'positive' }));
  });

  it('abandon : rien n’est écrit', async () => {
    mockDialog.mockReturnValue(dialogAnswering(null));
    await useGraphPalette().openPaletteDialog();
    expect(mockUpdate).not.toHaveBeenCalled();
    expect(mockNotify).not.toHaveBeenCalled();
  });

  it('couleur d’un observable : route des préférences puis rechargement', async () => {
    await expect(useGraphPalette().setObservableColor('o1', '#abcdef')).resolves.toBe(true);
    expect(mockUpdate).toHaveBeenCalledWith(9, 'o1', { color: '#abcdef' });
    expect(mockLoad).toHaveBeenCalledWith(expect.objectContaining({ id: 1 }));
  });
});
