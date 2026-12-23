/**
 * @jest-environment jsdom
 * @jest-environment-options {"customExportConditions":["node","node-addons"]}
 *
 * Comportement de la page Protocole (édition en ligne, réordonnancement,
 * groupes, duplication, erreurs de l'API), fixé avant l'extraction de sa
 * logique dans `use-protocol-editing`. Les assertions ne doivent pas changer.
 */
import { flushPromises, mount, type VueWrapper } from '@vue/test-utils';
import { defineComponent, h, reactive, ref, type App } from 'vue';
import { Quasar } from 'quasar';
import ProtocolPage from './Index.vue';

const mockNotify = jest.fn();
const mockDialogOk = { handler: null as ((value: string) => unknown) | null };
const mockDialog = jest.fn(() => ({ onOk: (fn: (value: string) => unknown) => { mockDialogOk.handler = fn; } }));
const mockPush = jest.fn();
const mockUpdateObservation = jest.fn();
const mockAddCategoryService = jest.fn();
const mockAddObservableService = jest.fn();
const mockRenameGroup = jest.fn();
const mockMoveObservableToCategory = jest.fn();

type Item = Record<string, any>;
const mockObservation = reactive({
  sharedState: { currentObservation: null as Item | null },
  protocol: {
    sharedState: { currentProtocol: null as Item | null },
    methods: {
      editProtocolItem: jest.fn(),
      addCategory: jest.fn(),
      addObservable: jest.fn(),
      loadProtocol: jest.fn(),
      removeItem: jest.fn(),
    },
  },
  readings: { sharedState: { currentReadings: [] as unknown[] } },
});

jest.mock('vue-i18n', () => ({
  useI18n: () => ({
    t: (key: string, params?: Record<string, unknown>) => (params ? `${key}:${JSON.stringify(params)}` : key),
    locale: ref('fr'),
  }),
}));
jest.mock('quasar', () => ({
  ...jest.requireActual('quasar'),
  useQuasar: () => ({ notify: mockNotify, dialog: mockDialog }),
}));
jest.mock('vue-router', () => ({ useRouter: () => ({ push: mockPush }) }));
jest.mock('src/composables/use-observation', () => ({ useObservation: () => mockObservation }));
jest.mock('@services/observations/index.service', () => ({
  observationService: { update: (...args: unknown[]) => mockUpdateObservation(...args) },
}));
jest.mock('@services/observations/protocol.service', () => ({
  ...jest.requireActual('@services/observations/protocol.service'),
  protocolService: {
    addCategory: (...args: unknown[]) => mockAddCategoryService(...args),
    addObservable: (...args: unknown[]) => mockAddObservableService(...args),
    renameCategoryGroup: (...args: unknown[]) => mockRenameGroup(...args),
  },
  moveObservableToCategory: (...args: unknown[]) => mockMoveObservableToCategory(...args),
}));
jest.mock('src/pages/userspace/_components/TabularExchangeActions.vue', () => ({}));
jest.mock('src/pages/userspace/_components/UnmatchedReadingsBanner.vue', () => ({}));

const inlineExposes: Array<{ reset: jest.Mock; focusName: jest.Mock; finishCommit: jest.Mock }> = [];
const InlineStub = defineComponent({
  name: 'ProtocolInlineAddFields',
  props: ['mode', 'groupNames', 'defaultExplicitEnd', 'autofocus'],
  emits: ['commit', 'cancel'],
  setup(_, { expose }) {
    const api = { reset: jest.fn(), focusName: jest.fn(), finishCommit: jest.fn() };
    inlineExposes.push(api);
    expose(api);
    return () => h('div', { class: 'inline-stub' });
  },
});

const obs = (id: string, name: string, extra: Item = {}): Item => ({ id, name, type: 'observable', ...extra });
const cat = (id: string, name: string, children: Item[], extra: Item = {}): Item =>
  ({ id, name, type: 'category', action: 'continuous', children, ...extra });

/** Protocole inventé : deux groupes, une catégorie sans groupe, un observable de fin. */
function protocolItems(): Item[] {
  return [
    cat('c-free', 'Libre', [obs('o-f1', 'F1')]),
    cat('c-job1', 'Poste A', [obs('o-a1', 'A1'), obs('o-a2', 'A2'), obs('o-a3', 'A3')], { meta: { group: 'Emploi' } }),
    cat('c-job2', 'Poste B', [obs('o-b1', 'B1'), obs('o-end', 'Fin · Poste B', { meta: { role: 'stateEnd' } })],
      { meta: { group: 'Emploi', explicitEnd: true } }),
    cat('c-school', 'École', [obs('o-s1', 'S1')], { meta: { group: 'Formation' } }),
  ];
}

