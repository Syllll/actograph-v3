/**
 * @jest-environment jsdom
 * @jest-environment-options {"customExportConditions":["node","node-addons"]}
 */
import { flushPromises, mount, type VueWrapper } from '@vue/test-utils';
import { defineComponent, h, reactive, ref, type App } from 'vue';
import { Quasar } from 'quasar';
import type { GraphRowLayout } from '@actograph/graph';
import AtelierRowsColumn from './_components/AtelierRowsColumn.vue';
import AtelierDisplayBar from './_components/AtelierDisplayBar.vue';
import AtelierRowGuides from './_components/AtelierRowGuides.vue';

type Item = Record<string, any>;
const mockEditing = {
  categoryGroupNames: ref<string[]>(['Emploi', 'Vie']),
  defaultExplicitEnd: ref(true),
  addCategory: jest.fn(async () => true),
  updateCategory: jest.fn(async () => true),
  renameGroup: jest.fn(async () => true),
  canRenameGroup: jest.fn(() => true),
  categoryNeighborIndex: jest.fn(() => 0),
  ungroupCategories: jest.fn(async () => true),
  removeCategory: jest.fn(async () => true),
  moveCategory: jest.fn(async () => undefined),
  moveGroup: jest.fn(),
  reorderCategory: jest.fn(async () => undefined),
  isCategoryDropAllowed: jest.fn(() => true),
  syncCategoryGroupsWithProtocol: jest.fn(),
};
const mockOpenEditor = jest.fn(async () => true);
const mockPalette = { openPaletteDialog: jest.fn() };
const mockObservation = reactive({
  sharedState: { currentObservation: { id: 1, meta: { categoryGroups: [{ name: 'Emploi', showTitle: true }, { name: 'Vie', showTitle: true }] } } as Item },
  protocol: {
    sharedState: { currentProtocol: { id: 9, _items: [] as Item[] } },
    methods: { loadProtocol: jest.fn() },
  },
});

jest.mock('vue-i18n', () => ({
  useI18n: () => ({ t: (key: string, params?: Item) => (params ? `${key}:${JSON.stringify(params)}` : key), locale: ref('fr') }),
}));
jest.mock('src/composables/use-observation', () => ({ useObservation: () => mockObservation }));
jest.mock('src/composables/use-protocol-editing', () => ({ useProtocolEditing: () => mockEditing }));
jest.mock('src/composables/use-range-editing', () => ({
  useRangeEditing: () => ({
    available: { value: true },
    categoryOptions: { value: [{ categoryId: 'bg' }] },
    stateRanges: { value: { categories: [{ categoryId: 'poste', ranges: [{ id: 'id:1' }, { id: 'id:2' }] }] } },
    openEditor: mockOpenEditor,
  }),
}));
jest.mock('src/composables/use-event-editing', () => ({
  useEventEditing: () => ({ eventLines: { value: [{ categoryId: 'evt', categoryName: 'Événements', observableNames: [] }] } }),
}));
jest.mock('src/composables/use-graph-palette', () => ({ useGraphPalette: () => mockPalette }));
jest.mock('src/pages/userspace/protocol/_components/RemoveCategoryModal.vue', () => ({ name: 'RemoveCategoryModal', render: () => null }));
jest.mock('src/components/graph-tools/GraphToolsBar.vue', () => ({ name: 'GraphToolsBar', render: () => null }));
// Le contenu du menu « Affichage » est rendu à plat : les réglages restent vérifiables sans l'ouvrir.
jest.mock('src/components/graph-tools/GraphDisplayMenu.vue', () => {
  // eslint-disable-next-line @typescript-eslint/no-var-requires
  const vue = require('vue');
  return vue.defineComponent({ name: 'GraphDisplayMenu', props: ['density', 'wide'],
    setup: (_: unknown, { slots }: Item) => () => vue.h('div', { class: 'stub-GraphDisplayMenu' }, [slots.start?.(), slots.end?.()]) });
});
jest.mock('src/components/chronicle-interface/FullInterfaceButton.vue', () => ({
  name: 'FullInterfaceButton', props: ['target', 'label', 'icon'], render: () => null,
}));

const cat = (id: string, name: string, group: string | null, extra: Item = {}): Item =>
  ({ id, name, type: 'category', action: 'continuous', meta: group ? { group } : {}, children: [], ...extra });

