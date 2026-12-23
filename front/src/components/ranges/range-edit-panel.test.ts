/**
 * @jest-environment jsdom
 * @jest-environment-options {"customExportConditions":["node","node-addons"]}
 */
import { defineComponent, h, nextTick } from 'vue';
import { flushPromises, mount, type VueWrapper } from '@vue/test-utils';
import type { RangeAdjustment, StateRange } from '@actograph/core';
import RangeEditPanel from './RangeEditPanel.vue';
import { useRangeEditPanel, type RangeEditPanelController } from './use-range-edit-panel';
import type { RangeEditorRequest } from 'src/composables/use-range-editing';

const mockAddObservable = jest.fn(async () => true);
const mockSetColor = jest.fn(async () => true);
const mockProtocol = {
  id: 9,
  _items: [{ id: 'poste', type: 'category', children: [{ id: 'o-c', name: 'Cheffe' }, { id: 'o-a', name: 'Adjointe' }] }],
};
jest.mock('vue-i18n', () => ({
  useI18n: () => ({ t: (key: string, values?: Record<string, unknown>) => (values ? `${key} ${JSON.stringify(values)}` : key) }),
}));
jest.mock('src/composables/use-protocol-editing', () => ({
  useProtocolEditing: () => ({ addObservable: mockAddObservable }),
}));
jest.mock('src/composables/use-graph-palette', () => ({
  useGraphPalette: () => ({ setObservableColor: mockSetColor }),
}));
jest.mock('src/composables/use-observation', () => ({
  useObservation: () => ({ protocol: { sharedState: { currentProtocol: mockProtocol } } }),
}));

const slot = { template: '<div><slot /></div>' };
const stubs = {
  QInput: defineComponent({
    props: ['modelValue', 'label'],
    emits: ['update:modelValue', 'clear'],
    methods: { focus() { (this.$refs.input as HTMLInputElement).focus(); } },
    template: '<label>{{ label }}<input ref="input" :value="modelValue" @input="$emit(\'update:modelValue\', $event.target.value)" /><slot name="append" /></label>',
  }),
  QBtn: { props: ['label', 'disable'], emits: ['click'],
    template: '<button :disabled="disable" @click="$emit(\'click\', $event)">{{ label }}<slot /></button>' },
  QChip: { emits: ['click'], template: '<span class="chip" @click="$emit(\'click\')"><slot /></span>' },
  QOptionGroup: { props: ['modelValue', 'options'], emits: ['update:modelValue'],
    template: '<div class="choices"><button v-for="o in options" :key="o.value" class="choice" @click="$emit(\'update:modelValue\', o.value)">{{ o.label }}</button></div>' },
  QSpace: true, QSpinnerDots: true, QPopupProxy: slot, QColor: true,
};

const zone = 'Europe/Paris';
const at = (iso: string) => new Date(iso);
const request = (overrides: Partial<RangeEditorRequest> = {}): RangeEditorRequest => ({
  categories: [{ categoryId: 'poste', categoryName: 'Poste', group: null, observableNames: ['Cheffe', 'Adjointe'] }],
  initial: { categoryId: 'poste', observableName: null, start: at('2020-01-01T11:00:00.000Z'), end: null },
  timeKind: 'date',
  timeZone: zone,
  durationOrigin: null,
  anchor: { clientX: 200, clientY: 150 },
  ...overrides,
});
const range = (name: string, start: string, end: string | null): StateRange => ({
  id: `id:${name}`, categoryId: 'poste', categoryName: 'Poste', observableName: name,
  start: at(start), end: end ? at(end) : null, startReadingId: `id:${name}`,
  endReadingId: null, endKind: end ? 'explicit' : 'open',
} as StateRange);

let controller: RangeEditPanelController;
const wrappers: VueWrapper[] = [];
function setup() {
  const Host = defineComponent({
    setup() {
      controller = useRangeEditPanel();
      return () => h(RangeEditPanel, { controller, colorOf: (_c: string, name: string) => (name === 'Cheffe' ? '#112233' : null) });
    },
  });
  const wrapper = mount(Host, { global: { stubs }, attachTo: document.body });
  wrappers.push(wrapper);
  return wrapper;
}
afterEach(() => {
  wrappers.splice(0).forEach((wrapper) => wrapper.unmount());
  jest.clearAllMocks();
});

const typeLabel = async (wrapper: VueWrapper, text: string) => {
  await wrapper.find('[data-test="range-panel-label"] input').setValue(text);
};

