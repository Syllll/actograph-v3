/**
 * @jest-environment jsdom
 * @jest-environment-options {"customExportConditions":["node","node-addons"]}
 */
import { mount, type VueWrapper } from '@vue/test-utils';
import { ref } from 'vue';
import type { RangeAdjustment, StateRange } from '@actograph/core';
import RangeEditDialog from './RangeEditDialog.vue';
import RangeConflictDialog from './RangeConflictDialog.vue';
import StateRangesTable from './StateRangesTable.vue';
import { formatRangeTime, parseRangeTime, readRangeTimeField } from './range-time-text';

jest.mock('vue-i18n', () => ({
  useI18n: () => ({ t: (key: string, values?: Record<string, unknown>) => (values ? `${key} ${JSON.stringify(values)}` : key) }),
}));
const mockOK = jest.fn();
jest.mock('quasar', () => {
  const actual = jest.requireActual('quasar');
  return { ...actual, useDialogPluginComponent: Object.assign(() => ({
    dialogRef: ref(null), onDialogHide: jest.fn(), onDialogOK: mockOK, onDialogCancel: jest.fn(),
  }), { emits: actual.useDialogPluginComponent.emits }) };
});

const slot = { template: '<div><slot /></div>' };
const stubs = {
  QDialog: slot, QCard: slot, QCardSection: slot, QCardActions: slot, QSpace: true,
  QSelect: true, QInput: true, QItem: slot, QItemSection: slot, QItemLabel: slot, QOptionGroup: true,
  QBtn: { props: ['label'], emits: ['click'], template: '<button @click="$emit(\'click\', $event)">{{ label }}</button>' },
  QMarkupTable: { template: '<table><slot /></table>' },
};
const wrappers: VueWrapper[] = [];
const mountWith = (component: unknown, props: Record<string, unknown>): VueWrapper => {
  const wrapper = (mount as (c: unknown, o: unknown) => VueWrapper)(component, { props, global: { stubs } });
  wrappers.push(wrapper);
  return wrapper;
};
afterEach(() => { wrappers.splice(0).forEach((wrapper) => wrapper.unmount()); mockOK.mockClear(); });

/** Données inventées. */
const zone = 'Europe/Paris';
const at = (iso: string) => new Date(iso);
const categories = [
  { categoryId: 'poste', categoryName: 'Poste', group: 'Emploi', observableNames: ['Cheffe', 'Adjointe'] },
  { categoryId: 'lieu', categoryName: 'Lieu', group: null, observableNames: ['Ville'] },
];
const range = (overrides: Partial<StateRange>): StateRange => ({
  id: 'id:1', categoryId: 'poste', categoryName: 'Poste', observableName: 'Cheffe',
  start: at('2020-01-01T11:00:00.000Z'), end: at('2020-03-01T11:00:00.000Z'),
  startReadingId: 'id:1', endReadingId: 'id:2', endKind: 'explicit', ...overrides,
});

describe('range-time-text', () => {
  it('formate et relit les trois types de saisie', () => {
    const options = { kind: 'date' as const, timeZone: zone };
    expect(formatRangeTime(at('2020-01-01T11:00:00.000Z'), options)).toBe('01/01/2020');
    expect(parseRangeTime('15/07/2021', options)?.toISOString()).toBe('2021-07-15T10:00:00.000Z');
    expect(parseRangeTime('31/02/2021', options)).toBeNull();
    const calendar = { kind: 'calendar' as const, timeZone: zone };
    expect(parseRangeTime('15/07/2021 08:30:00', calendar)?.toISOString()).toBe('2021-07-15T06:30:00.000Z');
    expect(parseRangeTime('15/07/2021 8:30', calendar)).toBeNull();
    const origin = at('2000-01-01T00:00:00.000Z');
    const duration = { kind: 'duration' as const, timeZone: zone, durationOrigin: origin };
    expect(formatRangeTime(new Date(origin.getTime() + 90_061_000), duration)).toBe('00001j 01:01:01');
    expect(parseRangeTime('00001j 01:01:01', duration)?.getTime()).toBe(origin.getTime() + 90_061_000);
  });

  it('garde l\'instant d\'origine quand le texte n\'a pas changé', () => {
    const precise = at('2020-01-01T11:00:00.123Z');
    const options = { kind: 'calendar' as const, timeZone: zone };
    expect(readRangeTimeField(formatRangeTime(precise, options), precise, options)).toBe(precise);
  });
});

