/**
 * @jest-environment jsdom
 * @jest-environment-options {"customExportConditions":["node","node-addons"]}
 */
import { flushPromises, mount } from '@vue/test-utils';
import { defineComponent, h, ref, type App } from 'vue';
import { Quasar } from 'quasar';
import { assignPaletteColors, getGraphPalette, shadedColorsForCategories } from '@actograph/core';
import ApplyPaletteDialog from './ApplyPaletteDialog.vue';
import {
  buildPalettePreview,
  categoriesForPaletteTarget,
  categoryColorsFromRows,
  detectCurrentPalette,
  paletteTargetKey,
  parsePaletteTargetKey,
  writePaletteColors,
  type PalettePreviewRow,
} from 'src/utils/graph-palette-plan';

const mockDialogOK = jest.fn();
const mockUpdatePreferences = jest.fn();
jest.mock('vue-i18n', () => ({
  useI18n: () => ({
    t: (key: string, params?: Record<string, unknown>) => (params?.name ? `${key}:${params.name}` : key),
    te: () => false,
    locale: ref('fr'),
  }),
}));
jest.mock('quasar', () => ({
  ...jest.requireActual('quasar'),
  useDialogPluginComponent: Object.assign(() => ({
    dialogRef: ref(null), onDialogHide: jest.fn(), onDialogOK: mockDialogOK, onDialogCancel: jest.fn(),
  }), { emits: ['ok', 'hide'] }),
}));
jest.mock('@lib-improba/components', () => ({
  DDialogCard: defineComponent({
    name: 'DDialogCard',
    props: { submitDisable: Boolean },
    emits: ['submit', 'cancel'],
    setup: (_, { slots }) => () => h('section', [slots.default?.(), slots['footer-hint']?.()]),
  }),
}));
// Le dialogue ne doit rien écrire : toute écriture passerait par ce service.
jest.mock('@services/observations/protocol.service', () => ({
  protocolService: { updateItemGraphPreferences: (...args: unknown[]) => mockUpdatePreferences(...args) },
}));

// Protocole inventé : deux catégories du groupe « Vie pro », une hors groupe.
const items = [
  {
    id: 'poste', name: 'Poste', type: 'category', meta: { group: 'Vie pro', explicitEnd: true },
    graphPreferences: { color: '#123456' },
    children: [
      { id: 'cheffe', name: 'Cheffe', type: 'observable' },
      { id: 'adjointe', name: 'Adjointe', type: 'observable', graphPreferences: { color: '#AA0000' } },
      { id: 'fin-poste', name: 'Fin · Poste', type: 'observable', meta: { role: 'stateEnd' } },
    ],
  },
  {
    id: 'lieu', name: 'Lieu', type: 'category', meta: { group: 'Vie pro' },
    children: [{ id: 'lyon', name: 'Lyon', type: 'observable' }],
  },
  {
    id: 'faits', name: 'Faits', type: 'category',
    children: [{ id: 'prix', name: 'Prix', type: 'observable', graphPreferences: { color: '#0072b2' } }],
  },
];