function setProtocol(items: Item[]) {
  mockObservation.protocol.sharedState.currentProtocol = { id: 5, name: 'Protocole', _items: items };
}

let wrapper: VueWrapper;
type Vm = {
  state: Record<string, any>;
  methods: Record<string, (...args: any[]) => any>;
  displayTreeData: Item[];
};
const vm = () => wrapper.vm as unknown as Vm;

async function mountPage(meta: Item = {}) {
  mockObservation.sharedState.currentObservation = {
    id: 42, name: 'Chronique', mode: 'calendar',
    meta: { entryMode: 'manual', categoryGroups: [{ name: 'Emploi', showTitle: true }, { name: 'Formation', showTitle: true }], ...meta },
  };
  wrapper = mount(ProtocolPage, {
    global: {
      plugins: [{ install: (app: App) => Reflect.apply(Quasar.install, Quasar, [app, { config: {} }, { req: { headers: {} } }]) }],
      mocks: { $t: (key: string) => key },
      stubs: {
        DPage: { template: '<div class="d-page"><slot /></div>' },
        ProtocolInlineAddFields: InlineStub,
        TabularExchangeActions: true,
        UnmatchedReadingsBanner: true,
        EditCategoryModal: true,
        RemoveCategoryModal: true,
        EditObservableModal: true,
        RemoveObservableModal: true,
        MoveObservableModal: true,
      },
    },
  });
  await flushPromises();
}

const edit = () => mockObservation.protocol.methods.editProtocolItem;
const dragEvent = () => ({
  preventDefault: jest.fn(), stopPropagation: jest.fn(),
  dataTransfer: { setData: jest.fn(), effectAllowed: '', dropEffect: '' },
}) as unknown as DragEvent;

beforeEach(() => {
  jest.clearAllMocks();
  inlineExposes.length = 0;
  setProtocol(protocolItems());
  const methods = mockObservation.protocol.methods;
  methods.editProtocolItem.mockResolvedValue(undefined);
  methods.addCategory.mockResolvedValue(undefined);
  methods.addObservable.mockResolvedValue(undefined);
  methods.loadProtocol.mockResolvedValue(undefined);
  mockUpdateObservation.mockImplementation(async (_id: number, payload: { meta: Item }) =>
    ({ meta: { ...(mockObservation.sharedState.currentObservation?.meta ?? {}), ...payload.meta } }));
  jest.spyOn(console, 'error').mockImplementation(() => undefined);
});
afterEach(() => {
  wrapper?.unmount();
  jest.restoreAllMocks();
});

describe('page Protocole : chargement et affichage', () => {
  it('lit la copie partagée du protocole et déplie toutes les catégories au premier chargement', async () => {
    await mountPage();
    expect(vm().state.currentProtocol.id).toBe(5);
    expect(vm().state.treeData.map((c: Item) => c.id)).toEqual(['c-free', 'c-job1', 'c-job2', 'c-school']);
    expect(vm().state.expandedNodes).toEqual(['c-free', 'c-job1', 'c-job2', 'c-school']);
    // Sections : sans groupe d'abord, puis les groupes dans l'ordre enregistré ;
    // l'observable de fin est masqué.
    expect(vm().displayTreeData.map((n: Item) => n.id)).toEqual([
      'c-free', 'category-group-header-Emploi', 'c-job1', 'c-job2', 'category-group-header-Formation', 'c-school',
    ]);
    const jobB = vm().displayTreeData.find((n: Item) => n.id === 'c-job2')!;
    expect(jobB.children.map((c: Item) => c.id)).toEqual(['o-b1']);
  });

  it('rendu inchangé', async () => {
    await mountPage();
    expect(wrapper.html()).toMatchSnapshot();
  });
});