describe('RangeEditPanel', () => {
  it('ouvert près du geste, focus sur l’intitulé, suggestions de la ligne filtrées à la frappe', async () => {
    const wrapper = setup();
    void controller.presenter.editRange(request());
    await flushPromises();
    await nextTick();
    const panel = wrapper.find('[data-test="range-edit-panel"]');
    expect(panel.attributes('style')).toContain('left: 212px');
    expect(document.activeElement).toBe(wrapper.find('[data-test="range-panel-label"] input').element);
    expect(wrapper.findAll('.chip').map((chip) => chip.text())).toEqual(['Cheffe', 'Adjointe']);
    await typeLabel(wrapper, 'adj');
    expect(wrapper.findAll('.chip').map((chip) => chip.text())).toEqual(['Adjointe']);
    await wrapper.findAll('.chip')[0].trigger('click');
    expect((wrapper.find('[data-test="range-panel-label"] input').element as HTMLInputElement).value).toBe('Adjointe');
    expect(wrapper.find('[data-test="range-panel-new-label"]').exists()).toBe(false);
  });

  it('intitulé connu : Entrée valide la plage, sans créer d’observable', async () => {
    const wrapper = setup();
    const pending = controller.presenter.editRange(request());
    await flushPromises();
    await typeLabel(wrapper, 'Cheffe');
    await wrapper.find('[data-test="range-panel-form"]').trigger('keydown', { key: 'Enter' });
    const result = await pending;
    expect(result).toEqual({
      action: 'save',
      edit: { rangeId: null, categoryId: 'poste', observableName: 'Cheffe', start: at('2020-01-01T11:00:00.000Z'), end: null },
    });
    expect(mockAddObservable).not.toHaveBeenCalled();
    expect(wrapper.find('[data-test="range-panel-busy"]').exists()).toBe(true);
    controller.presenter.close?.();
    await nextTick();
    expect(wrapper.find('[data-test="range-edit-panel"]').exists()).toBe(false);
  });

  it('intitulé nouveau : l’observable est créé puis la plage poursuit', async () => {
    const wrapper = setup();
    const pending = controller.presenter.editRange(request());
    await flushPromises();
    await typeLabel(wrapper, '  Directrice ');
    expect(wrapper.find('[data-test="range-panel-new-label"]').exists()).toBe(true);
    await wrapper.find('[data-test="range-panel-save"]').trigger('click');
    const result = await pending;
    expect(mockAddObservable).toHaveBeenCalledWith('poste', { name: 'Directrice' });
    expect(result).toMatchObject({ action: 'save', edit: { observableName: 'Directrice' } });
  });

  it('création refusée (nom déjà pris ailleurs) : rien ne poursuit', async () => {
    mockAddObservable.mockResolvedValueOnce(false);
    const wrapper = setup();
    const pending = controller.presenter.editRange(request());
    await flushPromises();
    await typeLabel(wrapper, 'Autre');
    await wrapper.find('[data-test="range-panel-save"]').trigger('click');
    expect(await pending).toBeNull();
  });

  it('Échap annule ; sans intitulé, Valider est inactif', async () => {
    const wrapper = setup();
    const pending = controller.presenter.editRange(request());
    await flushPromises();
    expect(wrapper.find('[data-test="range-panel-save"]').attributes('disabled')).toBeDefined();
    await wrapper.find('[data-test="range-edit-panel"]').trigger('keydown', { key: 'Escape' });
    expect(await pending).toBeNull();
  });

  it('modification : supprimer renvoie la demande, la confirmation s’affiche dans le panneau', async () => {
    const wrapper = setup();
    const pending = controller.presenter.editRange(request({
      initial: { rangeId: 'id:7', categoryId: 'poste', observableName: 'Cheffe', start: at('2020-01-01T11:00:00.000Z'), end: null },
    }));
    await flushPromises();
    await wrapper.find('[data-test="range-panel-delete"]').trigger('click');
    expect(await pending).toEqual({ action: 'delete', rangeId: 'id:7' });
    const confirmed = controller.presenter.confirm({ title: 'Supprimer', message: 'Sûr ?', okLabel: 'Supprimer', destructive: true });
    await flushPromises();
    expect(wrapper.find('[data-test="range-panel-confirm"]').text()).toContain('Sûr ?');
    await wrapper.find('[data-test="range-panel-confirm-ok"]').trigger('click');
    expect(await confirmed).toBe(true);
  });

  it('couleur changée : écrite sur l’observable après la validation', async () => {
    const wrapper = setup();
    const pending = controller.presenter.editRange(request());
    await flushPromises();
    await typeLabel(wrapper, 'Adjointe');
    const form = wrapper.findComponent({ name: 'RangeEditPanelForm' });
    (form.vm as unknown as { state: { color: string } }).state.color = '#abcdef';
    await wrapper.find('[data-test="range-panel-save"]').trigger('click');
    await pending;
    expect(mockSetColor).toHaveBeenCalledWith('o-a', '#abcdef');
  });

  it('chevauchement : ajustement proposé avant et après, une ligne chacun, et sa variante', async () => {
    const wrapper = setup();
    const adjustment = {
      kind: 'split', operations: [],
      before: [range('Cheffe', '2010-01-01T11:00:00.000Z', '2020-01-01T11:00:00.000Z')],
      after: [range('Cheffe', '2010-01-01T11:00:00.000Z', '2014-01-01T11:00:00.000Z'), range('Adjointe', '2014-01-01T11:00:00.000Z', '2015-01-01T11:00:00.000Z')],
    } as unknown as RangeAdjustment;
    const alternative = { ...adjustment, kind: 'shorten', after: [range('Adjointe', '2014-01-01T11:00:00.000Z', null)] } as unknown as RangeAdjustment;
    const chosen = controller.presenter.chooseAdjustment({ adjustment, alternative, timeKind: 'date', timeZone: zone, durationOrigin: null });
    await flushPromises();
    expect(wrapper.find('[data-test="range-panel-before"]').text()).toContain('Cheffe rangesUi.period');
    expect(wrapper.find('[data-test="range-panel-after"]').text()).toContain('Adjointe');
    expect(wrapper.find('[data-test="range-panel-after"]').text()).toContain(' ; ');
    await wrapper.findAll('.choice')[1].trigger('click');
    expect(wrapper.find('[data-test="range-panel-after"]').text()).toContain('rangesUi.periodOpen');
    await wrapper.find('[data-test="range-panel-apply"]').trigger('click');
    expect(await chosen).toBe(alternative);
  });

  it('chevauchement annulé : null', async () => {
    const wrapper = setup();
    const adjustment = { kind: 'shorten', operations: [], before: [], after: [] } as unknown as RangeAdjustment;
    const chosen = controller.presenter.chooseAdjustment({ adjustment, alternative: null, timeKind: 'date', timeZone: zone, durationOrigin: null });
    await flushPromises();
    expect(wrapper.find('.choices').exists()).toBe(false);
    await wrapper.find('[data-test="range-panel-adjust-cancel"]').trigger('click');
    expect(await chosen).toBeNull();
  });
});