describe('RangeEditDialog', () => {
  it('renvoie la plage voulue, fin vide = sans fin', async () => {
    const wrapper = mountWith(RangeEditDialog, { categories, timeKind: 'date', timeZone: zone, initial: null });
    const vm = wrapper.vm as unknown as { state: Record<string, unknown>; isValid: boolean; onOkClick: () => void };
    expect(vm.state.categoryId).toBe('poste');
    expect(vm.state.observableName).toBe('Cheffe');
    expect(vm.isValid).toBe(false);
    vm.state.startText = '15/07/2021';
    vm.state.endText = '__/__/____';
    await wrapper.vm.$nextTick();
    expect(vm.isValid).toBe(true);
    vm.onOkClick();
    expect(mockOK).toHaveBeenCalledWith({
      action: 'save',
      edit: { rangeId: null, categoryId: 'poste', observableName: 'Cheffe', start: at('2021-07-15T10:00:00.000Z'), end: null },
    });
    expect(wrapper.find('[data-test="range-delete"]').exists()).toBe(false);
  });

  it('refuse une fin avant le début et propose la suppression en modification', async () => {
    const initial = { rangeId: 'id:1', categoryId: 'lieu', observableName: 'Ville', start: at('2020-01-01T11:00:00.000Z'), end: null };
    const wrapper = mountWith(RangeEditDialog, { categories, timeKind: 'date', timeZone: zone, initial });
    const vm = wrapper.vm as unknown as { state: Record<string, unknown>; isValid: boolean; endBeforeStart: boolean };
    expect(vm.state.startText).toBe('01/01/2020');
    vm.state.endText = '01/01/2019';
    await wrapper.vm.$nextTick();
    expect(vm.endBeforeStart).toBe(true);
    expect(vm.isValid).toBe(false);
    await wrapper.get('[data-test="range-delete"]').trigger('click');
    expect(mockOK).toHaveBeenCalledWith({ action: 'delete', rangeId: 'id:1' });
  });

  it('accepte une plage d\'un seul jour en dates seules', async () => {
    const wrapper = mountWith(RangeEditDialog, { categories, timeKind: 'date', timeZone: zone, initial: null });
    const vm = wrapper.vm as unknown as { state: Record<string, unknown>; isValid: boolean; onOkClick: () => void };
    vm.state.startText = '15/07/2021';
    vm.state.endText = '15/07/2021';
    await wrapper.vm.$nextTick();
    expect(vm.isValid).toBe(true);
    vm.onOkClick();
    const { edit } = mockOK.mock.calls[0][0] as { edit: { start: Date; end: Date } };
    expect(edit.start.toISOString()).toBe('2021-07-15T10:00:00.000Z');
    expect(edit.end.toISOString()).toBe('2021-07-15T21:59:00.000Z');
  });

  it('change d\'observable quand la catégorie change', async () => {
    const wrapper = mountWith(RangeEditDialog, { categories, timeZone: zone });
    const vm = wrapper.vm as unknown as { state: Record<string, unknown>; onCategoryChange: () => void };
    vm.state.categoryId = 'lieu';
    vm.onCategoryChange();
    expect(vm.state.observableName).toBe('Ville');
  });
});

describe('RangeConflictDialog', () => {
  const adjustment: RangeAdjustment = {
    kind: 'split',
    operations: [{ type: 'delete', readingId: 'id:9' }],
    before: [range({})],
    after: [range({ end: at('2020-02-01T11:00:00.000Z') })],
  };
  const alternative: RangeAdjustment = { ...adjustment, kind: 'shorten', operations: [] };

  it('montre avant et après et renvoie l\'ajustement choisi', async () => {
    const wrapper = mountWith(RangeConflictDialog, { adjustment, alternative, timeKind: 'date', timeZone: zone });
    expect(wrapper.get('[data-test="range-conflict-before"]').text()).toContain('"end":"01/03/2020"');
    expect(wrapper.get('[data-test="range-conflict-after"]').text()).toContain('"end":"01/02/2020"');
    expect(wrapper.text()).toContain('rangesUi.conflictMessage_split');
    (wrapper.vm as unknown as { state: { choice: string } }).state.choice = 'alternative';
    await wrapper.vm.$nextTick();
    await wrapper.get('[data-test="range-conflict-apply"]').trigger('click');
    expect(mockOK).toHaveBeenCalledWith(alternative);
  });

  it('sans variante : pas de choix, l\'ajustement par défaut', async () => {
    const wrapper = mountWith(RangeConflictDialog, { adjustment, timeZone: zone });
    expect(wrapper.find('[data-test="range-conflict-choice"]').exists()).toBe(false);
    await wrapper.get('[data-test="range-conflict-apply"]').trigger('click');
    expect(mockOK).toHaveBeenCalledWith(adjustment);
  });
});

describe('StateRangesTable', () => {
  it('liste les plages par début, avec groupe, « en cours » et durée, et émet les actions', async () => {
    const open = range({ id: 'id:3', startReadingId: 'id:3', categoryId: 'lieu', categoryName: 'Lieu',
      observableName: 'Ville', start: at('2019-06-01T10:00:00.000Z'), end: null, endKind: 'open' });
    const wrapper = mountWith(StateRangesTable, {
      categories: [
        { categoryId: 'poste', categoryName: 'Poste', group: 'Emploi', stateEndObservableName: null,
          observableNames: ['Cheffe'], ranges: [range({})], strayEnds: [] },
        { categoryId: 'lieu', categoryName: 'Lieu', group: null, stateEndObservableName: null,
          observableNames: ['Ville'], ranges: [open], strayEnds: [] },
      ],
      timeKind: 'date',
      timeZone: zone,
      formatDuration: (ms: number) => `${Math.round(ms / 86_400_000)} j`,
    });
    const rows = wrapper.findAll('[data-test="state-ranges-row"]');
    expect(rows.map((row) => row.findAll('td').map((cell) => cell.text().replace(/\s+/g, ' ').trim()))).toEqual([
      ['Lieu', 'Ville', '01/06/2019', 'rangesUi.ongoing', '', ''],
      ['PosteEmploi', 'Cheffe', '01/01/2020', '01/03/2020', '60 j', ''],
    ]);
    await rows[1].get('[data-test="state-ranges-edit"]').trigger('click');
    await rows[0].get('[data-test="state-ranges-delete"]').trigger('click');
    await wrapper.get('[data-test="state-ranges-add"]').trigger('click');
    expect(wrapper.emitted('edit')?.[0]?.[0]).toMatchObject({ id: 'id:1' });
    expect(wrapper.emitted('delete')?.[0]?.[0]).toMatchObject({ id: 'id:3' });
    expect(wrapper.emitted('add')).toHaveLength(1);
  });
});