const layout: GraphRowLayout = {
  plot: { left: 48, right: 900, top: 20, bottom: 400 },
  rows: [
    { kind: 'group-title', groupName: 'Emploi', top: 30, height: 22, displayMode: null },
    { kind: 'category', categoryId: 'poste', groupName: 'Emploi', top: 60, height: 26, displayMode: 'frieze' as never },
    { kind: 'category', categoryId: 'employeur', groupName: 'Emploi', top: 100, height: 26, displayMode: 'frieze' as never },
    { kind: 'group-title', groupName: 'Vie', top: 150, height: 22, displayMode: null },
    { kind: 'category', categoryId: 'logement', groupName: 'Vie', top: 180, height: 40, displayMode: 'frieze' as never },
  ],
};

const quasar = { install: (app: App) => Reflect.apply(Quasar.install, Quasar, [app, { config: {} }, { req: { headers: {} } }]) };
const wrappers: VueWrapper[] = [];
const mountWith = (component: unknown, props: Item) => {
  const wrapper = (mount as (c: unknown, o: unknown) => VueWrapper)(component, {
    props, global: { plugins: [quasar] }, attachTo: document.body,
  });
  wrappers.push(wrapper);
  return wrapper;
};

beforeEach(() => {
  jest.clearAllMocks();
  mockObservation.protocol.sharedState.currentProtocol._items = [
    cat('poste', 'Poste', 'Emploi'),
    cat('employeur', 'Employeur', 'Emploi'),
    cat('logement', 'Logement', 'Vie'),
    cat('bg', 'Arrière-plan', 'Vie', { graphPreferences: { displayMode: 'background' } }),
    cat('evt', 'Événements', null, { action: 'discrete', graphPreferences: { displayMode: 'verticalLine' } }),
  ];
});
afterEach(() => wrappers.splice(0).forEach((wrapper) => wrapper.unmount()));

const top = (wrapper: VueWrapper, selector: string) =>
  (wrapper.find(selector).element as HTMLElement).style.top;

