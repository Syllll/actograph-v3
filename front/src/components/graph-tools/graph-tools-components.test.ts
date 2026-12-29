/**
 * @jest-environment jsdom
 * @jest-environment-options {"customExportConditions":["node","node-addons"]}
 */
import { flushPromises, mount, type VueWrapper } from '@vue/test-utils';
import { computed, h, nextTick, reactive, ref } from 'vue';
import { createI18n } from 'vue-i18n';
import frGraphTools from 'src/i18n/fr/graph-tools';
import enGraphTools from 'src/i18n/en-US/graph-tools';
import frGraphAnnotations from 'src/i18n/fr/graph-annotations';
import enGraphAnnotations from 'src/i18n/en-US/graph-annotations';

/** Vrais composants Quasar dans leur version navigateur (voir chronicle-type-chip.test.ts). */
Object.assign(window, { Vue: jest.requireActual('vue') });
jest.requireActual('../../../node_modules/quasar/dist/quasar.umd.js');
const { Quasar } = window as unknown as { Quasar: any };
jest.mock('quasar', () => (window as unknown as { Quasar: unknown }).Quasar);

const mockTool = ref('view');
const mockKind = ref('note');
const mockBlock = ref<string | null>(null);
const mockSelectTool = jest.fn();
const mockStyle = ref({ shape: 'frame', color: 'yellow' });
const mockTogglePanel = jest.fn();
const mockOpenPanel = jest.fn();
const mockHistory = {
  entries: ref<unknown[]>([]), cursor: ref(0), canUndo: ref(false), canRedo: ref(false),
  undo: jest.fn(), redo: jest.fn(), undoTo: jest.fn(), undoAll: jest.fn(),
};
const mockVisible = ref(true);
const mockSetVisible = jest.fn();
const mockConfirm = jest.fn();
const mockRestore = jest.fn(async () => true);
const mockOriginal = reactive({ exists: false, readable: true, missing: [] as unknown[], extra: [] as unknown[], kept: 0, keeps: false, reordered: false });

jest.mock('src/composables/graph-tools/use-graph-tools', () => ({
  useGraphTools: () => ({
    tool: mockTool, annotationKind: mockKind, disabledTargetCount: ref(0), asking: ref(false), selectTool: mockSelectTool,
    annotationStyle: mockStyle, setAnnotationStyle: jest.fn(),
    availability: {
      block: mockBlock,
      canAdjust: computed(() => mockBlock.value === null || mockBlock.value === 'consent'),
      canAnnotate: computed(() => mockBlock.value !== 'locked'),
    },
  }),
}));
jest.mock('src/composables/graph-tools/use-annotations-panel', () => ({
  toggleAnnotationsPanel: () => mockTogglePanel(), openAnnotationsPanel: () => mockOpenPanel(),
}));
jest.mock('src/composables/use-observation', () => ({
  useObservation: () => ({ sharedState: { currentObservation: { mode: 'calendar', meta: {} } } }),
}));
jest.mock('src/composables/graph-tools/use-graph-history', () => ({ useGraphHistory: () => mockHistory }));
jest.mock('src/composables/graph-tools/use-graph-annotations', () => ({
  useGraphAnnotations: () => ({ visible: mockVisible, setVisible: mockSetVisible }),
}));
jest.mock('src/composables/graph-tools/use-adjust-summary-text', () => ({
  useAdjustSummaryText: () => ({ summaryText: (label: { code: string }) => label.code, formatInstant: String }),
}));
jest.mock('src/composables/graph-tools/use-original-readings', () => ({
  useOriginalReadings: () => ({
    hasOriginal: computed(() => mockOriginal.exists),
    keepsOriginal: computed(() => mockOriginal.keeps),
    snapshot: computed(() => (mockOriginal.readable
      ? { frozenAt: new Date(2026, 11, 24, 15, 42), readings: [...mockOriginal.missing] } : null)),
    diff: computed(() => ({
      kept: mockOriginal.kept, missing: mockOriginal.missing, extra: mockOriginal.extra, reordered: mockOriginal.reordered,
    })),
    changed: computed(() => mockOriginal.missing.length + mockOriginal.extra.length > 0 || mockOriginal.reordered),
    canRestore: computed(() => mockOriginal.readable),
    showGhost: ref(false),
    restore: () => mockRestore(),
  }),
}));
jest.mock('src/utils/dialog-promise', () => ({
  askDialog: jest.fn(), confirmDialog: (options: unknown) => mockConfirm(options),
}));
jest.mock('src/pages/userspace/observation/_components/readings-side/ReadingsConfirmDialog.vue', () => ({ name: 'ReadingsConfirmDialog' }));
jest.mock('@lib-improba/components', () => {
  const button = { props: ['label', 'disable'], render(this: any) {
    return h('button', { disabled: this.disable }, this.label);
  } };
  return {
    DCancelBtn: button,
    DSubmitBtn: button,
    DDialogCard: { props: ['title'], render(this: any) {
      return h('div', [h('h2', this.title), this.$slots.default?.(), this.$slots.actions?.()]);
    } },
  };
});
// Chargés après Quasar : un `import` passerait avant.
const { default: GraphToolsBar } = jest.requireActual('./GraphToolsBar.vue');
const { isEditorOpen } = jest.requireActual('src/utils/open-editors');
const { default: GraphToolStrip } = jest.requireActual('./GraphToolStrip.vue');
const { default: GraphDisplayMenu } = jest.requireActual('./GraphDisplayMenu.vue');
const { default: HistoryMenu } = jest.requireActual('./HistoryMenu.vue');
const { default: AdjustConsentDialog } = jest.requireActual('./AdjustConsentDialog.vue');
const { default: RestoreOriginalDialog } = jest.requireActual('./RestoreOriginalDialog.vue');
const { default: OriginalReadingsDialog } = jest.requireActual('./OriginalReadingsDialog.vue');