describe('page Protocole : ajout en ligne', () => {
  it('ajoute une catégorie dans un groupe avec les réglages de la chronique (newCategoryDefaults)', async () => {
    await mountPage({ newCategoryDefaults: { explicitEnd: true, displayMode: 'frieze' } });
    await vm().methods.startInlineCategoryAdd('Emploi');
    expect(vm().state.addingCategoryInline).toBe(true);
    expect(vm().state.inlineCategoryGroup).toBe('Emploi');
    const extra = inlineExposes[inlineExposes.length - 1];
    await vm().methods.commitInlineCategory({ name: 'Poste C', description: '', action: 'continuous', group: 'Emploi', explicitEnd: true });
    expect(mockObservation.protocol.methods.addCategory).toHaveBeenCalledWith({
      protocolId: 5, name: 'Poste C', description: undefined, order: 4, action: 'continuous', type: 'category',
      meta: { group: 'Emploi', explicitEnd: true },
    });
    expect(mockNotify).toHaveBeenCalledWith({ type: 'positive', message: 'protocolUi.categoryAdded' });
    expect(extra.finishCommit).toHaveBeenCalledWith(true);
    expect(vm().state.addingCategoryInline).toBe(false);
  });

  it('pose explicitEnd: false quand la fin explicite par défaut est décochée', async () => {
    await mountPage({ newCategoryDefaults: { explicitEnd: true } });
    await vm().methods.commitInlineCategory({ name: 'X', description: 'd', action: 'continuous', group: null, explicitEnd: false });
    expect(mockObservation.protocol.methods.addCategory).toHaveBeenCalledWith(expect.objectContaining({
      description: 'd', meta: { explicitEnd: false },
    }));
  });

  it("signale l'échec de l'API et rend la main au champ", async () => {
    await mountPage();
    mockObservation.protocol.methods.addCategory.mockRejectedValueOnce(new Error('boom'));
    await vm().methods.startInlineCategoryAdd(null);
    const extra = inlineExposes[inlineExposes.length - 1];
    await vm().methods.commitInlineCategory({ name: 'X', description: '', action: 'discrete', group: null, explicitEnd: false });
    expect(mockNotify).toHaveBeenCalledWith({ type: 'negative', message: 'protocolUi.errAddCategoryFailed' });
    expect(extra.finishCommit).toHaveBeenCalledWith(false);
    expect(vm().state.addingCategoryInline).toBe(true);
  });

  it('ajoute un observable avant l’observable de fin, refuse un nom déjà pris', async () => {
    await mountPage();
    vm().methods.toggleInlineObservable('c-job2');
    await flushPromises();
    expect(vm().state.openObservableDraftCategoryId).toBe('c-job2');
    await vm().methods.commitInlineObservable('c-job2', { name: 'B2', description: '' });
    expect(mockObservation.protocol.methods.addObservable).toHaveBeenCalledWith({
      protocolId: 5, parentId: 'c-job2', name: 'B2', description: undefined, order: 1, type: 'observable',
    });
    expect(mockNotify).toHaveBeenLastCalledWith({ type: 'positive', message: 'protocolUi.observableAdded' });
    mockObservation.protocol.methods.addObservable.mockClear();
    await vm().methods.commitInlineObservable('c-job2', { name: 'A1', description: '' });
    expect(mockObservation.protocol.methods.addObservable).not.toHaveBeenCalled();
    expect(mockNotify).toHaveBeenLastCalledWith({
      type: 'negative', message: 'protocolUi.errObservableNameAlreadyUsed:{"name":"A1"}',
    });
  });

  it("signale l'échec de l'ajout d'un observable", async () => {
    await mountPage();
    mockObservation.protocol.methods.addObservable.mockRejectedValueOnce(new Error('boom'));
    await vm().methods.commitInlineObservable('c-free', { name: 'F2', description: '' });
    expect(mockNotify).toHaveBeenLastCalledWith({ type: 'negative', message: 'protocolUi.errAddObservableFailed' });
  });
});