describe('plan d’application d’une palette', () => {
  it('sérialise et relit les cibles', () => {
    for (const target of [
      { kind: 'graph' } as const,
      { kind: 'group', groupName: 'Vie : pro' } as const,
      { kind: 'category', categoryId: 'poste' } as const,
    ]) {
      expect(parsePaletteTargetKey(paletteTargetKey(target))).toEqual(target);
    }
  });

  it('choisit les catégories de la cible dans l’ordre du protocole', () => {
    expect(categoriesForPaletteTarget(items, { kind: 'graph' }).map((c) => c.id)).toEqual(['poste', 'lieu', 'faits']);
    expect(categoriesForPaletteTarget(items, { kind: 'group', groupName: 'Vie pro' }).map((c) => c.id))
      .toEqual(['poste', 'lieu']);
    expect(categoriesForPaletteTarget(items, { kind: 'category', categoryId: 'faits' }).map((c) => c.id))
      .toEqual(['faits']);
  });

  it('montre la couleur actuelle (héritée ou propre) et la nouvelle, sans l’observable de fin', () => {
    const rows = buildPalettePreview(items, 'okabeIto', { kind: 'category', categoryId: 'poste' });
    expect(rows).toEqual([
      expect.objectContaining({ observableId: 'cheffe', currentColor: '#123456', newColor: '#0072b2', changed: true }),
      expect.objectContaining({ observableId: 'adjointe', currentColor: '#aa0000', newColor: '#e69f00', changed: true }),
    ]);
  });

  it('marque inchangée une couleur déjà égale à celle de la palette', () => {
    const [row] = buildPalettePreview(items, 'okabeIto', { kind: 'category', categoryId: 'faits' });
    expect(row).toEqual(expect.objectContaining({ observableId: 'prix', newColor: '#0072b2', changed: false }));
  });

  it('donne des nuances d’une teinte par catégorie pour un groupe', () => {
    const rows = buildPalettePreview(items, 'tolBright', { kind: 'group', groupName: 'Vie pro' });
    expect(rows.map((row) => row.observableId)).toEqual(['cheffe', 'adjointe', 'lyon']);
    expect(rows.map((row) => row.newColor)).toEqual(shadedColorsForCategories(getGraphPalette('tolBright'), [2, 1]).flat());
  });

  it('donne les couleurs de la palette quand le graphe n’a qu’une catégorie à colorer', () => {
    const single = [items[0], { id: 'vide', name: 'Vide', type: 'category', children: [] }];
    const target = { kind: 'category', categoryId: 'poste' } as const;
    expect(buildPalettePreview(single, 'vivid', { kind: 'graph' })).toEqual(buildPalettePreview(single, 'vivid', target));
  });

  it('retrouve la palette des couleurs actuelles, appliquée au graphe ou par catégorie', () => {
    const colored = (rows: PalettePreviewRow[]) => items.map((category) => ({
      ...category,
      children: category.children.map((child) => {
        const color = rows.find((row) => row.observableId === child.id)?.newColor;
        return color ? { ...child, graphPreferences: { color } } : child;
      }),
    }));
    expect(detectCurrentPalette(colored(buildPalettePreview(items, 'soft', { kind: 'graph' })))).toBe('soft');
    expect(detectCurrentPalette(colored(items.flatMap((category) =>
      buildPalettePreview(items, 'vivid', { kind: 'category', categoryId: category.id }))))).toBe('vivid');
    expect(detectCurrentPalette(items)).toBe('okabeIto');
    expect(detectCurrentPalette([])).toBe('okabeIto');
  });

  it('donne à chaque catégorie la couleur de son observable du milieu', () => {
    const rows = buildPalettePreview(items, 'tolBright', { kind: 'graph' });
    expect([...categoryColorsFromRows(rows)]).toEqual([
      ['poste', rows[0].newColor], ['lieu', rows[2].newColor], ['faits', rows[3].newColor],
    ]);
  });

  it('écrit en série, saute les lignes inchangées et s’arrête au premier échec', async () => {
    const rows = buildPalettePreview(items, 'okabeIto', { kind: 'graph' });
    const calls: string[] = [];
    let pending = 0;
    const write = jest.fn(async (id: string) => {
      pending += 1;
      expect(pending).toBe(1); // une seule écriture à la fois
      await Promise.resolve();
      pending -= 1;
      calls.push(id);
      if (id === 'adjointe') throw new Error('refus');
    });
    const result = await writePaletteColors(rows, write);
    expect(calls).toEqual(['cheffe', 'adjointe']);
    expect(write).toHaveBeenNthCalledWith(1, 'cheffe', rows[0].newColor);
    expect(write).toHaveBeenNthCalledWith(2, 'adjointe', rows[1].newColor);
    expect(result.applied.map((row) => row.observableId)).toEqual(['cheffe']);
    expect(result.failed?.row.observableId).toBe('adjointe');
    expect(result.skipped.map((row) => row.observableId)).toEqual(
      rows.filter((row) => row.changed).slice(2).map((row) => row.observableId),
    );
  });

  it('écrit aussi une couleur héritée inchangée, que la nouvelle couleur de la catégorie modifierait', async () => {
    const inherits = [{ id: 'c', name: 'C', type: 'category', graphPreferences: { color: '#0072b2' },
      children: ['a', 'b'].map((id) => ({ id, name: id, type: 'observable' })) }];
    const rows = buildPalettePreview(inherits, 'okabeIto', { kind: 'graph' });
    expect(rows.map((row) => row.changed)).toEqual([false, true]);
    const write = jest.fn();
    await writePaletteColors(rows, write);
    expect(write.mock.calls).toEqual([['a', '#0072b2'], ['b', '#e69f00']]);
  });

  it('n’écrit rien quand tout est déjà à jour', async () => {
    const write = jest.fn();
    const rows = buildPalettePreview(items, 'okabeIto', { kind: 'category', categoryId: 'faits' });
    expect(await writePaletteColors(rows, write)).toEqual({ applied: [], failed: null, skipped: [] });
    expect(write).not.toHaveBeenCalled();
  });
});