const components = Object.fromEntries(Object.entries(Quasar).filter(([name]) => /^Q[A-Z]/.test(name)));
const mounted: VueWrapper[] = [];
const mountIt = (component: unknown, props: Record<string, unknown> = {}) => {
  const wrapper = (mount as (c: unknown, o: unknown) => VueWrapper)(component, {
  props,
  attachTo: document.body,
  global: { plugins: [
    [Quasar, { components, directives: { ClosePopup: Quasar.ClosePopup } }],
    createI18n({
      legacy: false, locale: 'fr',
      messages: { fr: { graphTools: frGraphTools, graphAnnotations: frGraphAnnotations, dialogs: { cancel: 'Annuler' }, readingsUi: { readingTypeData: 'Donnée' } } },
    }),
  ] },
  });
  mounted.push(wrapper);
  return wrapper;
};
const find = (testId: string) => document.body.querySelector<HTMLButtonElement>(`[data-testid="${testId}"]`);
const openDialog = async (component: unknown) => {
  const wrapper = mountIt(component);
  (wrapper.vm as unknown as { dialogRef: { show(): void } }).dialogRef.show();
  await flushPromises();
  return wrapper;
};

beforeEach(() => {
  jest.clearAllMocks();
  mockTool.value = 'view';
  mockKind.value = 'note';
  mockVisible.value = true;
  mockBlock.value = null;
  Object.assign(mockOriginal, { exists: false, readable: true, missing: [], extra: [], kept: 0, keeps: false, reordered: false });
  mockHistory.entries.value = [];
  mockHistory.cursor.value = 0;
  mockHistory.canUndo.value = false;
});
afterEach(() => {
  mounted.splice(0).forEach((wrapper) => wrapper.unmount());
  document.body.innerHTML = '';
});

/** Chemins de toutes les clés d'un fichier de textes. */
const keysOf = (value: unknown, path = ''): string[] => (typeof value === 'object' && value !== null
  ? Object.entries(value).flatMap(([key, child]) => keysOf(child, `${path}.${key}`)) : [path]);

it('textes : mêmes clés en français et en anglais, sans tiret cadratin', () => {
  expect(keysOf(enGraphTools)).toEqual(keysOf(frGraphTools));
  expect(keysOf(enGraphAnnotations)).toEqual(keysOf(frGraphAnnotations));
  expect(JSON.stringify([frGraphTools, enGraphTools, frGraphAnnotations, enGraphAnnotations])).not.toContain('\u2014');
});