describe('AtelierRowsColumn', () => {
  it('supprimer une ligne : sans plage, sans question ; avec plages, la confirmation les compte', async () => {
    const wrapper = mountWith(AtelierRowsColumn, { layout, frame: { top: 0, height: 500 } });
    const vm = wrapper.vm as unknown as { askRemove: (c: Item) => void; removeState: { open: boolean; message: string } };
    vm.askRemove(cat('employeur', 'Employeur', 'Emploi'));
    expect(mockEditing.removeCategory).toHaveBeenCalledWith('employeur');
    expect(vm.removeState.open).toBe(false);
    vm.askRemove(cat('poste', 'Poste', 'Emploi'));
    expect(vm.removeState.open).toBe(true);
    expect(vm.removeState.message).toBe('atelierUi.removeRow:{"name":"Poste","count":2}');
    await wrapper.vm.$nextTick();
    // Ce que la confirmation annonce : les plages partent avec la ligne.
    expect(wrapper.findComponent({ name: 'RemoveCategoryModal' }).vm.$attrs).toHaveProperty('remove-readings');
    expect(mockEditing.removeCategory).toHaveBeenCalledTimes(1);
  });

  it('monter et descendre suivent les voisines réelles de la section', () => {
    mockEditing.categoryNeighborIndex.mockImplementation(((category: Item, direction: number) =>
      (category.id === 'poste' && direction === -1 ? -1 : 1)) as never);
    const wrapper = mountWith(AtelierRowsColumn, { layout, frame: { top: 0, height: 500 } });
    const vm = wrapper.vm as unknown as { canMove: (c: Item, d: number) => boolean };
    expect(vm.canMove(cat('poste', 'Poste', 'Emploi'), -1)).toBe(false);
    expect(vm.canMove(cat('poste', 'Poste', 'Emploi'), 1)).toBe(true);
  });

  it('pose chaque ligne et chaque titre au milieu de son bandeau, dans le cadre du canevas', () => {
    const wrapper = mountWith(AtelierRowsColumn, { layout, frame: { top: 40, height: 500 } });
    expect((wrapper.find('[data-test=atelier-rows-frame]').element as HTMLElement).style.top).toBe('40px');
    // Ligne de 28 px centrée : 60 + 26/2 - 14 = 59 ; 180 + 40/2 - 14 = 186.
    expect(top(wrapper, '[data-test=atelier-row-poste]')).toBe('59px');
    expect(top(wrapper, '[data-test=atelier-row-employeur]')).toBe('99px');
    expect(top(wrapper, '[data-test=atelier-row-logement]')).toBe('186px');
    // Titre de 26 px contre sa première ligne : 73 - 14 - 1 - 26 = 32 ; 200 - 41 = 159.
    expect(top(wrapper, '[data-test=atelier-group-Emploi]')).toBe('32px');
    expect(top(wrapper, '[data-test=atelier-group-Vie]')).toBe('159px');
  });

  it('nom complet au survol des lignes et des grandes catégories', () => {
    const wrapper = mountWith(AtelierRowsColumn, { layout, frame: { top: 0, height: 500 } });
    expect(wrapper.find('[data-test=atelier-row-poste] [title]').attributes('title')).toBe('Poste');
    expect(wrapper.find('[data-test=atelier-group-Emploi] [title]').attributes('title')).toBe('Emploi');
  });

  it('lignes sans grande catégorie : le bouton d’ajout est au pied, s’il y en a une posée', async () => {
    const button = '[data-test=atelier-add-row-none]';
    expect(mountWith(AtelierRowsColumn, { layout, frame: { top: 0, height: 500 } }).find(button).exists()).toBe(false);
    mockObservation.protocol.sharedState.currentProtocol._items.unshift(cat('libre', 'Libre', null));
    const rows = [{ kind: 'category' as const, categoryId: 'libre', top: 5, height: 20, displayMode: null }, ...layout.rows];
    const wrapper = mountWith(AtelierRowsColumn, { layout: { ...layout, rows }, frame: { top: 0, height: 500 } });
    expect(wrapper.find(`.atelier-rows__footer ${button}`).exists()).toBe(true);
    await wrapper.find(button).trigger('click');
    expect(mockEditing.addCategory).toHaveBeenLastCalledWith({
      name: 'atelierUi.newRowName', action: 'continuous', group: null, explicitEnd: true,
    });
  });

  it('suit une nouvelle disposition (zoom, déplacement)', async () => {
    const wrapper = mountWith(AtelierRowsColumn, { layout, frame: { top: 0, height: 500 } });
    await wrapper.setProps({ layout: { ...layout, rows: layout.rows.map((row) => ({ ...row, top: row.top - 50 })) } });
    expect(top(wrapper, '[data-test=atelier-row-poste]')).toBe('9px');
  });

  it('une catégorie sans ligne est listée à part (hors lignes d’événements, qui ont leurs boutons)', async () => {
    const wrapper = mountWith(AtelierRowsColumn, { layout, frame: { top: 0, height: 500 } });
    expect(wrapper.find('[data-test=atelier-row-bg]').exists()).toBe(false);
    expect(wrapper.find('[data-test=atelier-without-row]').text()).toContain('atelierUi.withoutRow:{"count":1}');
  });

  it('ajoute une ligne dans un groupe et une grande catégorie, avec les réglages de la chronique', async () => {
    const wrapper = mountWith(AtelierRowsColumn, { layout, frame: { top: 0, height: 500 } });
    await wrapper.find('[data-test="atelier-add-row-Emploi"]').trigger('click');
    expect(mockEditing.addCategory).toHaveBeenLastCalledWith({
      name: 'atelierUi.newRowName', action: 'continuous', group: 'Emploi', explicitEnd: true,
    });
    await wrapper.find('[data-test=atelier-add-group]').trigger('click');
    expect(mockEditing.addCategory).toHaveBeenLastCalledWith(expect.objectContaining({ group: 'atelierUi.newGroupName' }));
  });

  it('renomme sur place à la sortie du champ ; Échap abandonne', async () => {
    const wrapper = mountWith(AtelierRowsColumn, { layout, frame: { top: 0, height: 500 } });
    const leave = async (selector: string, value: string, escape = false) => {
      const input = wrapper.find(selector);
      (input.element as HTMLInputElement).focus();
      await input.setValue(value);
      if (escape) await input.trigger('keydown', { key: 'Escape' });
      (input.element as HTMLInputElement).blur();
      await new Promise((resolve) => setTimeout(resolve, 20));
      await flushPromises();
    };
    await leave('[data-test=atelier-row-poste] input', 'Fonction');
    expect(mockEditing.updateCategory).toHaveBeenCalledWith('poste', { name: 'Fonction' });
    await leave('[data-test=atelier-row-employeur] input', 'Ignoré', true);
    expect(mockEditing.updateCategory).toHaveBeenCalledTimes(1);
    await leave('[data-test=atelier-group-Vie] input', 'Vie personnelle');
    expect(mockEditing.renameGroup).toHaveBeenCalledWith('Vie', 'Vie personnelle');
  });

  it('lecture seule : ni ajout, ni poignée, ni menu', () => {
    const wrapper = mountWith(AtelierRowsColumn, { layout, frame: { top: 0, height: 500 }, readOnly: true });
    expect(wrapper.find('[data-test=atelier-add-group]').exists()).toBe(false);
    expect(wrapper.find('[data-test=atelier-row-handle]').exists()).toBe(false);
    expect(wrapper.find('[data-test=atelier-row-menu]').exists()).toBe(false);
    expect(wrapper.find('[data-test=atelier-row-poste] input').attributes('readonly')).toBeDefined();
  });

  it('la molette sur la colonne est transmise au canevas', async () => {
    const canvas = document.createElement('canvas');
    const received = jest.fn();
    canvas.addEventListener('wheel', received);
    const wrapper = mountWith(AtelierRowsColumn, { layout, frame: { top: 0, height: 500 }, canvas });
    await wrapper.find('[data-test=atelier-rows]').trigger('wheel', { deltaY: 100 });
    expect(received).toHaveBeenCalledTimes(1);
  });
});