describe('ApplyPaletteDialog', () => {
  const mountDialog = (protocol: unknown = items) => mount(ApplyPaletteDialog, {
    props: { items: protocol as never, groupNames: ['Vie pro'] },
    global: {
      plugins: [{ install: (app: App) => Reflect.apply(Quasar.install, Quasar, [app, { config: {} }, { req: { headers: {} } }]) }],
      mocks: { $t: (key: string) => key },
      stubs: { QDialog: { template: '<div><slot /></div>' } },
    },
  });

  beforeEach(() => jest.clearAllMocks());

  it('montre l’aperçu de tout le graphe sans rien écrire, puis renvoie les couleurs à l’accord', async () => {
    const wrapper = mountDialog();
    await flushPromises();
    const rowIds = wrapper.findAll('[data-testid^="palette-row-"]').map((row) => row.attributes('data-testid'));
    expect(rowIds).toEqual(['palette-row-cheffe', 'palette-row-adjointe', 'palette-row-lyon', 'palette-row-prix']);
    expect(wrapper.find('[data-testid="palette-row-fin-poste"]').exists()).toBe(false);
    expect(wrapper.find('[data-testid="palette-no-undo"]').text()).toBe('graphUi.paletteNoUndo');
    expect(mockUpdatePreferences).not.toHaveBeenCalled();
    expect(mockDialogOK).not.toHaveBeenCalled();

    wrapper.findComponent({ name: 'DDialogCard' }).vm.$emit('submit');
    const expected = assignPaletteColors(getGraphPalette('okabeIto'), items, 'shades');
    expect(mockDialogOK).toHaveBeenCalledTimes(1);
    const result = mockDialogOK.mock.calls[0][0] as PalettePreviewRow[];
    expect(result.map((row) => [row.observableId, row.newColor]))
      .toEqual(expected.map((a) => [a.observableId, a.color]));
    expect(mockUpdatePreferences).not.toHaveBeenCalled();
    wrapper.unmount();
  });

  it('suit le choix de palette et de cible', async () => {
    const wrapper = mountDialog();
    await wrapper.find('[data-testid="palette-option-vivid"] input, [data-testid="palette-option-vivid"] .q-radio')
      .trigger('click');
    (wrapper.vm as unknown as { state: { targetKey: string } }).state.targetKey =
      paletteTargetKey({ kind: 'category', categoryId: 'poste' });
    await flushPromises();
    const rowIds = wrapper.findAll('[data-testid^="palette-row-"]').map((row) => row.attributes('data-testid'));
    expect(rowIds).toEqual(['palette-row-cheffe', 'palette-row-adjointe']);

    wrapper.findComponent({ name: 'DDialogCard' }).vm.$emit('submit');
    const result = mockDialogOK.mock.calls[0][0] as PalettePreviewRow[];
    expect(result.map((row) => row.newColor)).toEqual(
      buildPalettePreview(items, 'vivid', { kind: 'category', categoryId: 'poste' }).map((row) => row.newColor),
    );
    expect(mockUpdatePreferences).not.toHaveBeenCalled();
    wrapper.unmount();
  });

  it('dit pourquoi « Appliquer » est bloqué : palette déjà en place, ou rien à colorer', async () => {
    const colored = items.map((category) => ({
      ...category,
      children: category.children.map((child) => {
        const row = buildPalettePreview(items, 'soft', { kind: 'graph' }).find((r) => r.observableId === child.id);
        return row ? { ...child, graphPreferences: { color: row.newColor } } : child;
      }),
    }));
    const wrapper = mountDialog([...colored, { id: 'vide', name: 'Vide', type: 'category', children: [] }]);
    const state = (wrapper.vm as unknown as { state: { paletteId: string; targetKey: string } }).state;
    const reason = () => wrapper.find('[data-testid="palette-disabled-reason"]');
    const blocked = () => wrapper.findComponent({ name: 'DDialogCard' }).props('submitDisable');
    expect(state.paletteId).toBe('soft');
    expect(blocked()).toBe(true);
    expect(reason().text()).toBe('graphUi.paletteAlreadyApplied');

    state.paletteId = 'vivid';
    await flushPromises();
    expect(blocked()).toBe(false);
    expect(reason().exists()).toBe(false);

    state.targetKey = paletteTargetKey({ kind: 'category', categoryId: 'vide' });
    await flushPromises();
    expect(blocked()).toBe(true);
    expect(reason().text()).toBe('graphUi.palettePreviewEmpty');
    wrapper.unmount();
  });

  it('propose le graphe, les groupes puis les catégories comme cibles', () => {
    const wrapper = mountDialog();
    const options = (wrapper.vm as unknown as { targetOptions: Array<{ value: string; label: string }> }).targetOptions;
    expect(options.map((option) => option.value)).toEqual([
      'graph', 'group:Vie pro', 'category:poste', 'category:lieu', 'category:faits',
    ]);
    expect(options[1].label).toBe('graphUi.paletteTargetGroup:Vie pro');
    wrapper.unmount();
  });
});