describe('GraphToolsBar', () => {
  it('trois outils, le courant marqué', () => {
    mountIt(GraphToolsBar);
    expect(find('graph-tool-view')?.getAttribute('aria-pressed')).toBe('true');
    expect(find('graph-tool-adjust')?.textContent).toContain('Ajuster');
    find('graph-tool-annotate')?.click();
    expect(mockSelectTool).toHaveBeenCalledWith('annotate');
  });

  it.each([
    ['large', 'Ajuster', true], ['medium', 'Ajuster', false], ['small', '', true],
  ])('selon la place (%s) : libellé « %s », icône %s, nom toujours lisible par un lecteur d’écran', (density, label, icon) => {
    mountIt(GraphToolsBar, { density });
    const button = find('graph-tool-adjust');
    expect(button?.textContent?.trim()).toBe(label);
    expect(!!button?.querySelector('.q-icon')).toBe(icon);
    expect(button?.getAttribute('aria-label')).toBe('Ajuster');
  });

  it('indisponible pendant un enregistrement ; avec l’avertissement à accepter, Ajuster reste cliquable', async () => {
    mockBlock.value = 'recording';
    mountIt(GraphToolsBar);
    expect(find('graph-tool-adjust')?.hasAttribute('disabled')).toBe(true);
    expect(find('graph-tool-annotate')?.hasAttribute('disabled')).toBe(false);
    mockBlock.value = 'consent';
    await nextTick();
    expect(find('graph-tool-adjust')?.hasAttribute('disabled')).toBe(false);
  });
});

describe('GraphToolStrip', () => {
  it('rien avec Consulter ; Bulle et Zone seulement pour Annoter', async () => {
    const wrapper = mountIt(GraphToolStrip);
    expect(wrapper.find('.graph-tool-strip').exists()).toBe(false);
    mockTool.value = 'adjust';
    await nextTick();
    expect(find('adjust-hint')).not.toBeNull();
    expect(find('graph-annotation-zone')).toBeNull();
    mockTool.value = 'annotate';
    await nextTick();
    expect(find('annotate-hint')?.textContent?.trim()).toBe('Choisissez l’endroit de la bulle.');
    find('graph-annotation-zone')?.click();
    await nextTick();
    expect(mockKind.value).toBe('zone');
    expect(find('annotate-hint')?.textContent?.trim()).toBe('Faites glisser du début à la fin de la période, en hauteur pour couvrir plusieurs catégories.');
    find('graph-annotations-list')?.click();
    expect(mockTogglePanel).toHaveBeenCalledTimes(1);
  });

  it('« Relevés d’origine » avec Ajuster ; avant la copie, sa place est réservée si elle viendra', async () => {
    mockTool.value = 'adjust';
    mountIt(GraphToolStrip);
    expect(find('graph-original-menu')).toBeNull();
    mockOriginal.keeps = true;
    await nextTick();
    expect(find('graph-original-menu')?.classList.contains('invisible')).toBe(true);
    mockOriginal.exists = true;
    await nextTick();
    expect(find('graph-original-menu')?.classList.contains('invisible')).toBe(false);
    find('graph-original-menu')?.click();
    await flushPromises();
    expect(['graph-ghost-toggle', 'graph-original-view', 'graph-original-restore'].map((id) => !!find(id))).toEqual([true, true, true]);
    expect(isEditorOpen()).toBe(true);
  });
});

describe('GraphDisplayMenu', () => {
  it('annotations affichées ou masquées ; relevés d’origine seulement avec une copie, quel que soit l’outil', async () => {
    mountIt(GraphDisplayMenu);
    expect(isEditorOpen()).toBe(false);
    find('graph-display-menu')?.click();
    await flushPromises();
    // Menu ouvert : Ctrl+Z n'agit pas derrière lui.
    expect(isEditorOpen()).toBe(true);
    find('graph-annotations-toggle')?.click();
    expect(mockSetVisible).toHaveBeenCalledWith(false);
    expect(find('graph-ghost-toggle')).toBeNull();
    mockOriginal.exists = true;
    await nextTick();
    expect(find('graph-ghost-toggle')).not.toBeNull();
    expect(find('graph-original-view')).not.toBeNull();
  });

  it('place réduite : icône seule, nom gardé', () => {
    mountIt(GraphDisplayMenu, { density: 'small' });
    expect(find('graph-display-menu')?.textContent?.trim()).toBe('');
    expect(find('graph-display-menu')?.getAttribute('aria-label')).toBe('Affichage');
  });
});