describe('page Protocole : réordonnancement', () => {
  it('déplace une catégorie dans son groupe seulement (flèches)', async () => {
    await mountPage();
    const items = vm().state.treeData;
    expect(vm().methods.categoryNeighborIndex(items[1], -1)).toBe(-1);
    await vm().methods.moveCategoryUp(items[1]);
    expect(edit()).not.toHaveBeenCalled();
    await vm().methods.moveCategoryDown(items[1]);
    expect(edit()).toHaveBeenCalledWith({ id: 'c-job1', protocolId: 5, type: 'category', order: 2 });
    await vm().methods.moveCategoryUp(items[2]);
    expect(edit()).toHaveBeenLastCalledWith({ id: 'c-job2', protocolId: 5, type: 'category', order: 1 });
  });

  it('déplace un observable avec les flèches, sans passer l’observable de fin', async () => {
    await mountPage();
    const jobB = vm().state.treeData[2];
    expect(vm().methods.canMoveObservableDown(jobB.children[0])).toBe(false);
    const jobA = vm().state.treeData[1];
    await vm().methods.moveObservableDown(jobA.children[0]);
    expect(edit()).toHaveBeenCalledWith({ id: 'o-a1', protocolId: 5, type: 'observable', order: 1 });
    await vm().methods.moveObservableUp(jobA.children[2]);
    expect(edit()).toHaveBeenLastCalledWith({ id: 'o-a3', protocolId: 5, type: 'observable', order: 1 });
  });

  it("signale l'échec d'un déplacement et libère le verrou", async () => {
    await mountPage();
    edit().mockRejectedValueOnce(new Error('boom'));
    await vm().methods.moveCategoryDown(vm().state.treeData[1]);
    expect(mockNotify).toHaveBeenCalledWith({ type: 'negative', message: 'protocolUi.moveCategoryFailed' });
    expect(vm().state.movingCategory).toBe(false);
    edit().mockRejectedValueOnce(new Error('boom'));
    await vm().methods.moveObservableDown(vm().state.treeData[1].children[0]);
    expect(mockNotify).toHaveBeenLastCalledWith({ type: 'negative', message: 'protocolUi.moveObservableFailed' });
    expect(vm().state.movingObservable).toBe(false);
  });

  it('glisser une catégorie : dans son groupe oui, hors de son groupe non', async () => {
    await mountPage();
    const [free, job1, job2, school] = vm().state.treeData;
    vm().methods.onDragStart(job1, dragEvent());
    expect(vm().state.dragPayload).toEqual({ kind: 'category', id: 'c-job1' });
    vm().methods.onRowDragOver(school, dragEvent());
    expect(vm().state.dropTargetKey).toBe('');
    vm().methods.onRowDragOver(job2, dragEvent());
    expect(vm().state.dropTargetKey).toBe('category-c-job2');
    await vm().methods.onRowDrop(free, dragEvent());
    expect(edit()).not.toHaveBeenCalled();
    vm().methods.onDragStart(job1, dragEvent());
    await vm().methods.onRowDrop(job2, dragEvent());
    expect(edit()).toHaveBeenCalledWith({ id: 'c-job1', protocolId: 5, type: 'category', order: 2 });
    expect(vm().state.dragPayload).toBeNull();
  });

  it('glisser un observable : réordonne dans sa catégorie, change de catégorie ailleurs', async () => {
    await mountPage();
    const [free, job1] = vm().state.treeData;
    vm().methods.onDragStart(job1.children[2], dragEvent());
    await vm().methods.onRowDrop(job1.children[0], dragEvent());
    expect(edit()).toHaveBeenCalledWith({ id: 'o-a3', protocolId: 5, type: 'observable', order: 0 });
    // Vers une autre catégorie : déplacement par le service, puis rechargement.
    mockMoveObservableToCategory.mockResolvedValueOnce(undefined);
    vm().methods.onDragStart(job1.children[0], dragEvent());
    await vm().methods.onRowDrop(free, dragEvent());
    expect(mockMoveObservableToCategory).toHaveBeenCalledWith(expect.objectContaining({
      targetCategoryId: 'c-free', protocolId: 5,
    }));
    expect(mockMoveObservableToCategory.mock.calls[0][0].observable.id).toBe('o-a1');
    expect(mockObservation.protocol.methods.loadProtocol).toHaveBeenCalledWith(mockObservation.sharedState.currentObservation);
    expect(mockNotify).toHaveBeenLastCalledWith({ type: 'positive', message: 'protocolUi.moveObservableSuccess' });
    // L'observable de fin ne se glisse pas.
    const event = dragEvent();
    vm().methods.onDragStart(vm().state.treeData[2].children[1], event);
    expect(event.preventDefault).toHaveBeenCalled();
  });

  it("signale l'échec du changement de catégorie", async () => {
    await mountPage();
    mockMoveObservableToCategory.mockRejectedValueOnce(new Error('boom'));
    const [free, job1] = vm().state.treeData;
    vm().methods.onDragStart(job1.children[0], dragEvent());
    await vm().methods.onRowDrop(free, dragEvent());
    expect(mockNotify).toHaveBeenLastCalledWith({ type: 'negative', message: 'protocolUi.moveObservableFailed' });
    expect(vm().state.movingObservable).toBe(false);
  });
});