describe('AtelierRowGuides', () => {
  it('un repère par ligne de catégorie, sur la largeur du tracé', () => {
    const wrapper = mountWith(AtelierRowGuides, { layout, frame: { top: 40, height: 500 } });
    const guides = wrapper.findAll('.atelier-guides__row');
    expect(guides).toHaveLength(3);
    expect((guides[0].element as HTMLElement).style.cssText).toContain('left: 48px; width: 852px');
  });
});

describe('AtelierDisplayBar', () => {
  const settings = () => ({
    axisOptions: reactive({ graphFriezeHeight: 26, graphFriezeLabels: 'off' }),
    exportSelection: reactive({ content: 'legend', format: 'svg', timeRange: 'full' }),
    graphControlsDisabled: ref(false),
    methods: { setFriezeHeight: jest.fn(), setFriezeLabels: jest.fn(), runExport: jest.fn() },
  });

  it('trois crans de hauteur, étiquettes, palette, export PNG du graphe', async () => {
    const s = settings();
    const wrapper = mountWith(AtelierDisplayBar, { settings: s });
    expect(wrapper.findComponent({ name: 'GraphToolsBar' }).exists()).toBe(true);
    const buttons = wrapper.findAll('[data-test=atelier-height] button');
    expect(buttons.map((button) => button.text())).toEqual(['atelierUi.heightSmall', 'atelierUi.heightMedium', 'atelierUi.heightLarge']);
    await buttons[0].trigger('click');
    expect(s.methods.setFriezeHeight).toHaveBeenCalledWith(18);
    await buttons[2].trigger('click');
    expect(s.methods.setFriezeHeight).toHaveBeenCalledWith(40);
    await wrapper.find('[data-test=atelier-labels]').trigger('click');
    expect(s.methods.setFriezeLabels).toHaveBeenCalledWith('auto');
    await wrapper.find('[data-test=atelier-palette]').trigger('click');
    expect(mockPalette.openPaletteDialog).toHaveBeenCalled();
    await wrapper.find('[data-test=atelier-export]').trigger('click');
    expect(s.exportSelection).toEqual({ content: 'graph', format: 'png', timeRange: 'visible' });
    expect(s.methods.runExport).toHaveBeenCalled();
    expect(wrapper.findComponent({ name: 'FullInterfaceButton' }).props('target')).toBe('user_analyse');
  });

  it('place réduite : icônes seules, les couleurs passent dans « Affichage »', async () => {
    const wrapper = mountWith(AtelierDisplayBar, { settings: settings() });
    expect(wrapper.find('.stub-GraphDisplayMenu [data-test=atelier-palette]').exists()).toBe(false);
    wrapper.findComponent({ name: 'QResizeObserver' }).vm.$emit('resize', { width: 400 });
    await wrapper.vm.$nextTick();
    expect(wrapper.findAll('[data-test=atelier-palette]')).toHaveLength(1);
    mockPalette.openPaletteDialog.mockClear();
    await wrapper.find('.stub-GraphDisplayMenu [data-test=atelier-palette]').trigger('click');
    expect(mockPalette.openPaletteDialog).toHaveBeenCalled();
    expect(wrapper.find('[data-test=atelier-export]').text()).toBe('');
    expect(wrapper.find('[data-test=atelier-export]').attributes('aria-label')).toBe('atelierUi.exportImage');
  });

  it('lecture seule : réglages inactifs, export possible', () => {
    const wrapper = mountWith(AtelierDisplayBar, { settings: settings(), readOnly: true });
    expect(wrapper.find('[data-test=atelier-palette]').attributes('disabled')).toBeDefined();
    expect(wrapper.find('[data-test=atelier-export]').attributes('disabled')).toBeUndefined();
  });
});

// Le gabarit de la colonne accepte un composant hôte minimal (sanity).
it('monte sans disposition (graphe pas encore dessiné)', () => {
  const Host = defineComponent({ setup: () => () => h(AtelierRowsColumn, { layout: null, frame: { top: 0, height: 0 } }) });
  const wrapper = mount(Host, { global: { plugins: [quasar] } });
  expect(wrapper.find('[data-test=atelier-without-row]').exists()).toBe(false);
  wrapper.unmount();
});