describe('HistoryMenu', () => {
  it('sans action : le menu s’ouvre et le dit', async () => {
    mountIt(HistoryMenu);
    expect(isEditorOpen()).toBe(false);
    find('graph-history')?.click();
    await flushPromises();
    expect(find('graph-history-intro')?.textContent?.trim()).toBe('Aucune action pour le moment.');
    expect(find('graph-undo-all')).toBeNull();
    expect(isEditorOpen()).toBe(true);
  });

  it('la plus récente en haut ; choisir une action annule jusqu’à elle comprise ; tout annuler demande confirmation', async () => {
    const at = Date.now();
    mockHistory.entries.value = ['a', 'b', 'c'].map((code) => ({ id: code, at, label: { code } }));
    mockHistory.cursor.value = 2;
    mockHistory.canUndo.value = true;
    mountIt(HistoryMenu);
    expect(find('graph-history')?.textContent).toContain('2 actions');
    find('graph-history')?.click();
    await flushPromises();
    const items = [...document.body.querySelectorAll('[data-testid^="graph-history-entry-"]')];
    expect(items.map((item) => item.getAttribute('data-testid')?.slice(-1))).toEqual(['3', '2', '1']);
    expect(items[0].textContent).toContain('Annulée');
    (items[0] as HTMLElement).click();
    expect(mockHistory.undoTo).not.toHaveBeenCalled();
    (items[1] as HTMLElement).click();
    expect(mockHistory.undoTo).toHaveBeenCalledWith(1);

    mockConfirm.mockResolvedValueOnce(false).mockResolvedValueOnce(true);
    find('graph-undo-all')?.click();
    await flushPromises();
    expect(mockConfirm.mock.calls[0][0].componentProps.message).toContain('2 actions seront annulées');
    expect(mockHistory.undoAll).not.toHaveBeenCalled();
  });
});

it('AdjustConsentDialog : chaque bouton rend son choix', async () => {
  const wrapper = await openDialog(AdjustConsentDialog);
  expect(document.body.textContent).toContain('Ajuster sur le graphe modifie les relevés');
  expect(find('adjust-consent-cancel')).not.toBeNull();
  find('adjust-consent-copy')?.click();
  find('adjust-consent-accept')?.click();
  expect(wrapper.emitted('ok')).toEqual([['copy'], ['accept']]);
});

describe('RestoreOriginalDialog', () => {
  it('annonce les comptes réels, puis rétablit', async () => {
    Object.assign(mockOriginal, { missing: Array(5).fill({}), extra: Array(7).fill({}) });
    const wrapper = await openDialog(RestoreOriginalDialog);
    const message = find('restore-original-message')?.textContent ?? '';
    expect(message).toContain('24/12/2026 à 15:42');
    expect(message).toContain('7 relevés modifiés ou ajoutés depuis, sur le graphe ou dans le tableau, seront supprimés');
    expect(message).toContain('5 relevés d’origine seront remis.');
    mockRestore.mockResolvedValueOnce(false);
    find('restore-original-confirm')?.click();
    await flushPromises();
    expect(wrapper.emitted('ok')).toBeUndefined();
    find('restore-original-confirm')?.click();
    await flushPromises();
    expect(wrapper.emitted('ok')).toHaveLength(1);
  });

  it('au singulier, et sans la partie nulle', async () => {
    Object.assign(mockOriginal, { extra: [{}] });
    await openDialog(RestoreOriginalDialog);
    const message = find('restore-original-message')?.textContent ?? '';
    expect(message).toContain('1 relevé modifié ou ajouté depuis, sur le graphe ou dans le tableau, sera supprimé');
    expect(message).not.toContain('d’origine sera');
  });

  it('seul l’ordre au même instant diffère : il peut être remis', async () => {
    mockOriginal.reordered = true;
    await openDialog(RestoreOriginalDialog);
    expect(find('restore-original-message')?.textContent).toContain('L’ordre des relevés d’un même instant sera remis.');
    expect(find('restore-original-confirm')?.hasAttribute('disabled')).toBe(false);
  });

  it('rien ne diffère : bouton désactivé', async () => {
    await openDialog(RestoreOriginalDialog);
    expect(find('restore-original-confirm')?.hasAttribute('disabled')).toBe(true);
  });
});

it('OriginalReadingsDialog : résumé, relevés absents signalés, passage à « Rétablir »', async () => {
  Object.assign(mockOriginal, { kept: 1, missing: [{ type: 'data', name: 'Salon', ms: 5, description: null }] });
  const wrapper = await openDialog(OriginalReadingsDialog);
  expect(find('original-readings-summary')?.textContent)
    .toBe('1 présent à l’identique, 1 absent aujourd’hui, aucun ajouté depuis.');
  // Lignes lues sur le composant : le tableau virtuel n'en dessine aucune sans hauteur (jsdom).
  expect((wrapper.vm as unknown as { rows: unknown[] }).rows).toEqual([
    { index: 0, type: 'Donnée', name: 'Salon', instant: '5', description: '', status: 'Absent' },
  ]);
  find('original-readings-restore')?.click();
  expect(wrapper.emitted('ok')).toEqual([['restore']]);
});