describe('page Protocole : groupes, duplication, suppression', () => {
  it('déplace un groupe et règle son titre par la file de persistance du meta', async () => {
    await mountPage();
    vm().methods.moveGroup('Formation', -1);
    await flushPromises();
    expect(mockUpdateObservation).toHaveBeenCalledWith(42, {
      meta: { categoryGroups: [{ name: 'Formation', showTitle: true }, { name: 'Emploi', showTitle: true }] },
    });
    vm().methods.setGroupShowTitle('Emploi', false);
    await flushPromises();
    expect(mockUpdateObservation).toHaveBeenLastCalledWith(42, {
      meta: { categoryGroups: [{ name: 'Formation', showTitle: true }, { name: 'Emploi', showTitle: false }] },
    });
  });

  it('renomme un groupe par la route dédiée puis recharge le protocole', async () => {
    await mountPage();
    mockRenameGroup.mockResolvedValueOnce({ categoryGroups: [{ name: 'Travail', showTitle: true }, { name: 'Formation', showTitle: true }] });
    vm().methods.renameGroup('Emploi');
    expect(mockDialog).toHaveBeenCalledWith(expect.objectContaining({ title: 'protocolUi.groups.rename' }));
    await mockDialogOk.handler!('  Travail ');
    expect(mockRenameGroup).toHaveBeenCalledWith({ protocolId: 5, from: 'Emploi', to: 'Travail' });
    expect(mockObservation.sharedState.currentObservation?.meta.categoryGroups)
      .toEqual([{ name: 'Travail', showTitle: true }, { name: 'Formation', showTitle: true }]);
    expect(mockObservation.protocol.methods.loadProtocol).toHaveBeenCalled();
    expect(vm().state.savingGroups).toBe(false);
    mockRenameGroup.mockRejectedValueOnce(new Error('boom'));
    vm().methods.renameGroup('Formation');
    await mockDialogOk.handler!('Études');
    expect(mockNotify).toHaveBeenLastCalledWith({ type: 'negative', message: 'protocolUi.groups.renameError' });
  });

  it('duplique une catégorie avec son groupe et sa fin explicite, sans l’observable de fin', async () => {
    await mountPage();
    mockAddCategoryService.mockResolvedValueOnce({ id: 'c-copy' });
    mockAddObservableService.mockResolvedValue({});
    await vm().methods.duplicateCategory(vm().displayTreeData.find((n: Item) => n.id === 'c-job2'));
    expect(mockAddCategoryService).toHaveBeenCalledWith({
      protocolId: 5, name: 'Poste B (dialogs.saveAs.copySuffix)', description: undefined, action: 'continuous',
      order: 3, meta: { group: 'Emploi', explicitEnd: true },
    });
    expect(mockAddObservableService).toHaveBeenCalledTimes(1);
    expect(mockAddObservableService).toHaveBeenCalledWith({
      protocolId: 5, parentId: 'c-copy', name: 'B1 (dialogs.saveAs.copySuffix)', description: undefined, order: 0,
    });
    expect(mockNotify).toHaveBeenLastCalledWith({ type: 'positive', message: 'protocolUi.duplicateCategorySuccess' });
    expect(vm().state.expandedNodes).toContain('c-copy');
    mockAddCategoryService.mockRejectedValueOnce(new Error('boom'));
    await vm().methods.duplicateCategory(vm().state.treeData[0]);
    expect(mockNotify).toHaveBeenLastCalledWith({ type: 'negative', message: 'protocolUi.duplicateCategoryFailed' });
    expect(vm().state.duplicatingCategory).toBe(false);
  });

  it('après une suppression, recharge et retire un groupe devenu vide', async () => {
    await mountPage();
    setProtocol(protocolItems().filter((c) => c.id !== 'c-school'));
    await vm().methods.onCategoryRemoved();
    await flushPromises();
    expect(vm().state.treeData.map((c: Item) => c.id)).toEqual(['c-free', 'c-job1', 'c-job2']);
    expect(mockUpdateObservation).toHaveBeenCalledWith(42, { meta: { categoryGroups: [{ name: 'Emploi', showTitle: true }] } });
  });

  it('ouvre les fenêtres de modification et de suppression sur l’élément d’origine', async () => {
    await mountPage();
    const displayed = vm().displayTreeData.find((n: Item) => n.id === 'c-job2')!;
    vm().methods.openRemoveCategoryModal(displayed);
    expect(vm().state.removeCategoryModal).toBe(true);
    expect(vm().state.selectedCategory.children.map((c: Item) => c.id)).toEqual(['o-b1', 'o-end']);
    vm().methods.openEditObservableModal(vm().state.treeData[1].children[1]);
    expect(vm().state.selectedObservable).toEqual(expect.objectContaining({ id: 'o-a2', order: 1 }));
    expect(vm().state.selectedObservableCategoryId).toBe('c-job1');
    vm().state.removeObservableModal = false;
    vm().methods.openRemoveObservableModal(vm().state.treeData[2].children[1]);
    expect(vm().state.removeObservableModal).toBe(false);
  });
});
